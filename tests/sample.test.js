const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDb, loadSql, DB } = require('../src/core/db');
const { createApi } = require('../src/core/api');

test('setup with sample data builds a consistent demo school', async () => {
  const db = await openDb(null);
  const api = createApi(db);
  const { user } = api.call('auth.setup', { school_name: 'Demo', full_name: 'A', username: 'a', password: 'secret1', password_confirm: 'secret1', load_sample: true });
  const call = (m, a) => api.call(m, a, user);
  const sessions = call('sessions.list');
  assert.equal(sessions.length, 2);
  assert.equal(call('students.list', { session_id: sessions.find((s) => s.name === '2026-27').id }).length, 14);
  const gs = call('guardians.list', {});
  assert.equal(gs.length, 8);
  // every family's statement balance equals dues minus advance
  for (const g of gs) {
    const st = call('guardians.statement', { guardian_id: g.id });
    const d = call('guardians.get', { id: g.id });
    assert.equal(st.balance, d.due - d.advance, g.name);
  }
  const aslam = gs.find((g) => g.name.startsWith('Muhammad Aslam'));
  const ch = call('challans.list', { guardian_id: aslam.id, status: 'Active' });
  assert.ok(ch.length >= 1);
  const full = call('challans.get', { id: ch[ch.length - 1].id });
  assert.equal(full.snapshot.children.length, 3);
  assert.throws(() => call('sample.load'), /empty/);
});

test('a database from another app version is kept aside and replaced by a clean one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-'));
  const file = path.join(dir, 'school.db');
  const SQL = await loadSql();
  const old = new DB(SQL, file, null);
  old.raw.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  old.save(); old.raw.close();
  const db = await openDb(file);
  assert.equal(db.value('PRAGMA user_version'), 3);
  assert.equal(db.value('SELECT COUNT(*) FROM users'), 0);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.legacy-')));
});
