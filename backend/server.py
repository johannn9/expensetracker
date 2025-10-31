from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Form
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone
import base64


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Define Models
class RecurringRule(BaseModel):
    frequency: str  # 'daily', 'weekly', 'monthly'
    enabled: bool

class Expense(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    amount: float
    date: str  # ISO format date string
    description: str
    category: str
    tags: List[str] = Field(default_factory=list)
    receipt_base64: Optional[str] = None
    recurring_rule: Optional[RecurringRule] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class ExpenseCreate(BaseModel):
    amount: float
    date: str
    description: str
    category: str
    tags: List[str] = Field(default_factory=list)
    receipt_base64: Optional[str] = None
    recurring_rule: Optional[RecurringRule] = None

class ExpenseUpdate(BaseModel):
    amount: Optional[float] = None
    date: Optional[str] = None
    description: Optional[str] = None
    category: Optional[str] = None
    tags: Optional[List[str]] = None
    receipt_base64: Optional[str] = None
    recurring_rule: Optional[RecurringRule] = None

class BudgetSettings(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    monthly_limit: float
    alert_threshold: float = 80.0  # Percentage
    current_month: str  # Format: YYYY-MM

class BudgetCreate(BaseModel):
    monthly_limit: float
    alert_threshold: float = 80.0

class BudgetStatus(BaseModel):
    monthly_limit: float
    total_spent: float
    remaining: float
    percentage_used: float
    alert_active: bool
    current_month: str

class Category(BaseModel):
    name: str
    icon: str

# Predefined categories
DEFAULT_CATEGORIES = [
    {"name": "Food", "icon": "🍔"},
    {"name": "Transport", "icon": "🚗"},
    {"name": "Entertainment", "icon": "🎬"},
    {"name": "Shopping", "icon": "🛒"},
    {"name": "Bills", "icon": "💡"},
    {"name": "Health", "icon": "💊"},
    {"name": "Other", "icon": "📦"}
]

# Routes
@api_router.get("/")
async def root():
    return {"message": "Expense Tracker API"}

# Category Routes
@api_router.get("/categories", response_model=List[Category])
async def get_categories():
    return DEFAULT_CATEGORIES

# Expense Routes
@api_router.post("/expenses", response_model=Expense)
async def create_expense(expense: ExpenseCreate):
    expense_dict = expense.model_dump()
    expense_obj = Expense(**expense_dict)
    
    doc = expense_obj.model_dump()
    await db.expenses.insert_one(doc)
    
    return expense_obj

@api_router.get("/expenses", response_model=List[Expense])
async def get_expenses(
    month: Optional[str] = None,
    category: Optional[str] = None
):
    query = {}
    
    if month:
        # Filter by month (format: YYYY-MM)
        query["date"] = {"$regex": f"^{month}"}
    
    if category:
        query["category"] = category
    
    expenses = await db.expenses.find(query, {"_id": 0}).to_list(1000)
    return expenses

@api_router.get("/expenses/{expense_id}", response_model=Expense)
async def get_expense(expense_id: str):
    expense = await db.expenses.find_one({"id": expense_id}, {"_id": 0})
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    return expense

@api_router.put("/expenses/{expense_id}", response_model=Expense)
async def update_expense(expense_id: str, expense_update: ExpenseUpdate):
    # Get existing expense
    existing = await db.expenses.find_one({"id": expense_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Expense not found")
    
    # Update only provided fields
    update_data = expense_update.model_dump(exclude_none=True)
    
    if update_data:
        await db.expenses.update_one(
            {"id": expense_id},
            {"$set": update_data}
        )
    
    # Get updated expense
    updated_expense = await db.expenses.find_one({"id": expense_id}, {"_id": 0})
    return updated_expense

@api_router.delete("/expenses/{expense_id}")
async def delete_expense(expense_id: str):
    result = await db.expenses.delete_one({"id": expense_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"message": "Expense deleted successfully"}

# Budget Routes
@api_router.post("/budget/set", response_model=BudgetSettings)
async def set_budget(budget: BudgetCreate):
    current_month = datetime.now(timezone.utc).strftime("%Y-%m")
    
    # Check if budget exists for current month
    existing = await db.budget_settings.find_one({"current_month": current_month}, {"_id": 0})
    
    if existing:
        # Update existing budget
        await db.budget_settings.update_one(
            {"current_month": current_month},
            {"$set": {
                "monthly_limit": budget.monthly_limit,
                "alert_threshold": budget.alert_threshold
            }}
        )
        updated = await db.budget_settings.find_one({"current_month": current_month}, {"_id": 0})
        return updated
    else:
        # Create new budget
        budget_dict = budget.model_dump()
        budget_dict["current_month"] = current_month
        budget_obj = BudgetSettings(**budget_dict)
        
        doc = budget_obj.model_dump()
        await db.budget_settings.insert_one(doc)
        return budget_obj

@api_router.get("/budget/current", response_model=BudgetStatus)
async def get_budget_status():
    current_month = datetime.now(timezone.utc).strftime("%Y-%m")
    
    # Get budget settings
    budget = await db.budget_settings.find_one({"current_month": current_month}, {"_id": 0})
    
    if not budget:
        # Return default budget status
        return BudgetStatus(
            monthly_limit=0,
            total_spent=0,
            remaining=0,
            percentage_used=0,
            alert_active=False,
            current_month=current_month
        )
    
    # Calculate total expenses for current month
    expenses = await db.expenses.find(
        {"date": {"$regex": f"^{current_month}"}},
        {"_id": 0}
    ).to_list(1000)
    
    total_spent = sum(exp["amount"] for exp in expenses)
    remaining = budget["monthly_limit"] - total_spent
    percentage_used = (total_spent / budget["monthly_limit"] * 100) if budget["monthly_limit"] > 0 else 0
    alert_active = percentage_used >= budget["alert_threshold"]
    
    return BudgetStatus(
        monthly_limit=budget["monthly_limit"],
        total_spent=total_spent,
        remaining=remaining,
        percentage_used=percentage_used,
        alert_active=alert_active,
        current_month=current_month
    )

# Image Upload Route
@api_router.post("/upload-receipt")
async def upload_receipt(file: UploadFile = File(...)):
    try:
        contents = await file.read()
        base64_encoded = base64.b64encode(contents).decode('utf-8')
        
        # Return with proper data URI format
        file_extension = file.filename.split('.')[-1].lower()
        mime_type = f"image/{file_extension}" if file_extension in ['jpg', 'jpeg', 'png', 'gif'] else "image/jpeg"
        
        return {
            "base64": f"data:{mime_type};base64,{base64_encoded}",
            "filename": file.filename
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process image: {str(e)}")

# Generate recurring expenses
@api_router.post("/expenses/generate-recurring")
async def generate_recurring_expenses():
    # Get all expenses with recurring rules enabled
    recurring_expenses = await db.expenses.find(
        {"recurring_rule.enabled": True},
        {"_id": 0}
    ).to_list(1000)
    
    generated_count = 0
    current_date = datetime.now(timezone.utc).date()
    
    for expense in recurring_expenses:
        # Simple logic: check if we need to generate for today
        # In a real app, you'd have more sophisticated logic
        expense_date = datetime.fromisoformat(expense["date"]).date()
        
        # Generate if it's a new day and frequency matches
        if current_date > expense_date:
            new_expense = ExpenseCreate(
                amount=expense["amount"],
                date=current_date.isoformat(),
                description=f"{expense['description']} (Recurring)",
                category=expense["category"],
                tags=expense.get("tags", []),
                recurring_rule=None  # Don't make the new expense recurring
            )
            
            expense_obj = Expense(**new_expense.model_dump())
            await db.expenses.insert_one(expense_obj.model_dump())
            generated_count += 1
    
    return {"message": f"Generated {generated_count} recurring expenses"}

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
