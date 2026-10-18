const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { replaceFileSync } = require('./file-utils');

let SQL = null;
let nativeDb = null;
let dbPath = null;
let wrapper = null;
let saveTimer = null;

function getDb() {
  if (!wrapper) throw new Error('Database not initialized');
  return wrapper;
}

function getDbPath() {
  return dbPath;
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    persist();
  }, 100);
}

function persist() {
  if (!nativeDb || !dbPath) return;
  const data = nativeDb.export();
  const buffer = Buffer.from(data);
  // Replace a complete file so killing the process cannot leave a truncated database.
  const pendingPath = `${dbPath}.pending-${process.pid}`;
  let descriptor;
  try {
    descriptor = fs.openSync(pendingPath, 'w', 0o600);
    fs.writeFileSync(descriptor, buffer);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    replaceFileSync(pendingPath, dbPath);
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(pendingPath)) fs.unlinkSync(pendingPath);
  }
}

class Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
  }

  run(...params) {
    const stmt = this.db.prepare(this.sql);
    try {
      if (params.length) stmt.bind(normalizeParams(params));
      stmt.step();
      const changes = this.db.getRowsModified();
      // last_insert_rowid
      const idStmt = this.db.prepare('SELECT last_insert_rowid() AS id');
      idStmt.step();
      const row = idStmt.getAsObject();
      idStmt.free();
      scheduleSave();
      return { changes, lastInsertRowid: row.id };
    } finally {
      stmt.free();
    }
  }

  get(...params) {
    const stmt = this.db.prepare(this.sql);
    try {
      if (params.length) stmt.bind(normalizeParams(params));
      if (!stmt.step()) return undefined;
      return stmt.getAsObject();
    } finally {
      stmt.free();
    }
  }

  all(...params) {
    const stmt = this.db.prepare(this.sql);
    try {
      if (params.length) stmt.bind(normalizeParams(params));
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      return rows;
    } finally {
      stmt.free();
    }
  }
}

function normalizeParams(params) {
  // better-sqlite3 style: run(a,b,c) or run(...array)
  if (params.length === 1 && Array.isArray(params[0])) return params[0];
  return params.map((p) => (p === undefined ? null : p));
}

class DatabaseWrapper {
  constructor(db) {
    this._db = db;
  }

  prepare(sql) {
    return new Statement(this._db, sql);
  }

  exec(sql) {
    this._db.exec(sql);
    scheduleSave();
  }

  pragma(statement) {
    // support "foreign_keys = ON" style
    try {
      this._db.run(`PRAGMA ${statement}`);
    } catch (_) {
      // ignore unsupported
    }
  }

  transaction(fn) {
    return (...args) => {
      this._db.run('BEGIN');
      try {
        const result = fn(...args);
        this._db.run('COMMIT');
        persist();
        return result;
      } catch (e) {
        try { this._db.run('ROLLBACK'); } catch (_) {}
        throw e;
      }
    };
  }

  close({ save = true } = {}) {
    try {
      if (save) persist();
    } finally {
      this._db.close();
    }
  }
}

