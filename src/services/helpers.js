const { getDb } = require('../database/db');

let currentUser = null;

function setCurrentUser(user) {
  currentUser = user ? { ...user } : null;
}

function getCurrentUser() {
  return currentUser;
}

function requireAuth() {
  if (!currentUser) throw new Error('Authentication required');
  return currentUser;
}

function requireRole(...roles) {
  const user = requireAuth();
  if (!roles.includes(user.role)) {
    throw new Error('Insufficient permissions');
  }
  return user;
}

function canAccess(module) {
  const user = requireAuth();
  const map = {
    Administrator: ['*'],
    Accountant: [
      'dashboard', 'students:read', 'fees', 'vouchers', 'payments',
      'ledger', 'reports', 'discounts', 'feeAssignments'
    ],
    Staff: [
      'dashboard', 'students', 'classes', 'sessions:read',
      'enrollments', 'reports:basic'
    ]
  };
  const allowed = map[user.role] || [];
  if (allowed.includes('*')) return true;
  return allowed.some((a) => module === a || module.startsWith(a));
}

function audit(action, module, recordId, oldValue, newValue) {
  const db = getDb();
  const user = currentUser;
  db.prepare(`
    INSERT INTO audit_logs (user_id, username, action, module, record_id, old_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    user?.id || null,
    user?.username || 'system',
    action,
    module,
    recordId != null ? String(recordId) : null,
    oldValue != null ? JSON.stringify(oldValue) : null,
    newValue != null ? JSON.stringify(newValue) : null
  );
}

function getSetting(key, fallback = null) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function getSettingsMap() {
  const rows = getDb().prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function nextSequence(name) {
  const db = getDb();
  const existing = db.prepare('SELECT value FROM sequences WHERE name = ?').get(name);
  if (!existing) {
    db.prepare('INSERT INTO sequences (name, value) VALUES (?, 1)').run(name);
    return 1;
  }
  const next = existing.value + 1;
  db.prepare('UPDATE sequences SET value = ? WHERE name = ?').run(next, name);
  return next;
}

module.exports = {
  setCurrentUser,
  getCurrentUser,
  requireAuth,
  requireRole,
  canAccess,
  audit,
  getSetting,
  getSettingsMap,
  nextSequence
};
