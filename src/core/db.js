// Thin wrapper over sql.js with a better-sqlite3-like API and atomic file persistence.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const { SCHEMA } = require('./schema');

let SQLPromise = null;
function loadSql() {
  if (!SQLPromise) {
    let dist = path.dirname(require.resolve('sql.js'));
    const sep = path.sep;
    if (dist.includes(`${sep}app.asar${sep}`)) {
      dist = dist.replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`);
    }
    SQLPromise = initSqlJs({ locateFile: (f) => path.join(dist, f) });
  }
  return SQLPromise;
}

class DB {
  constructor(SQL, file, data) {
    this.SQL = SQL;
    this.file = file || null;
    this.raw = data ? new SQL.Database(data) : new SQL.Database();
    this.raw.run('PRAGMA foreign_keys = ON');
    this.depth = 0;
    this.timer = null;
  }

  run(sql, params = []) {
    this.raw.run(sql, params);
    const changes = this.raw.getRowsModified();
    const r = this.raw.exec('SELECT last_insert_rowid()');
    this.schedule();
    return { changes, lastId: r[0].values[0][0] };
  }

  all(sql, params = []) {
    const stmt = this.raw.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  get(sql, params = []) {
    return this.all(sql, params)[0];
  }

  value(sql, params = []) {
    const row = this.get(sql, params);
    return row ? Object.values(row)[0] : undefined;
  }

  // Nested calls join the outer transaction.
  tx(fn) {
    if (this.depth > 0) return fn();
    this.raw.run('BEGIN');
    this.depth++;
    try {
      const out = fn();
      this.raw.run('COMMIT');
      this.depth--;
      this.save(); // every finished action is written to disk straight away
      return out;
    } catch (e) {
      try { this.raw.run('ROLLBACK'); } catch (_) { /* already rolled back */ }
      this.depth--;
      throw e;
    }
  }

  schedule() {
    if (!this.file || this.depth > 0) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; try { this.save(); } catch (e) { console.error(e.message); } }, 150);
  }

  save() {
    if (!this.file) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const buf = Buffer.from(this.raw.export());
    const tmp = `${this.file}.tmp`;
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, this.file);
        return;
      } catch (e) {
        lastErr = e;
        try { fs.writeFileSync(this.file, buf); return; } catch (e2) { lastErr = e2; } // rename blocked: write in place
        const until = Date.now() + 80 * (attempt + 1);
        while (Date.now() < until) { /* brief wait, then retry */ }
      }
    }
    const err = new Error(`Could not save the data file (${lastErr.code || lastErr.message}). Close other copies of the app and check that the folder is writable.`);
    err.isSaveError = true;
    throw err;
  }

  close() {
    this.save();
    this.raw.close();
  }
}

async function openDb(file) {
  const SQL = await loadSql();
  let data = null;
  if (file && fs.existsSync(file)) data = fs.readFileSync(file);
  let db = new DB(SQL, file, data);
  // A file from another version of the app (tables but no schema version) cannot be migrated:
  // keep it aside untouched and start with a clean database.
  const tables = db.value(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`);
  if (file && data && db.value('PRAGMA user_version') === 0 && tables > 0) {
    db.raw.close();
    fs.renameSync(file, `${file}.legacy-${Date.now()}`);
    db = new DB(SQL, file, null);
  }
  migrate(db);
  if (file) db.save();
  return db;
}

const SCHEMA_V2 = `
ALTER TABLE challans ADD COLUMN code TEXT;
CREATE UNIQUE INDEX idx_challans_code ON challans(code);
CREATE TABLE challan_proofs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challan_id INTEGER NOT NULL REFERENCES challans(id),
  stored_name TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  deposit_date TEXT,
  bank_ref TEXT,
  amount INTEGER,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Verified','Rejected')),
  reject_reason TEXT,
  payment_id INTEGER REFERENCES payments(id),
  uploaded_by TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  verified_by TEXT,
  verified_at TEXT
);
CREATE INDEX idx_proofs_challan ON challan_proofs(challan_id);
`;

const SCHEMA_V3 = `
CREATE TABLE expense_heads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_no TEXT NOT NULL UNIQUE,
  spent_on TEXT NOT NULL,
  head_id INTEGER NOT NULL REFERENCES expense_heads(id),
  amount INTEGER NOT NULL CHECK(amount > 0),
  paid_to TEXT,
  method TEXT NOT NULL DEFAULT 'Cash',
  reference TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Void')),
  void_reason TEXT,
  user_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_expenses_date ON expenses(spent_on, status);
ALTER TABLE users ADD COLUMN last_login TEXT;
`;
const DEFAULT_EXPENSE_HEADS = ['Salaries', 'Rent', 'Electricity', 'Water & Gas', 'Internet & Phone', 'Stationery & Supplies',
  'Repairs & Maintenance', 'Transport & Fuel', 'Events & Activities', 'Marketing', 'Other'];

function migrate(db) {
  const { newChallanCode } = require('./util');
  let v = db.value('PRAGMA user_version');
  if (v < 1) { db.raw.exec(SCHEMA); db.raw.run('PRAGMA user_version = 1'); v = 1; }
  if (v < 2) {
    db.raw.exec(SCHEMA_V2);
    // every challan issued before this version gets its bank code now
    for (const r of db.all('SELECT id, snapshot FROM challans WHERE code IS NULL')) {
      const code = newChallanCode((c) => !!db.get('SELECT 1 FROM challans WHERE code = ?', [c]));
      db.raw.run('UPDATE challans SET code = ? WHERE id = ?', [code, r.id]);
    }
    db.raw.run('PRAGMA user_version = 2');
    v = 2;
  }
  if (v < 3) {
    db.raw.exec(SCHEMA_V3);
    for (const name of DEFAULT_EXPENSE_HEADS) db.raw.run('INSERT INTO expense_heads (name) VALUES (?)', [name]);
    db.raw.run('PRAGMA user_version = 3');
  }
}

module.exports = { openDb, DB, loadSql };
