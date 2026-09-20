const path = require('path');
const fs = require('fs');
const { initDatabase, getDb, closeDatabase } = require('../src/database/db');

async function main() {
  const p = path.join(__dirname, 'test-school.db');
  if (fs.existsSync(p)) fs.unlinkSync(p);

  await initDatabase(p);
  const db = getDb();

  console.log('users', db.prepare('SELECT username, role FROM users').all());
  console.log('settings', db.prepare('SELECT COUNT(*) AS c FROM settings').get());

  const r = db.prepare(
    'INSERT INTO academic_sessions (session_name, start_date, end_date, status) VALUES (?, ?, ?, ?)'
  ).run('2026-2027', '2026-04-01', '2027-03-31', 'Active');
  console.log('session id', r.lastInsertRowid);

  const sessions = db.prepare('SELECT * FROM academic_sessions').all();
  console.log('sessions', sessions);

  closeDatabase();
  fs.unlinkSync(p);
  console.log('OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
