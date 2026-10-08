const { getDb } = require('../database/db');
const { requireRole, audit, getCurrentUser } = require('./helpers');

const PAYMENT_METHODS = ['Cash', 'Bank', 'Online Transfer', 'Cheque', 'Other'];

function normalizeExpense(data = {}) {
  data = data || {};
  const category = String(data.category || '').trim();
  const description = String(data.description || '').trim();
  const expenseDate = String(data.expense_date || '').trim();
  const amount = Number(data.amount);
  const paymentMethod = String(data.payment_method || '').trim();

  if (!category) throw new Error('Expense category is required');
  if (!description) throw new Error('Expense description is required');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99) {
    throw new Error('Amount must be greater than zero and no more than 999,999,999,999.99');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) ||
      !Number.isFinite(Date.parse(`${expenseDate}T00:00:00.000Z`)) ||
      new Date(`${expenseDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== expenseDate) {
    throw new Error('A valid expense date is required');
  }
  if (!PAYMENT_METHODS.includes(paymentMethod)) throw new Error('Invalid payment method');
  if (category.length > 100) throw new Error('Expense category must be 100 characters or fewer');
  if (description.length > 500) throw new Error('Expense description must be 500 characters or fewer');

  const payee = String(data.payee || '').trim();
  const referenceNumber = String(data.reference_number || '').trim();
  const notes = String(data.notes || '').trim();
  if (payee.length > 200) throw new Error('Payee must be 200 characters or fewer');
  if (referenceNumber.length > 100) throw new Error('Reference number must be 100 characters or fewer');
  if (notes.length > 1000) throw new Error('Notes must be 1,000 characters or fewer');
  return {
    category,
    description,
    payee: payee || null,
    amount: Math.round((amount + Number.EPSILON) * 100) / 100,
    expense_date: expenseDate,
    payment_method: paymentMethod,
    reference_number: referenceNumber || null,
    notes: notes || null
  };
}

function list(filters = {}) {
  requireRole('Administrator', 'Accountant');
  let sql = `
    SELECT e.*, u.full_name AS created_by_name
    FROM expenses e
    LEFT JOIN users u ON u.id = e.created_by
    WHERE 1=1
  `;
  const params = [];

  if (filters.from_date) {
    sql += ' AND e.expense_date >= ?';
    params.push(filters.from_date);
  }
  if (filters.to_date) {
    sql += ' AND e.expense_date <= ?';
    params.push(filters.to_date);
  }
  if (filters.category) {
    sql += ' AND e.category = ?';
    params.push(filters.category);
  }
  if (filters.payment_method) {
    sql += ' AND e.payment_method = ?';
    params.push(filters.payment_method);
  }
  if (filters.status && filters.status !== 'All') {
    sql += ' AND e.status = ?';
    params.push(filters.status);
  }
  if (filters.q) {
    const q = `%${String(filters.q).trim()}%`;
    sql += ' AND (e.category LIKE ? OR e.description LIKE ? OR e.payee LIKE ? OR e.reference_number LIKE ?)';
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY e.expense_date DESC, e.id DESC';
  return getDb().prepare(sql).all(...params);
}

function create(data = {}) {
  requireRole('Administrator', 'Accountant');
  const expense = normalizeExpense(data);
  const user = getCurrentUser();
  const result = getDb().prepare(`
    INSERT INTO expenses (
      category, description, payee, amount, expense_date, payment_method,
      reference_number, notes, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    expense.category, expense.description, expense.payee, expense.amount,
    expense.expense_date, expense.payment_method, expense.reference_number,
    expense.notes, user?.id || null, user?.id || null
  );
  audit('create', 'expenses', result.lastInsertRowid, null, expense);
  return { success: true, id: result.lastInsertRowid };
}

function update(data = {}) {
  requireRole('Administrator', 'Accountant');
  data = data || {};
  const id = Number(data.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('A valid expense is required');

  const db = getDb();
  const old = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
  if (!old) throw new Error('Expense not found');
  if (old.status === 'Voided') throw new Error('Voided expenses cannot be edited');

  const expense = normalizeExpense(data);
  const user = getCurrentUser();
  db.prepare(`
    UPDATE expenses SET
      category = ?, description = ?, payee = ?, amount = ?, expense_date = ?,
      payment_method = ?, reference_number = ?, notes = ?, updated_by = ?,
      updated_at = datetime('now')
    WHERE id = ? AND status = 'Recorded'
  `).run(
    expense.category, expense.description, expense.payee, expense.amount,
    expense.expense_date, expense.payment_method, expense.reference_number,
    expense.notes, user?.id || null, id
  );
  audit('update', 'expenses', id, old, expense);
  return { success: true };
}

function voidExpense(id) {
  requireRole('Administrator', 'Accountant');
  const expenseId = Number(id);
  if (!Number.isInteger(expenseId) || expenseId <= 0) throw new Error('A valid expense is required');
  const db = getDb();
  const old = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
  if (!old) throw new Error('Expense not found');
  if (old.status === 'Voided') throw new Error('Expense is already voided');

  const user = getCurrentUser();
  db.prepare(`
    UPDATE expenses SET status = 'Voided', updated_by = ?, updated_at = datetime('now')
    WHERE id = ? AND status = 'Recorded'
  `).run(user?.id || null, expenseId);
  audit('void', 'expenses', expenseId, old, { ...old, status: 'Voided' });
  return { success: true };
}

module.exports = { list, create, update, voidExpense };
