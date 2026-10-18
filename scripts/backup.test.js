const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const database = require('../src/database/db');
const backup = require('../src/services/backup');
const helpers = require('../src/services/helpers');
const googleDrive = require('../src/services/google-drive');

const workspace = path.resolve(__dirname, '..');
const temporaryRoot = path.join(workspace, '.tmp', `backup-test-${process.pid}-${Date.now()}`);
const livePath = path.join(temporaryRoot, 'active.db');
const devicePath = path.join(temporaryRoot, 'device');
const downloadsPath = path.join(temporaryRoot, 'Downloads');
const originalUpload = googleDrive.uploadBackup;
let SQL;
let assertions = 0;

function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
}

function user(role = 'Administrator', id = 1) {
  helpers.setCurrentUser({ id, username: id === 7 ? 'imported-admin' : 'current-admin', role });
}

function fixture(filePath, { empty = false, brokenForeignKey = false, failMigration = false } = {}) {
  const db = new SQL.Database();
  try {
    db.exec(fs.readFileSync(path.join(workspace, 'src/database/schema.sql'), 'utf8'));
    db.run("INSERT INTO users (id,username,password_hash,full_name,role,status) VALUES (7,'imported-admin','hash','Imported Administrator','Administrator','Active')");
    db.run("INSERT INTO settings (key,value) VALUES ('school_name','Imported School'),('setup_completed','1')");
    if (!empty) {
      db.run("INSERT INTO academic_sessions (id,session_name,start_date,end_date) VALUES (22,'Imported Session','2026-01-01','2026-12-31')");
      db.run("INSERT INTO classes (id,class_name,class_code,session_id) VALUES (33,'Imported Class','IC',22)");
      db.run("INSERT INTO students (id,student_code,student_name,father_name,admission_date) VALUES (11,'IMPORT-11','Imported Student','Parent','2026-01-01')");
      db.run("INSERT INTO student_enrollments (id,student_id,session_id,class_id) VALUES (44,11,22,33)");
      db.run("INSERT INTO fee_vouchers (id,voucher_number,student_id,enrollment_id,session_id,class_id,fee_month,fee_year,due_date,current_fee,total_payable,paid_amount,remaining_balance,status) VALUES (55,'IMPORT-V-55',11,44,22,33,9,2026,'2026-09-10',5000,5000,2000,3000,'Partially Paid')");
      db.run("INSERT INTO payments (voucher_id,student_id,amount,payment_method,payment_date,collected_by) VALUES (55,11,2000,'Cash','2026-09-03',7)");
      db.run("INSERT INTO expenses (category,description,amount,expense_date,payment_method,created_by) VALUES ('Office','Imported expense',500,'2026-09-03','Cash',7)");
    }
    if (brokenForeignKey) db.run("INSERT INTO classes (class_name,class_code,session_id) VALUES ('Broken','BR',99999)");
    if (failMigration) db.exec("CREATE TRIGGER block_migration BEFORE INSERT ON settings BEGIN SELECT RAISE(ABORT,'blocked migration'); END;");
    fs.writeFileSync(filePath, Buffer.from(db.export()));
  } finally { db.close(); }
}

function select(filePath, confirm = true) {
  return {
    showOpenDialog: async () => ({ canceled: false, filePaths: [filePath] }),
    showMessageBox: async () => ({ response: confirm ? 1 : 0 })
  };
}

function readCount(filePath, table) {
  const copy = new SQL.Database(fs.readFileSync(filePath));
  try { return Number(copy.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0]); }
  finally { copy.close(); }
}

