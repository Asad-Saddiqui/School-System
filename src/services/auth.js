const bcrypt = require('bcryptjs');
const { getDb } = require('../database/db');
const { setCurrentUser, getCurrentUser, audit, requireAuth, requireRole } = require('./helpers');

function login({ username, password }) {
  if (!username || !password) throw new Error('Username and password are required');
  const db = getDb();
  const user = db.prepare(`
    SELECT id, username, password_hash, full_name, role, status
    FROM users WHERE username = ?
  `).get(username.trim());

  if (!user || user.status !== 'Active') throw new Error('Invalid username or password');
  if (!bcrypt.compareSync(password, user.password_hash)) {
    throw new Error('Invalid username or password');
  }

  const sessionUser = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role
  };
  setCurrentUser(sessionUser);
  audit('login', 'auth', user.id, null, { username: user.username });
  return { success: true, user: sessionUser };
}

function logout() {
  const user = getCurrentUser();
  if (user) audit('logout', 'auth', user.id, null, null);
  setCurrentUser(null);
  return { success: true };
}

function currentUser() {
  return { user: getCurrentUser() };
}

function changePassword({ currentPassword, newPassword }) {
  const user = requireAuth();
  if (!newPassword || newPassword.length < 4) {
    throw new Error('New password must be at least 4 characters');
  }
  const db = getDb();
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
  if (!bcrypt.compareSync(currentPassword, row.password_hash)) {
    throw new Error('Current password is incorrect');
  }
  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(hash, user.id);
  audit('change_password', 'auth', user.id, null, null);
  return { success: true };
}

function listUsers() {
  requireRole('Administrator');
  return getDb().prepare(`
    SELECT id, username, full_name, role, status, created_at
    FROM users ORDER BY username
  `).all();
}

function createUser(data) {
  requireRole('Administrator');
  const { username, password, full_name, role } = data;
  if (!username || !password || !full_name || !role) {
    throw new Error('All fields are required');
  }
  const hash = bcrypt.hashSync(password, 10);
  try {
    const result = getDb().prepare(`
      INSERT INTO users (username, password_hash, full_name, role, status)
      VALUES (?, ?, ?, ?, 'Active')
    `).run(username.trim(), hash, full_name.trim(), role);
    audit('create', 'users', result.lastInsertRowid, null, { username, full_name, role });
    return { success: true, id: result.lastInsertRowid };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new Error('Username already exists');
    throw e;
  }
}

function updateUser(data) {
  requireRole('Administrator');
  const { id, full_name, role, status, password } = data;
  const db = getDb();
  const old = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!old) throw new Error('User not found');

  if (password) {
    const hash = bcrypt.hashSync(password, 10);
    db.prepare(`
      UPDATE users SET full_name = ?, role = ?, status = ?, password_hash = ?,
      updated_at = datetime('now') WHERE id = ?
    `).run(full_name, role, status, hash, id);
  } else {
    db.prepare(`
      UPDATE users SET full_name = ?, role = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(full_name, role, status, id);
  }
  audit('update', 'users', id, { full_name: old.full_name, role: old.role, status: old.status }, data);
  return { success: true };
}

function deactivateUser(id) {
  requireRole('Administrator');
  const user = requireAuth();
  if (Number(id) === user.id) throw new Error('Cannot deactivate your own account');
  getDb().prepare(`UPDATE users SET status = 'Inactive', updated_at = datetime('now') WHERE id = ?`).run(id);
  audit('deactivate', 'users', id, null, null);
  return { success: true };
}

module.exports = {
  login, logout, currentUser, changePassword,
  listUsers, createUser, updateUser, deactivateUser
};
