const { getDb } = require('../database/db');
const { requireAuth, requireRole, audit, getSettingsMap } = require('./helpers');

function getSettings() {
  requireAuth();
  return getSettingsMap();
}

function updateSettings(data) {
  requireRole('Administrator');
  const db = getDb();
  const upsert = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(data)) {
      upsert.run(key, String(value));
    }
  });
  tx();
  audit('update', 'settings', null, null, data);
  return { success: true };
}

function listAudit(filters = {}) {
  requireRole('Administrator');
  let sql = 'SELECT * FROM audit_logs WHERE 1=1';
  const params = [];
  if (filters.module) { sql += ' AND module = ?'; params.push(filters.module); }
  if (filters.from_date) { sql += ' AND date(created_at) >= ?'; params.push(filters.from_date); }
  if (filters.to_date) { sql += ' AND date(created_at) <= ?'; params.push(filters.to_date); }
  if (filters.q) {
    sql += ' AND (username LIKE ? OR action LIKE ? OR module LIKE ?)';
    const q = `%${filters.q}%`;
    params.push(q, q, q);
  }
  sql += ' ORDER BY id DESC LIMIT 500';
  return getDb().prepare(sql).all(...params);
}

module.exports = { getSettings, updateSettings, listAudit };
