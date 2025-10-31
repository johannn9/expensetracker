import React, { useState, useEffect, useRef } from "react";
import "@/App.css";
import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

function App() {
  const [expenses, setExpenses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [budgetStatus, setBudgetStatus] = useState(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [filterMonth, setFilterMonth] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  
  // Form states
  const [formData, setFormData] = useState({
    amount: "",
    date: new Date().toISOString().split('T')[0],
    description: "",
    category: "Food",
    tags: "",
    receipt_base64: null,
    recurring_enabled: false,
    recurring_frequency: "monthly"
  });
  
  const [budgetFormData, setBudgetFormData] = useState({
    monthly_limit: "",
    alert_threshold: "80"
  });
  
  // Camera states
  const [showCamera, setShowCamera] = useState(false);
  const [capturedImage, setCapturedImage] = useState(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    loadData();
  }, [filterMonth, filterCategory]);

  const loadData = async () => {
    try {
      // Load categories
      const catResponse = await axios.get(`${API}/categories`);
      setCategories(catResponse.data);
      
      // Load expenses with filters
      let expenseUrl = `${API}/expenses?`;
      if (filterMonth) expenseUrl += `month=${filterMonth}&`;
      if (filterCategory) expenseUrl += `category=${filterCategory}&`;
      
      const expResponse = await axios.get(expenseUrl);
      setExpenses(expResponse.data);
      
      // Load budget status
      const budgetResponse = await axios.get(`${API}/budget/current`);
      setBudgetStatus(budgetResponse.data);
    } catch (error) {
      console.error("Error loading data:", error);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    try {
      const expenseData = {
        amount: parseFloat(formData.amount),
        date: formData.date,
        description: formData.description,
        category: formData.category,
        tags: formData.tags.split(',').map(t => t.trim()).filter(t => t),
        receipt_base64: capturedImage || formData.receipt_base64,
        recurring_rule: formData.recurring_enabled ? {
          frequency: formData.recurring_frequency,
          enabled: true
        } : null
      };
      
      if (editingExpense) {
        await axios.put(`${API}/expenses/${editingExpense.id}`, expenseData);
      } else {
        await axios.post(`${API}/expenses`, expenseData);
      }
      
      // Reset form
      resetForm();
      loadData();
    } catch (error) {
      console.error("Error saving expense:", error);
      alert("Failed to save expense");
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm("Are you sure you want to delete this expense?")) {
      try {
        await axios.delete(`${API}/expenses/${id}`);
        loadData();
      } catch (error) {
        console.error("Error deleting expense:", error);
      }
    }
  };

  const handleEdit = (expense) => {
    setEditingExpense(expense);
    setFormData({
      amount: expense.amount.toString(),
      date: expense.date.split('T')[0],
      description: expense.description,
      category: expense.category,
      tags: expense.tags.join(', '),
      receipt_base64: expense.receipt_base64,
      recurring_enabled: expense.recurring_rule?.enabled || false,
      recurring_frequency: expense.recurring_rule?.frequency || "monthly"
    });
    setCapturedImage(expense.receipt_base64);
    setShowAddForm(true);
  };

  const resetForm = () => {
    setFormData({
      amount: "",
      date: new Date().toISOString().split('T')[0],
      description: "",
      category: "Food",
      tags: "",
      receipt_base64: null,
      recurring_enabled: false,
      recurring_frequency: "monthly"
    });
    setCapturedImage(null);
    setEditingExpense(null);
    setShowAddForm(false);
    setShowCamera(false);
  };

  const handleBudgetSubmit = async (e) => {
    e.preventDefault();
    
    try {
      await axios.post(`${API}/budget/set`, {
        monthly_limit: parseFloat(budgetFormData.monthly_limit),
        alert_threshold: parseFloat(budgetFormData.alert_threshold)
      });
      
      setShowBudgetForm(false);
      loadData();
    } catch (error) {
      console.error("Error setting budget:", error);
      alert("Failed to set budget");
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment' } 
      });
      
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setShowCamera(true);
    } catch (error) {
      console.error("Error accessing camera:", error);
      alert("Failed to access camera. Please allow camera permissions.");
    }
  };

  const capturePhoto = () => {
    if (canvasRef.current && videoRef.current) {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0);
      
      const imageData = canvas.toDataURL('image/jpeg');
      setCapturedImage(imageData);
      stopCamera();
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setShowCamera(false);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setCapturedImage(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const removeImage = () => {
    setCapturedImage(null);
    setFormData({ ...formData, receipt_base64: null });
  };

  // Calculate current month in YYYY-MM format
  const currentMonth = new Date().toISOString().slice(0, 7);

  return (
    <div className="app-container">
      {/* Header */}
      <header className="header">
        <div className="header-content">
          <h1 className="header-title">Expense Tracker</h1>
          <p className="header-subtitle">Track your monthly expenses</p>
        </div>
      </header>

      {/* Budget Summary */}
      {budgetStatus && (
        <div className="budget-summary">
          <div className="budget-cards">
            <div className="budget-card">
              <div className="budget-card-label">Monthly Budget</div>
              <div className="budget-card-value">${budgetStatus.monthly_limit.toFixed(2)}</div>
            </div>
            
            <div className="budget-card">
              <div className="budget-card-label">Total Spent</div>
              <div className="budget-card-value expense-amount">${budgetStatus.total_spent.toFixed(2)}</div>
            </div>
            
            <div className="budget-card">
              <div className="budget-card-label">Remaining</div>
              <div className={`budget-card-value ${budgetStatus.remaining < 0 ? 'expense-amount' : 'positive-amount'}`}>
                ${budgetStatus.remaining.toFixed(2)}
              </div>
            </div>
          </div>
          
          {budgetStatus.alert_active && (
            <div className="alert-banner">
              ⚠️ Warning: You've used {budgetStatus.percentage_used.toFixed(1)}% of your monthly budget!
            </div>
          )}
          
          <button 
            className="btn-secondary"
            onClick={() => setShowBudgetForm(!showBudgetForm)}
          >
            Set Budget
          </button>
        </div>
      )}

      {/* Budget Form */}
      {showBudgetForm && (
        <div className="form-container">
          <div className="form-header">
            <h2>Set Monthly Budget</h2>
            <button className="btn-close" onClick={() => setShowBudgetForm(false)}>×</button>
          </div>
          
          <form onSubmit={handleBudgetSubmit}>
            <div className="form-group">
              <label>Monthly Limit ($)</label>
              <input
                type="number"
                step="0.01"
                value={budgetFormData.monthly_limit}
                onChange={(e) => setBudgetFormData({...budgetFormData, monthly_limit: e.target.value})}
                required
                className="input-field"
              />
            </div>
            
            <div className="form-group">
              <label>Alert Threshold (%)</label>
              <input
                type="number"
                step="1"
                min="0"
                max="100"
                value={budgetFormData.alert_threshold}
                onChange={(e) => setBudgetFormData({...budgetFormData, alert_threshold: e.target.value})}
                required
                className="input-field"
              />
            </div>
            
            <button type="submit" className="btn-primary">Save Budget</button>
          </form>
        </div>
      )}

      {/* Filters */}
      <div className="filters-container">
        <div className="filter-group">
          <label>Month</label>
          <input
            type="month"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
            className="input-field"
          />
        </div>
        
        <div className="filter-group">
          <label>Category</label>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="input-field"
          >
            <option value="">All Categories</option>
            {categories.map(cat => (
              <option key={cat.name} value={cat.name}>{cat.name}</option>
            ))}
          </select>
        </div>
        
        <button 
          className="btn-primary"
          onClick={() => setShowAddForm(!showAddForm)}
        >
          + Add Expense
        </button>
      </div>

      {/* Add/Edit Expense Form */}
      {showAddForm && (
        <div className="form-container">
          <div className="form-header">
            <h2>{editingExpense ? 'Edit Expense' : 'Add New Expense'}</h2>
            <button className="btn-close" onClick={resetForm}>×</button>
          </div>
          
          <form onSubmit={handleSubmit}>
            <div className="form-row">
              <div className="form-group">
                <label>Amount ($)</label>
                <input
                  type="number"
                  step="0.01"
                  value={formData.amount}
                  onChange={(e) => setFormData({...formData, amount: e.target.value})}
                  required
                  className="input-field"
                />
              </div>
              
              <div className="form-group">
                <label>Date</label>
                <input
                  type="date"
                  value={formData.date}
                  onChange={(e) => setFormData({...formData, date: e.target.value})}
                  required
                  className="input-field"
                />
              </div>
            </div>
            
            <div className="form-group">
              <label>Description</label>
              <input
                type="text"
                value={formData.description}
                onChange={(e) => setFormData({...formData, description: e.target.value})}
                required
                className="input-field"
                placeholder="e.g., Lunch at restaurant"
              />
            </div>
            
            <div className="form-group">
              <label>Category</label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({...formData, category: e.target.value})}
                className="input-field"
              >
                {categories.map(cat => (
                  <option key={cat.name} value={cat.name}>{cat.icon} {cat.name}</option>
                ))}
              </select>
            </div>
            
            <div className="form-group">
              <label>Tags (comma separated)</label>
              <input
                type="text"
                value={formData.tags}
                onChange={(e) => setFormData({...formData, tags: e.target.value})}
                className="input-field"
                placeholder="e.g., business, travel"
              />
            </div>
            
            <div className="form-group">
              <label>Receipt</label>
              <div className="receipt-controls">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={startCamera}
                >
                  📷 Take Photo
                </button>
                
                <label className="btn-secondary file-upload-btn">
                  📎 Upload Image
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    style={{display: 'none'}}
                  />
                </label>
              </div>
              
              {capturedImage && (
                <div className="image-preview">
                  <img src={capturedImage} alt="Receipt" />
                  <button
                    type="button"
                    className="btn-remove"
                    onClick={removeImage}
                  >
                    ×
                  </button>
                </div>
              )}
            </div>
            
            <div className="form-group">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={formData.recurring_enabled}
                  onChange={(e) => setFormData({...formData, recurring_enabled: e.target.checked})}
                />
                <span>Recurring Expense</span>
              </label>
              
              {formData.recurring_enabled && (
                <select
                  value={formData.recurring_frequency}
                  onChange={(e) => setFormData({...formData, recurring_frequency: e.target.value})}
                  className="input-field"
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              )}
            </div>
            
            <div className="form-actions">
              <button type="submit" className="btn-primary">
                {editingExpense ? 'Update Expense' : 'Add Expense'}
              </button>
              <button type="button" className="btn-secondary" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Camera View */}
      <video 
        ref={videoRef} 
        autoPlay 
        playsInline
        style={{ display: showCamera ? 'block' : 'none' }}
        className="camera-video"
      />
      
      {showCamera && (
        <div className="camera-controls">
          <button className="btn-primary" onClick={capturePhoto}>
            Capture Photo
          </button>
          <button className="btn-secondary" onClick={stopCamera}>
            Cancel
          </button>
        </div>
      )}
      
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {/* Expenses List */}
      <div className="expenses-container">
        <h2>Expenses</h2>
        
        {expenses.length === 0 ? (
          <div className="empty-state">
            <p>No expenses found. Add your first expense to get started!</p>
          </div>
        ) : (
          <div className="expenses-list">
            {expenses.map(expense => (
              <div key={expense.id} className="expense-card">
                <div className="expense-header">
                  <div className="expense-category">
                    {categories.find(c => c.name === expense.category)?.icon} {expense.category}
                  </div>
                  <div className="expense-amount">${expense.amount.toFixed(2)}</div>
                </div>
                
                <div className="expense-description">{expense.description}</div>
                <div className="expense-date">{new Date(expense.date).toLocaleDateString()}</div>
                
                {expense.tags && expense.tags.length > 0 && (
                  <div className="expense-tags">
                    {expense.tags.map((tag, idx) => (
                      <span key={idx} className="tag">{tag}</span>
                    ))}
                  </div>
                )}
                
                {expense.receipt_base64 && (
                  <div className="expense-receipt">
                    <img src={expense.receipt_base64} alt="Receipt" />
                  </div>
                )}
                
                {expense.recurring_rule?.enabled && (
                  <div className="recurring-badge">
                    🔄 Recurring ({expense.recurring_rule.frequency})
                  </div>
                )}
                
                <div className="expense-actions">
                  <button 
                    className="btn-edit"
                    onClick={() => handleEdit(expense)}
                  >
                    Edit
                  </button>
                  <button 
                    className="btn-delete"
                    onClick={() => handleDelete(expense.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