async function initDatabase(filePath, { seedDemo = true } = {}) {
  dbPath = filePath;

  // Packaged Electron: resolve sql.js dist (wasm must load from asar.unpacked when present)
  let sqlDist = path.dirname(require.resolve('sql.js'));
  if (sqlDist.includes(`${path.sep}app.asar${path.sep}`)) {
    sqlDist = sqlDist.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);
  }
  SQL = await initSqlJs({
    locateFile: (file) => path.join(sqlDist, file)
  });

  if (fs.existsSync(filePath)) {
    const fileBuffer = fs.readFileSync(filePath);
    nativeDb = new SQL.Database(fileBuffer);
  } else {
    nativeDb = new SQL.Database();
  }

  wrapper = new DatabaseWrapper(nativeDb);
  wrapper.pragma('foreign_keys = ON');
  runMigrations();
  seedDefaults();
  // Demo data only after initial setup is complete (or existing install)
  const setupDone = wrapper.prepare(`SELECT value FROM settings WHERE key = 'setup_completed'`).get();
  if (!seedDemo) {
    // Imported data, including an intentionally empty school, must stay as imported
    // on future launches rather than receiving sample students or sample arrears.
    for (const key of ['demo_data_seeded', 'arrears_sample_seeded']) {
      wrapper.prepare(`
        INSERT INTO settings (key, value) VALUES (?, '1')
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(key);
    }
  } else if (setupDone && setupDone.value === '1') {
    seedDemoData();
    seedArrearsSample();
  }
  persist();
  return wrapper;
}

function runMigrations() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  wrapper.exec(sql);

  // Additive columns for existing DBs (CREATE IF NOT EXISTS will not alter)
  const payCols = wrapper.prepare('PRAGMA table_info(payments)').all().map((c) => c.name);
  if (!payCols.includes('challan_image')) {
    wrapper.exec('ALTER TABLE payments ADD COLUMN challan_image TEXT');
  }

  const userCols = wrapper.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('recovery_question')) {
    wrapper.exec('ALTER TABLE users ADD COLUMN recovery_question TEXT');
  }
  if (!userCols.includes('recovery_answer_hash')) {
    wrapper.exec('ALTER TABLE users ADD COLUMN recovery_answer_hash TEXT');
  }

  // Existing installs with users are treated as already set up
  const userCount = wrapper.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount > 0) {
    wrapper.prepare(`
      INSERT INTO settings (key, value) VALUES ('setup_completed', '1')
      ON CONFLICT(key) DO NOTHING
    `).run();
  }

  // Guardian feature compatibility for existing databases
  const guardianTable = wrapper.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'guardians'").get();
  if (!guardianTable) {
    wrapper.exec(`
      CREATE TABLE IF NOT EXISTS guardians (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guardian_name TEXT NOT NULL,
        relation_to_student TEXT NOT NULL DEFAULT 'Guardian',
        phone TEXT,
        alternate_phone TEXT,
        email TEXT,
        cnic TEXT,
        address TEXT,
        profession TEXT,
        status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS student_guardians (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        guardian_id INTEGER NOT NULL REFERENCES guardians(id) ON DELETE CASCADE,
        relation_to_student TEXT NOT NULL DEFAULT 'Guardian',
        is_primary INTEGER NOT NULL DEFAULT 1 CHECK(is_primary IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(student_id)
      );
    `);
  }
}

function seedDefaults() {
  // Do NOT auto-create admin — first launch uses Initial Setup wizard
  const defaults = {
    school_name: 'Sky Link Institute Of Technology Muzaffarabad',
    school_short_code: 'SLIT-MZD',
    school_address: 'Muzaffarabad (AJK)',
    school_reg_no: '',
    currency_symbol: 'Rs.',
    allow_overpayment: 'false',
    carry_forward_balance: 'true',
    late_fee_enabled: 'true',
    late_fee_amount: '500',
    student_id_prefix: 'STU-',
    voucher_prefix: 'FV-',
    school_phone: '',
    school_phone_2: '',
    bank_name: 'Bank of Azad Jammu & Kashmir',
    bank_branch: 'Gojra Branch MZD',
    account_title: 'Sky Link Institute Of Technology Muzaffarabad',
    account_number: ''
  };
  const insert = wrapper.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO NOTHING
  `);
  const tx = wrapper.transaction(() => {
    for (const [key, value] of Object.entries(defaults)) {
      insert.run(key, value);
    }
  });
  tx();
}

function seedDemoData(force = false) {
  const seeded = wrapper.prepare('SELECT value FROM settings WHERE key = ?').get('demo_data_seeded');
  if (!force && seeded && seeded.value === '1') return;
  if (force && seeded && seeded.value === '1') return;

  const studentCount = wrapper.prepare('SELECT COUNT(*) AS c FROM students').get().c;
  if (studentCount > 0) {
    wrapper.prepare(`
      INSERT INTO settings (key, value) VALUES ('demo_data_seeded', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
    return;
  }

  const admin = wrapper.prepare(`
    SELECT id FROM users WHERE role = 'Administrator' ORDER BY id LIMIT 1
  `).get();
  const adminId = admin ? admin.id : 1;

  const staffHash = bcrypt.hashSync('staff123', 10);
  const acctHash = bcrypt.hashSync('acct123', 10);

  const tx = wrapper.transaction(() => {
    // Extra users
    const userIns = wrapper.prepare(`
      INSERT INTO users (username, password_hash, full_name, role, status)
      VALUES (?, ?, ?, ?, ?)
    `);
    if (!wrapper.prepare('SELECT id FROM users WHERE username = ?').get('accountant')) {
      userIns.run('accountant', acctHash, 'Ali Accountant', 'Accountant', 'Active');
    }
    if (!wrapper.prepare('SELECT id FROM users WHERE username = ?').get('staff')) {
      userIns.run('staff', staffHash, 'Sara Staff', 'Staff', 'Active');
    }

    // Sessions — reuse if already created manually
    const sessIns = wrapper.prepare(`
      INSERT INTO academic_sessions (session_name, start_date, end_date, status)
      VALUES (?, ?, ?, ?)
    `);
    let prevSession = wrapper.prepare('SELECT id FROM academic_sessions WHERE session_name = ?').get('2025-2026');
    let currSession = wrapper.prepare('SELECT id FROM academic_sessions WHERE session_name = ?').get('2026-2027');
    if (!prevSession) {
      prevSession = { id: sessIns.run('2025-2026', '2025-04-01', '2026-03-31', 'Closed').lastInsertRowid };
    }
    if (!currSession) {
      // close other actives
      wrapper.prepare(`UPDATE academic_sessions SET status = 'Closed' WHERE status = 'Active'`).run();
      currSession = { id: sessIns.run('2026-2027', '2026-04-01', '2027-03-31', 'Active').lastInsertRowid };
    } else {
      wrapper.prepare(`UPDATE academic_sessions SET status = 'Closed' WHERE id != ?`).run(currSession.id);
      wrapper.prepare(`UPDATE academic_sessions SET status = 'Active' WHERE id = ?`).run(currSession.id);
    }
    const sidPrev = prevSession.id;
    const sid = currSession.id;

    // Classes for current session
    const classIns = wrapper.prepare(`
      INSERT INTO classes (class_name, class_code, session_id, status)
      VALUES (?, ?, ?, ?)
    `);
    const classDefs = [
      ['Nursery', 'NUR'],
      ['Grade 1', 'G1'],
      ['Grade 2', 'G2'],
      ['Grade 3', 'G3'],
      ['Grade 4', 'G4'],
      ['Grade 5', 'G5']
    ];
    const classIds = {};
    for (const [name, code] of classDefs) {
      let existing = wrapper.prepare(
        'SELECT id FROM classes WHERE session_id = ? AND class_code = ?'
      ).get(sid, code);
      if (!existing) {
        existing = { id: classIns.run(name, code, sid, 'Active').lastInsertRowid };
      }
      classIds[code] = existing.id;
    }
    // One class for previous session (history)
    let prevG1Row = wrapper.prepare(
      'SELECT id FROM classes WHERE session_id = ? AND class_code = ?'
    ).get(sidPrev, 'G1');
    if (!prevG1Row) {
      prevG1Row = { id: classIns.run('Grade 1', 'G1', sidPrev, 'Inactive').lastInsertRowid };
    }
    const prevG1 = prevG1Row.id;

    // Students
    const stuIns = wrapper.prepare(`
      INSERT INTO students (
        student_code, student_name, father_name, date_of_birth, gender,
        phone, alternate_phone, address, admission_date, status, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const students = [
      ['STU-000001', 'Ahmed Khan', 'Imran Khan', '2018-05-12', 'Male', '03001234567', '03007654321', 'House 12, Gulberg, Lahore', '2026-04-05', 'Active', 'New admission'],
      ['STU-000002', 'Fatima Ali', 'Ali Raza', '2017-09-20', 'Female', '03009876543', null, 'Block B, DHA Phase 5, Lahore', '2026-04-06', 'Active', null],
      ['STU-000003', 'Hassan Malik', 'Tariq Malik', '2016-01-08', 'Male', '03211234567', null, 'Model Town, Lahore', '2025-04-10', 'Active', 'Promoted from previous session'],
      ['STU-000004', 'Ayesha Siddiqui', 'Omar Siddiqui', '2018-11-03', 'Female', '03331234567', '03339876543', 'Johar Town, Lahore', '2026-04-08', 'Active', null],
      ['STU-000005', 'Bilal Ahmed', 'Naveed Ahmed', '2015-07-22', 'Male', '03451234567', null, 'Cantt, Lahore', '2025-04-12', 'Active', null],
      ['STU-000006', 'Zainab Noor', 'Asif Noor', '2017-03-15', 'Female', '03151234567', null, 'Faisal Town, Lahore', '2026-04-10', 'Active', 'Sibling discount'],
      ['STU-000007', 'Usman Farooq', 'Farooq Sheikh', '2014-12-01', 'Male', '03011112222', null, 'Garden Town, Lahore', '2024-04-01', 'Active', null],
      ['STU-000008', 'Maryam Iqbal', 'Iqbal Hussain', '2019-02-28', 'Female', '03023334444', null, 'Wapda Town, Lahore', '2026-04-12', 'Active', null],
      ['STU-000009', 'Hamza Shah', 'Shahid Shah', '2016-08-19', 'Male', '03035556666', null, 'Township, Lahore', '2025-04-15', 'Inactive', 'Left school'],
      ['STU-000010', 'Sana Javed', 'Javed Iqbal', '2018-06-30', 'Female', '03047778888', '03049990000', 'Bahria Town, Lahore', '2026-04-15', 'Active', null]
    ];
    const studentIds = [];
    for (const s of students) {
      const r = stuIns.run(...s);
      studentIds.push(r.lastInsertRowid);
    }

    // Enrollments
    const enrIns = wrapper.prepare(`
      INSERT INTO student_enrollments (student_id, session_id, class_id, enrollment_date, status, remarks)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const enrollMap = [
      [0, 'NUR', '2026-04-05', 'Active'],
      [1, 'G1', '2026-04-06', 'Active'],
      [2, 'G2', '2026-04-01', 'Active'],
      [3, 'G1', '2026-04-08', 'Active'],
      [4, 'G3', '2026-04-01', 'Active'],
      [5, 'G1', '2026-04-10', 'Active'],
      [6, 'G5', '2026-04-01', 'Active'],
      [7, 'NUR', '2026-04-12', 'Active'],
      [8, 'G2', '2025-04-15', 'Withdrawn'],
      [9, 'G1', '2026-04-15', 'Active']
    ];
    const enrollmentIds = {};
    for (const [idx, code, date, status] of enrollMap) {
      const classId = status === 'Withdrawn' ? classIds.G2 : classIds[code];
      const r = enrIns.run(studentIds[idx], sid, classId, date, status, null);
      enrollmentIds[idx] = r.lastInsertRowid;
    }
    // Previous session enrollment for Hassan (promoted)
    enrIns.run(studentIds[2], sidPrev, prevG1, '2025-04-10', 'Promoted', 'Promoted to Grade 2');

    // Fee structures + components
    const fsIns = wrapper.prepare(`
      INSERT INTO fee_structures (name, session_id, class_id, status, effective_date)
      VALUES (?, ?, ?, ?, ?)
    `);
    const compIns = wrapper.prepare(`
      INSERT INTO fee_components (fee_structure_id, component_name, amount, frequency, effective_date, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const feePlans = {
      NUR: { name: 'Nursery Fee 2026-27', tuition: 4500, lab: 0, transport: 1500 },
      G1: { name: 'Grade 1 Fee 2026-27', tuition: 5500, lab: 500, transport: 1500 },
      G2: { name: 'Grade 2 Fee 2026-27', tuition: 6000, lab: 500, transport: 1500 },
      G3: { name: 'Grade 3 Fee 2026-27', tuition: 6500, lab: 800, transport: 1500 },
      G4: { name: 'Grade 4 Fee 2026-27', tuition: 7000, lab: 800, transport: 1800 },
      G5: { name: 'Grade 5 Fee 2026-27', tuition: 7500, lab: 1000, transport: 1800 }
    };
    const structureIds = {};
    const monthlyFee = {};
    for (const [code, plan] of Object.entries(feePlans)) {
      const fsId = fsIns.run(plan.name, sid, classIds[code], 'Active', '2026-04-01').lastInsertRowid;
      structureIds[code] = fsId;
      compIns.run(fsId, 'Tuition Fee', plan.tuition, 'Monthly', '2026-04-01', 'Active');
      if (plan.lab > 0) compIns.run(fsId, 'Lab Fee', plan.lab, 'Monthly', '2026-04-01', 'Active');
      compIns.run(fsId, 'Transport', plan.transport, 'Monthly', '2026-04-01', 'Active');
      compIns.run(fsId, 'Admission Fee', 5000, 'One-Time', '2026-04-01', 'Active');
      monthlyFee[code] = plan.tuition + plan.lab + plan.transport;
    }

    // Discounts
    const discIns = wrapper.prepare(`
      INSERT INTO student_discounts (student_id, session_id, discount_type, discount_value, reason, status, effective_date)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    discIns.run(studentIds[5], sid, 'Percentage', 10, 'Sibling discount', 'Active', '2026-04-10');
    discIns.run(studentIds[1], sid, 'Fixed', 500, 'Staff child concession', 'Active', '2026-04-06');
    discIns.run(studentIds[6], sid, 'Percentage', 15, 'Merit scholarship', 'Active', '2026-04-01');

    // Fee assignments for G1 and Nursery
    const asgIns = wrapper.prepare(`
      INSERT INTO fee_assignments (session_id, class_id, fee_structure_id, effective_date, assigned_by, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const itemIns = wrapper.prepare(`
      INSERT INTO fee_assignment_items (fee_assignment_id, student_id, gross_fee, discount_amount, net_fee)
      VALUES (?, ?, ?, ?, ?)
    `);

    function assignClass(code, studentIndexes, discountsByIdx) {
      const asgId = asgIns.run(sid, classIds[code], structureIds[code], '2026-04-01', adminId, `${code} class fee assignment`).lastInsertRowid;
      const gross = monthlyFee[code];
      for (const idx of studentIndexes) {
        const disc = discountsByIdx[idx] || 0;
        itemIns.run(asgId, studentIds[idx], gross, disc, Math.max(0, gross - disc));
      }
      return asgId;
    }

    const g1Gross = monthlyFee.G1;
    const asgG1 = assignClass('G1', [1, 3, 5, 9], {
      1: 500,
      5: Math.round(g1Gross * 0.1)
    });
    const asgNur = assignClass('NUR', [0, 7], {});
    const asgG2 = assignClass('G2', [2], {});
    const asgG3 = assignClass('G3', [4], {});
    const asgG5 = assignClass('G5', [6], {
      6: Math.round(monthlyFee.G5 * 0.15)
    });

    // Vouchers for Sep 2026
    const vIns = wrapper.prepare(`
      INSERT INTO fee_vouchers (
        voucher_number, student_id, enrollment_id, session_id, class_id,
        fee_month, fee_year, due_date, previous_balance, current_fee, discount,
        late_fee, other_charges, total_payable, paid_amount, remaining_balance,
        status, fee_assignment_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const viIns = wrapper.prepare(`
      INSERT INTO fee_voucher_items (voucher_id, component_name, amount, frequency)
      VALUES (?, ?, ?, ?)
    `);
    const payIns = wrapper.prepare(`
      INSERT INTO payments (voucher_id, student_id, amount, payment_method, payment_date, reference_number, collected_by, remarks)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const ledIns = wrapper.prepare(`
      INSERT INTO student_ledger (student_id, entry_date, description, debit, credit, balance, reference_type, reference_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const voucherSpecs = [
      { idx: 0, code: 'NUR', asg: asgNur, paid: true, method: 'Cash' },
      { idx: 1, code: 'G1', asg: asgG1, paid: true, method: 'Bank', disc: 500 },
      { idx: 2, code: 'G2', asg: asgG2, paid: false, method: null },
      { idx: 3, code: 'G1', asg: asgG1, paid: 'partial', method: 'Cash' },
      { idx: 4, code: 'G3', asg: asgG3, paid: true, method: 'Online Transfer' },
      { idx: 5, code: 'G1', asg: asgG1, paid: false, method: null, disc: Math.round(g1Gross * 0.1) },
      { idx: 6, code: 'G5', asg: asgG5, paid: true, method: 'Cheque', disc: Math.round(monthlyFee.G5 * 0.15) },
      { idx: 7, code: 'NUR', asg: asgNur, paid: false, method: null },
      { idx: 9, code: 'G1', asg: asgG1, paid: 'partial', method: 'Cash' }
    ];

    let vNum = 1;
    const balances = {};
    for (const spec of voucherSpecs) {
      const gross = monthlyFee[spec.code];
      const disc = spec.disc || 0;
      const current = Math.max(0, gross - disc);
      const total = current;
      let paid = 0;
      let status = 'Unpaid';
      if (spec.paid === true) {
        paid = total;
        status = 'Paid';
      } else if (spec.paid === 'partial') {
        paid = Math.round(total * 0.5);
        status = 'Partially Paid';
      }
      const remaining = Math.max(0, total - paid);
      const voucherNumber = `FV-2026-${String(vNum).padStart(6, '0')}`;
      vNum += 1;

      const vid = vIns.run(
        voucherNumber, studentIds[spec.idx], enrollmentIds[spec.idx], sid, classIds[spec.code],
        9, 2026, '2026-09-10', 0, current, disc,
        0, 0, total, paid, remaining,
        status, spec.asg
      ).lastInsertRowid;

      const plan = feePlans[spec.code];
      viIns.run(vid, 'Tuition Fee', plan.tuition, 'Monthly');
      if (plan.lab > 0) viIns.run(vid, 'Lab Fee', plan.lab, 'Monthly');
      viIns.run(vid, 'Transport', plan.transport, 'Monthly');

      const stuId = studentIds[spec.idx];
      const prevBal = balances[stuId] || 0;
      const afterDebit = prevBal + total;
      ledIns.run(stuId, '2026-09-01', `Fee voucher ${voucherNumber} for 9/2026`, total, 0, afterDebit, 'voucher', vid);
      balances[stuId] = afterDebit;

      if (paid > 0) {
        payIns.run(vid, stuId, paid, spec.method, '2026-09-08', spec.method === 'Bank' ? 'TRX-99021' : null, adminId, 'Seed payment');
        const afterCredit = afterDebit - paid;
        ledIns.run(stuId, '2026-09-08', `Payment against ${voucherNumber}`, 0, paid, afterCredit, 'payment', vid);
        balances[stuId] = afterCredit;
      }
    }

    // Audit sample
    const auditIns = wrapper.prepare(`
      INSERT INTO audit_logs (user_id, username, action, module, record_id, old_value, new_value)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    auditIns.run(adminId, 'admin', 'create', 'sessions', String(sid), null, JSON.stringify({ session_name: '2026-2027' }));
    auditIns.run(adminId, 'admin', 'create', 'students', String(studentIds[0]), null, JSON.stringify({ student_code: 'STU-000001' }));
    auditIns.run(adminId, 'admin', 'generate', 'vouchers', null, null, JSON.stringify({ month: 9, year: 2026, count: voucherSpecs.length }));

    wrapper.prepare(`
      INSERT INTO settings (key, value) VALUES ('demo_data_seeded', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
  });

  tx();
}

/** One-time sample: add Jul/Aug unpaid vouchers so challan shows arrears */
function seedArrearsSample(force = false) {
  const flag = wrapper.prepare('SELECT value FROM settings WHERE key = ?').get('arrears_sample_seeded');
  if (!force && flag && flag.value === '1') return;
  if (force && flag && flag.value === '1') return;

  const students = wrapper.prepare(`
    SELECT st.id AS student_id, st.student_code, e.id AS enrollment_id, e.session_id, e.class_id,
      c.class_code
    FROM students st
    JOIN student_enrollments e ON e.student_id = st.id AND e.status = 'Active'
    JOIN classes c ON c.id = e.class_id
    WHERE st.student_code IN ('STU-000002', 'STU-000005', 'STU-000010', 'STU-000003')
  `).all();

  if (!students.length) {
    wrapper.prepare(`
      INSERT INTO settings (key, value) VALUES ('arrears_sample_seeded', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
    return;
  }

  const feeByCode = {
    NUR: 6000,
    G1: 7500,
    G2: 8000,
    G3: 8800,
    G4: 9600,
    G5: 10300
  };

  const vIns = wrapper.prepare(`
    INSERT INTO fee_vouchers (
      voucher_number, student_id, enrollment_id, session_id, class_id,
      fee_month, fee_year, due_date, previous_balance, current_fee, discount,
      late_fee, other_charges, total_payable, paid_amount, remaining_balance,
      status, fee_assignment_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, ?, 0, ?, 'Unpaid', NULL)
  `);
  const viIns = wrapper.prepare(`
    INSERT INTO fee_voucher_items (voucher_id, component_name, amount, frequency)
    VALUES (?, ?, ?, 'Monthly')
  `);
  const ledIns = wrapper.prepare(`
    INSERT INTO student_ledger (student_id, entry_date, description, debit, credit, balance, reference_type, reference_id)
    VALUES (?, ?, ?, ?, 0, ?, 'voucher', ?)
  `);

  const lastV = wrapper.prepare(`
    SELECT voucher_number FROM fee_vouchers WHERE voucher_number LIKE 'FV-2026-%'
    ORDER BY id DESC LIMIT 1
  `).get();
  let vNum = 1;
  if (lastV) {
    const m = lastV.voucher_number.match(/(\d+)$/);
    if (m) vNum = parseInt(m[1], 10) + 1;
  }

  const tx = wrapper.transaction(() => {
    for (const st of students) {
      const amount = feeByCode[st.class_code] || 7500;
      const months = [
        { month: 7, year: 2026, due: '2026-07-10', label: '7/2026' },
        { month: 8, year: 2026, due: '2026-08-10', label: '8/2026' }
      ];
      let arrearsSum = 0;
      for (const mo of months) {
        const exists = wrapper.prepare(`
          SELECT id FROM fee_vouchers
          WHERE student_id = ? AND fee_month = ? AND fee_year = ? AND session_id = ?
            AND status != 'Cancelled'
        `).get(st.student_id, mo.month, mo.year, st.session_id);
        if (exists) {
          const rem = wrapper.prepare('SELECT remaining_balance FROM fee_vouchers WHERE id = ?').get(exists.id);
          arrearsSum += Number(rem?.remaining_balance || 0);
          continue;
        }
        const voucherNumber = `FV-2026-${String(vNum).padStart(6, '0')}`;
        vNum += 1;
        const vid = vIns.run(
          voucherNumber, st.student_id, st.enrollment_id, st.session_id, st.class_id,
          mo.month, mo.year, mo.due, amount, amount, amount
        ).lastInsertRowid;
        viIns.run(vid, 'Tuition Fee', Math.round(amount * 0.73));
        viIns.run(vid, 'Transport', Math.round(amount * 0.2));
        viIns.run(vid, 'Lab Fee', amount - Math.round(amount * 0.73) - Math.round(amount * 0.2));
        ledIns.run(
          st.student_id, mo.due,
          `Fee voucher ${voucherNumber} for ${mo.label}`,
          amount, amount, vid
        );
        arrearsSum += amount;
      }

      // Attach arrears onto latest Sep (or current) voucher for this student
      const sep = wrapper.prepare(`
        SELECT id, current_fee, paid_amount, discount FROM fee_vouchers
        WHERE student_id = ? AND session_id = ? AND fee_month = 9 AND fee_year = 2026
          AND status != 'Cancelled'
        ORDER BY id DESC LIMIT 1
      `).get(st.student_id, st.session_id);

      if (sep && arrearsSum > 0) {
        const current = Number(sep.current_fee) || 0;
        const paid = Number(sep.paid_amount) || 0;
        const totalPayable = current + arrearsSum;
        const remaining = Math.max(0, totalPayable - paid);
        const status = paid <= 0 ? 'Unpaid' : (remaining <= 0 ? 'Paid' : 'Partially Paid');
        wrapper.prepare(`
          UPDATE fee_vouchers
          SET previous_balance = ?, total_payable = ?, remaining_balance = ?, status = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(arrearsSum, totalPayable, remaining, status, sep.id);
      }
    }

    wrapper.prepare(`
      INSERT INTO settings (key, value) VALUES ('arrears_sample_seeded', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
  });
  tx();
}

function closeDatabase(options) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (wrapper) {
    try {
      wrapper.close(options);
    } finally {
      wrapper = null;
      nativeDb = null;
    }
  }
}

async function reopenDatabase(filePath, options) {
  closeDatabase();
  return initDatabase(filePath || dbPath, options);
}

module.exports = {
  initDatabase,
  getDb,
  getDbPath,
  closeDatabase,
  reopenDatabase,
  persist,
  seedDemoData,
  seedArrearsSample
};
