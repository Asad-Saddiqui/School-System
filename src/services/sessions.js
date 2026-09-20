const { getDb } = require('../database/db');
const { requireAuth, audit } = require('./helpers');

function list() {
  requireAuth();
  return getDb().prepare(`
    SELECT s.*,
      (SELECT COUNT(*) FROM classes c WHERE c.session_id = s.id) AS class_count,
      (SELECT COUNT(*) FROM student_enrollments e WHERE e.session_id = s.id AND e.status = 'Active') AS student_count
    FROM academic_sessions s
    ORDER BY s.start_date DESC
  `).all();
}

function get(id) {
  requireAuth();
  return getDb().prepare('SELECT * FROM academic_sessions WHERE id = ?').get(id);
}

function create(data) {
  requireAuth();
  const { session_name, start_date, end_date, status } = data;
  if (!session_name || !start_date || !end_date) {
    throw new Error('Session name, start date and end date are required');
  }
  if (new Date(end_date) < new Date(start_date)) {
    throw new Error('End date must be after start date');
  }
  const db = getDb();
  const st = status || 'Active';

  const tx = db.transaction(() => {
    if (st === 'Active') {
      db.prepare(`UPDATE academic_sessions SET status = 'Closed', updated_at = datetime('now') WHERE status = 'Active'`).run();
    }
    const result = db.prepare(`
      INSERT INTO academic_sessions (session_name, start_date, end_date, status)
      VALUES (?, ?, ?, ?)
    `).run(session_name.trim(), start_date, end_date, st);
    return result.lastInsertRowid;
  });

  try {
    const id = tx();
    audit('create', 'sessions', id, null, data);
    return { success: true, id };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new Error('Session name already exists');
    throw e;
  }
}

function update(data) {
  requireAuth();
  const { id, session_name, start_date, end_date, status } = data;
  const db = getDb();
  const old = db.prepare('SELECT * FROM academic_sessions WHERE id = ?').get(id);
  if (!old) throw new Error('Session not found');

  const tx = db.transaction(() => {
    if (status === 'Active' && old.status !== 'Active') {
      db.prepare(`UPDATE academic_sessions SET status = 'Closed', updated_at = datetime('now') WHERE status = 'Active'`).run();
    }
    db.prepare(`
      UPDATE academic_sessions
      SET session_name = ?, start_date = ?, end_date = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(session_name.trim(), start_date, end_date, status, id);
  });

  try {
    tx();
    audit('update', 'sessions', id, old, data);
    return { success: true };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new Error('Session name already exists');
    throw e;
  }
}

function setActive(id) {
  requireAuth();
  const db = getDb();
  const session = db.prepare('SELECT * FROM academic_sessions WHERE id = ?').get(id);
  if (!session) throw new Error('Session not found');

  const tx = db.transaction(() => {
    db.prepare(`UPDATE academic_sessions SET status = 'Closed', updated_at = datetime('now') WHERE status = 'Active'`).run();
    db.prepare(`UPDATE academic_sessions SET status = 'Active', updated_at = datetime('now') WHERE id = ?`).run(id);
  });
  tx();
  audit('set_active', 'sessions', id, null, { session_name: session.session_name });
  return { success: true };
}

module.exports = { list, get, create, update, setActive };