async function main() {
  fs.mkdirSync(devicePath, { recursive: true });
  SQL = await initSqlJs({ locateFile: (file) => path.join(path.dirname(require.resolve('sql.js')), file) });
  await database.initDatabase(livePath, { seedDemo: false });
  database.getDb().prepare("INSERT INTO users (id,username,password_hash,full_name,role) VALUES (1,'current-admin','hash','Current Administrator','Administrator')").run();
  database.getDb().prepare("INSERT INTO students (student_code,student_name,father_name,admission_date) VALUES ('CURRENT','Current Student','Parent','2026-01-01')").run();
  database.persist();
  user();

  const first = await backup.startupBackup({ userDataPath: devicePath, downloadsPath });
  check(first.success && fs.existsSync(first.path), `startup writes a full local backup: ${first.localError || first.cloudError || 'no error'}`);
  check(first.path.startsWith(path.join(downloadsPath, 'School System Backups')), 'default backup location is Downloads');
  check(readCount(first.path, 'students') === 1, 'snapshot contains live student records');
  const second = await backup.startupBackup({ userDataPath: devicePath, downloadsPath });
  check(second.success && second.path !== first.path, 'two launches create unique snapshots without overwriting');
  check(backup.getBackupStatus().history.length === 2, 'device backup history survives reinitialization');

  const secondary = path.join(temporaryRoot, 'secondary');
  await backup.configureBackupFolders({ showOpenDialog: async () => ({ canceled: false, filePaths: [secondary] }) }, null, 'googleDrive');
  const mirrored = await backup.runBackup();
  check(mirrored.success && fs.existsSync(mirrored.drivePath), 'optional synced-folder mirror is written');
  check(fs.readFileSync(mirrored.path).equals(fs.readFileSync(mirrored.drivePath)), 'secondary snapshot is identical to local database backup');
  backup.disconnectDrive();
  check(backup.getBackupStatus().driveFolder === null, 'secondary folder can be disconnected');

  const customLocal = path.join(temporaryRoot, 'custom-local');
  await backup.configureBackupFolders({ showOpenDialog: async () => ({ canceled: false, filePaths: [customLocal] }) }, null, 'local');
  const configured = await backup.startupBackup({ userDataPath: devicePath, downloadsPath });
  check(configured.success && configured.path.startsWith(customLocal), `local folder preference survives another startup: ${configured.localError || configured.path}`);

  let finishUpload;
  googleDrive.uploadBackup = () => new Promise((resolve) => { finishUpload = resolve; });
  const beforePending = fs.readdirSync(customLocal).length;
  const pending = backup.runBackup();
  check(backup.getBackupStatus().busy && fs.readdirSync(customLocal).length === beforePending + 1, 'local snapshot completes while cloud upload is still pending');
  await assert.rejects(backup.restoreBackup(select(livePath)), /wait for the current backup/);
  assertions += 1;
  finishUpload({ success: true, id: 'mock-cloud-file' });
  await pending;
  check(!backup.getBackupStatus().busy && backup.getBackupStatus().lastBackup.cloudUpload.id === 'mock-cloud-file', 'upload completion clears busy state and records confirmed cloud result');

  googleDrive.uploadBackup = async () => ({ success: false, error: 'Simulated offline Drive' });
  const offline = await backup.runBackup();
  check(offline.success && fs.existsSync(offline.path) && offline.cloudError, 'cloud failure preserves successful local backup and reports failure');
  const exported = path.join(temporaryRoot, 'manual-export.db');
  const manual = await backup.createBackup({ showSaveDialog: async () => ({ canceled: false, filePath: exported }) }, null);
  check(manual.success && fs.existsSync(exported) && manual.cloudError, 'manual Save As also attempts cloud upload without losing local export');
  googleDrive.uploadBackup = originalUpload;
  await assert.rejects(backup.createBackup({ showSaveDialog: async () => ({ canceled: false, filePath: livePath }) }, null), /active database/);
  assertions += 1;

  const corrupt = path.join(temporaryRoot, 'corrupt.db');
  fs.writeFileSync(corrupt, 'not sqlite');
  await assert.rejects(backup.restoreBackup(select(corrupt)), /not a valid SQLite/);
  check(database.getDb().prepare('SELECT student_code FROM students').get().student_code === 'CURRENT', 'invalid import leaves live data untouched');

  const wrongSchema = path.join(temporaryRoot, 'unrelated.db');
  const unrelated = new SQL.Database();
  unrelated.exec('CREATE TABLE unrelated (id INTEGER)');
  fs.writeFileSync(wrongSchema, Buffer.from(unrelated.export()));
  unrelated.close();
  await assert.rejects(backup.restoreBackup(select(wrongSchema)), /not a complete School System backup/);
  assertions += 1;

  const broken = path.join(temporaryRoot, 'broken-links.db');
  fixture(broken, { brokenForeignKey: true });
  await assert.rejects(backup.restoreBackup(select(broken)), /broken record links/);
  assertions += 1;

  const candidate = path.join(temporaryRoot, 'import.db');
  fixture(candidate);
  const canceled = await backup.restoreBackup(select(candidate, false));
  check(canceled.cancelled && database.getDb().prepare('SELECT student_code FROM students').get().student_code === 'CURRENT', 'canceled confirmation never changes the database');

  const failMigration = path.join(temporaryRoot, 'migration-fails.db');
  fixture(failMigration, { failMigration: true });
  await assert.rejects(backup.restoreBackup(select(failMigration)), /previous database was restored/);
  check(database.getDb().prepare('SELECT student_code FROM students').get().student_code === 'CURRENT', 'migration failure rolls back to previous student data');
  check(helpers.getCurrentUser().id === 1, 'rollback keeps the previous login session');

  const imported = await backup.restoreBackup(select(candidate));
  check(imported.success && imported.requiresLogin && !helpers.getCurrentUser(), 'valid import replaces database and logs out previous account');
  check(fs.existsSync(imported.safetyPath) && readCount(imported.safetyPath, 'students') === 1, 'pre-import safety database is retained');
  check(database.getDb().prepare('SELECT student_code FROM students').get().student_code === 'IMPORT-11', 'imported students replace all current students');
  check(database.getDb().prepare('SELECT remaining_balance FROM fee_vouchers').get().remaining_balance === 3000, 'pending balances are preserved exactly');
  check(database.getDb().prepare('SELECT amount FROM payments').get().amount === 2000 && database.getDb().prepare('SELECT amount FROM expenses').get().amount === 500, 'payments and expenses are imported');
  check(database.getDb().prepare('SELECT id FROM users').get().id === 7, 'login accounts are replaced with imported accounts');
  await new Promise((resolve) => setTimeout(resolve, 150));
  check(readCount(livePath, 'students') === 1, 'old pending persistence timers cannot overwrite restored database');

  const empty = path.join(temporaryRoot, 'empty-import.db');
  fixture(empty, { empty: true });
  user('Administrator', 7);
  await backup.restoreBackup(select(empty));
  await database.reopenDatabase(livePath);
  check(database.getDb().prepare('SELECT COUNT(*) AS c FROM students').get().c === 0, 'imported empty database stays empty after a normal restart');
  user('Administrator', 7);
  check(backup.getBackupStatus().localFolder === customLocal, 'import cannot replace this device backup preferences');

  const blocked = path.join(temporaryRoot, 'blocked-folder');
  fs.writeFileSync(blocked, 'a file, not a directory');
  const configPath = path.join(devicePath, 'backup-device.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  config.localFolder = blocked;
  fs.writeFileSync(configPath, JSON.stringify(config));
  const fallback = await backup.startupBackup({ userDataPath: devicePath, downloadsPath });
  check(fallback.success && fallback.localError && fallback.path.startsWith(path.join(devicePath, 'backups')), 'unavailable Downloads/custom folder falls back to an internal safety backup');

  user('Staff', 7);
  assert.throws(() => backup.getBackupStatus(), /Insufficient permissions/);
  assert.throws(() => backup.runBackup(), /Insufficient permissions/);
  assertions += 2;
  console.log(`Backup integration checks passed (${assertions} assertions). No live app database was used.`);
}

test('full database backups, safe replacement, rollback and device preferences', async () => {
  try {
    await main();
  } finally {
    googleDrive.uploadBackup = originalUpload;
    helpers.setCurrentUser(null);
    database.closeDatabase();
    // Only this process's verified workspace fixture folder is removed.
    const resolved = path.resolve(temporaryRoot);
    const allowedRoot = path.join(workspace, '.tmp') + path.sep;
    if (resolved.startsWith(allowedRoot)) fs.rmSync(resolved, { recursive: true, force: true });
  }
});
