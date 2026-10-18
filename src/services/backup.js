const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const initSqlJs = require('sql.js');
const { replaceFileSync } = require('../database/file-utils');
const { getDbPath, getDb, closeDatabase, reopenDatabase, persist } = require('../database/db');
const { requireRole, audit, getCurrentUser, setCurrentUser } = require('./helpers');

let deviceContext;
let deviceConfig;
let configWarning = null;
let backupInProgress = null;
let restoreInProgress = false;
let validationSql;

function uniqueName(reason = 'backup') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `school-${reason}-${stamp}-${crypto.randomBytes(3).toString('hex')}.db`;
}

function sameFile(first, second) {
  const canonical = (name) => {
    const resolved = fs.existsSync(name) ? fs.realpathSync(name) : path.resolve(name);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return canonical(first) === canonical(second);
}

function atomicWrite(filePath, bytes) {
  const temporary = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let descriptor;
  try {
    descriptor = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(descriptor, bytes);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    replaceFileSync(temporary, filePath);
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function initializeDevice({ userDataPath, downloadsPath }) {
  deviceContext = {
    configPath: path.join(userDataPath, 'backup-device.json'),
    internalFolder: path.join(userDataPath, 'backups')
  };
  configWarning = null;
  let saved = {};
  if (fs.existsSync(deviceContext.configPath)) {
    try {
      saved = JSON.parse(fs.readFileSync(deviceContext.configPath, 'utf8'));
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid settings');
    } catch (_) {
      saved = {};
      configWarning = 'Backup preferences could not be read. Default folders are being used.';
    }
  }
  const validFolder = (value) => typeof value === 'string' && path.isAbsolute(value);
  deviceConfig = {
    version: 1,
    localFolder: validFolder(saved.localFolder) ? saved.localFolder : path.join(downloadsPath, 'School System Backups'),
    driveFolder: validFolder(saved.driveFolder) ? saved.driveFolder : null,
    lastBackup: saved.lastBackup || null,
    lastError: typeof saved.lastError === 'string' ? saved.lastError : null,
    history: Array.isArray(saved.history) ? saved.history.slice(0, 12) : []
  };
}

function ensureDevice() {
  if (!deviceContext) {
    initializeDevice({
      userDataPath: path.dirname(getDbPath()),
      downloadsPath: path.join(os.homedir(), 'Downloads')
    });
  }
}

function googleDriveService() {
  const modulePath = path.join(__dirname, 'google-drive.js');
  return fs.existsSync(modulePath) ? require(modulePath) : null;
}

function currentStatus() {
  ensureDevice();
  return JSON.parse(JSON.stringify({
    startupEnabled: true,
    localFolder: deviceConfig.localFolder,
    driveFolder: deviceConfig.driveFolder,
    internalFolder: deviceContext.internalFolder,
    databasePath: getDbPath(),
    busy: Boolean(backupInProgress || restoreInProgress),
    lastBackup: deviceConfig.lastBackup,
    lastError: deviceConfig.lastError,
    history: deviceConfig.history,
    configWarning,
    driveMode: 'desktop-sync',
    googleDrive: googleDriveService()?.getStatus() || { configured: false, connected: false }
  }));
}

function saveConfig() {
  fs.mkdirSync(path.dirname(deviceContext.configPath), { recursive: true });
  atomicWrite(deviceContext.configPath, JSON.stringify(deviceConfig, null, 2));
}

function recordBackup(result) {
  deviceConfig.lastBackup = result;
  deviceConfig.lastError = [result.localError, result.driveError, result.cloudError].filter(Boolean).join(' ') || null;
  deviceConfig.history = [result, ...deviceConfig.history].slice(0, 12);
  try {
    saveConfig();
  } catch (_) {
    configWarning = 'The backup was attempted, but its status could not be saved on this device.';
  }
}

async function mirrorBackup(result, bytes, name) {
  if (deviceConfig.driveFolder) {
    try {
      fs.mkdirSync(deviceConfig.driveFolder, { recursive: true });
      const destination = path.join(deviceConfig.driveFolder, name);
      if (!sameFile(destination, result.path)) atomicWrite(destination, bytes);
      result.drivePath = destination;
    } catch (error) {
      result.driveError = `The secondary folder backup failed: ${error.message}`;
    }
  }
  const cloud = googleDriveService();
  if (cloud && result.path) {
    try {
      result.cloudUpload = await cloud.uploadBackup(result.path);
      if (result.cloudUpload && result.cloudUpload.success === false && !result.cloudUpload.skipped) {
        result.cloudError = result.cloudUpload.error || 'Google Drive upload failed. The local backup is safe.';
      }
    } catch (error) {
      result.cloudError = `Google Drive upload failed: ${error.message}`;
    }
  }
}

async function performBackup(reason) {
  ensureDevice();
  const result = {
    at: new Date().toISOString(), reason, path: null, drivePath: null,
    localError: null, driveError: null, cloudError: null, cloudUpload: null, size: 0
  };
  try {
    persist();
    const bytes = fs.readFileSync(getDbPath());
    result.size = bytes.length;
    const name = uniqueName(reason);
    try {
      fs.mkdirSync(deviceConfig.localFolder, { recursive: true });
      result.path = path.join(deviceConfig.localFolder, name);
      atomicWrite(result.path, bytes);
    } catch (error) {
      result.path = null;
      result.localError = `The selected local folder was unavailable: ${error.message}`;
      fs.mkdirSync(deviceContext.internalFolder, { recursive: true });
      const fallback = path.join(deviceContext.internalFolder, name);
      atomicWrite(fallback, bytes);
      result.path = fallback;
    }
    await mirrorBackup(result, bytes, name);
  } catch (error) {
    result.localError = `Database backup failed: ${error.message}`;
  }
  recordBackup(result);
  return { success: Boolean(result.path), ...result, status: currentStatus() };
}

async function startupBackup(options) {
  initializeDevice(options);
  return queueBackup('startup');
}

function queueBackup(reason) {
  if (restoreInProgress) throw new Error('Please wait for the database import to finish.');
  if (!backupInProgress) {
    backupInProgress = performBackup(reason).finally(() => { backupInProgress = null; });
  }
  return backupInProgress;
}

function runBackup() {
  requireRole('Administrator');
  return queueBackup('manual');
}

function getBackupStatus() {
  requireRole('Administrator');
  return currentStatus();
}

async function configureBackupFolders(dialog, parent, kind) {
  requireRole('Administrator');
  if (!['local', 'googleDrive'].includes(kind)) throw new Error('Unknown backup folder type.');
  ensureDevice();
  const selection = await dialog.showOpenDialog(parent, {
    title: kind === 'local' ? 'Choose automatic backup folder' : 'Choose a Google Drive synced folder',
    defaultPath: kind === 'local' ? deviceConfig.localFolder : (deviceConfig.driveFolder || undefined),
    properties: ['openDirectory', 'createDirectory']
  });
  if (selection.canceled || !selection.filePaths?.length) return { success: false, cancelled: true };
  const folder = path.resolve(selection.filePaths[0]);
  fs.mkdirSync(folder, { recursive: true });
  const probe = path.join(folder, `.school-backup-write-test-${crypto.randomBytes(6).toString('hex')}`);
  try {
    fs.writeFileSync(probe, '', { flag: 'wx', mode: 0o600 });
  } finally {
    if (fs.existsSync(probe)) fs.unlinkSync(probe);
  }
  const key = kind === 'local' ? 'localFolder' : 'driveFolder';
  const previous = deviceConfig[key];
  deviceConfig[key] = folder;
  try { saveConfig(); } catch (error) { deviceConfig[key] = previous; throw error; }
  return { success: true, folder, status: currentStatus() };
}

function disconnectDrive() {
  requireRole('Administrator');
  ensureDevice();
  const previous = deviceConfig.driveFolder;
  deviceConfig.driveFolder = null;
  try { saveConfig(); } catch (error) { deviceConfig.driveFolder = previous; throw error; }
  return { success: true, status: currentStatus() };
}

/** Same master key used for forgot-password fallback */
const MASTER_KEY = String(process.env.RECOVERY_MASTER_KEY || 'ats2723').trim();
const CONFIRM_PHRASE = 'DELETE DATA';

function normalizeMasterKey(value) {
  return String(value || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

function normalizeConfirmPhrase(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

async function createBackup(dialog, BrowserWindow) {
  requireRole('Administrator');
  if (restoreInProgress) throw new Error('Please wait for the database import to finish.');
  ensureDevice();
  const dbPath = getDbPath();
  const defaultName = path.join(deviceConfig.localFolder, uniqueName('export'));

  const result = await dialog.showSaveDialog(BrowserWindow, {
    title: 'Backup Database',
    defaultPath: defaultName,
    filters: [{ name: 'SQLite Database', extensions: ['db'] }]
  });

  if (result.canceled || !result.filePath) {
    return { success: false, cancelled: true };
  }

  if (sameFile(result.filePath, dbPath)) throw new Error('Choose a different file. A backup cannot overwrite the active database.');
  persist();
  const bytes = fs.readFileSync(dbPath);
  atomicWrite(result.filePath, bytes);
  audit('backup', 'administration', null, null, { path: result.filePath });
  const entry = {
    at: new Date().toISOString(), reason: 'export', path: result.filePath, size: bytes.length,
    drivePath: null, localError: null, driveError: null, cloudError: null, cloudUpload: null
  };
  await mirrorBackup(entry, bytes, path.basename(result.filePath));
  recordBackup(entry);
  return { success: true, ...entry, status: currentStatus() };
}

async function getValidationSql() {
  if (!validationSql) {
    let distribution = path.dirname(require.resolve('sql.js'));
    if (distribution.includes(`${path.sep}app.asar${path.sep}`)) {
      distribution = distribution.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);
    }
    validationSql = initSqlJs({ locateFile: (file) => path.join(distribution, file) });
  }
  return validationSql;
}

async function validateBackup(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 100 || bytes.subarray(0, 16).toString('binary') !== 'SQLite format 3\0') {
    throw new Error('This is not a valid SQLite database backup.');
  }
  const SQL = await getValidationSql();
  let candidate;
  const schema = new SQL.Database();
  try {
    candidate = new SQL.Database(bytes);
    const integrity = candidate.exec('PRAGMA integrity_check');
    if (integrity.length !== 1 || integrity[0].values.length !== 1 || integrity[0].values[0][0] !== 'ok') {
      throw new Error('The backup is damaged and cannot be imported.');
    }
    schema.exec(fs.readFileSync(path.join(__dirname, '../database/schema.sql'), 'utf8'));
    const expectedTables = schema.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")[0].values.flat();
    const actualTables = new Set((candidate.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values || []).flat());
    // These tables were added in later versions and will be created by migrations.
    const additiveTables = new Set(['guardians', 'student_guardians', 'expenses']);
    const additiveColumns = new Set(['users.recovery_question', 'users.recovery_answer_hash', 'payments.challan_image']);
    for (const table of expectedTables) {
      if (!actualTables.has(table)) {
        if (additiveTables.has(table)) continue;
        throw new Error(`This is not a complete School System backup (missing ${table}).`);
      }
      const expectedColumns = schema.exec(`PRAGMA table_info("${table}")`)[0].values.map((row) => row[1]);
      const columns = new Set((candidate.exec(`PRAGMA table_info("${table}")`)[0]?.values || []).map((row) => row[1]));
      for (const column of expectedColumns) {
        if (!columns.has(column) && !additiveColumns.has(`${table}.${column}`)) {
          throw new Error(`The backup has an incompatible ${table} table (missing ${column}).`);
        }
      }
    }
    if ((candidate.exec('PRAGMA foreign_key_check')[0]?.values || []).length) {
      throw new Error('The backup contains broken record links and cannot be imported.');
    }
    const users = Number(candidate.exec('SELECT COUNT(*) FROM users')[0].values[0][0]);
    const admins = Number(candidate.exec("SELECT COUNT(*) FROM users WHERE role = 'Administrator' AND status = 'Active'")[0].values[0][0]);
    if (users > 0 && admins === 0) throw new Error('The backup has no active administrator account.');
    return {
      students: Number(candidate.exec('SELECT COUNT(*) FROM students')[0].values[0][0]),
      vouchers: Number(candidate.exec('SELECT COUNT(*) FROM fee_vouchers')[0].values[0][0]),
      payments: Number(candidate.exec('SELECT COUNT(*) FROM payments')[0].values[0][0]),
      users
    };
  } finally {
    if (candidate) candidate.close();
    schema.close();
  }
}

async function restoreBackup(dialog, BrowserWindow) {
  const previousUser = requireRole('Administrator');
  if (restoreInProgress) throw new Error('A database import is already in progress.');
  if (backupInProgress) throw new Error('Please wait for the current backup to finish before importing.');
  restoreInProgress = true;
  try {
    return await restoreSelectedBackup(dialog, BrowserWindow, previousUser);
  } finally {
    restoreInProgress = false;
  }
}

async function restoreSelectedBackup(dialog, BrowserWindow, previousUser) {
  ensureDevice();
  const dbPath = getDbPath();

  const openResult = await dialog.showOpenDialog(BrowserWindow, {
    title: 'Import School System Database',
    filters: [{ name: 'SQLite Database', extensions: ['db'] }],
    properties: ['openFile']
  });

  if (openResult.canceled || !openResult.filePaths.length) {
    return { success: false, cancelled: true };
  }

  const source = openResult.filePaths[0];
  if (sameFile(source, dbPath)) throw new Error('This file is already the active database. Choose a backup file.');
  const candidate = fs.readFileSync(source);
  const summary = await validateBackup(candidate);
  const confirm = await dialog.showMessageBox(BrowserWindow, {
    type: 'warning',
    buttons: ['Cancel', 'Replace Database'],
    defaultId: 0,
    cancelId: 0,
    title: 'Replace all current data?',
    message: 'Importing replaces the entire current database, including students, fees, payments, settings and login accounts.',
    detail: `Selected backup: ${summary.students} students, ${summary.vouchers} vouchers, ${summary.payments} payments.\n\nA safety backup of the current database will be saved first. You will then sign in using an account from the imported database. Existing uploaded receipt image files are not included in a .db file.`,
    noLink: true
  });

  if (confirm.response !== 1) {
    return { success: false, cancelled: true };
  }

  persist();
  fs.mkdirSync(deviceContext.internalFolder, { recursive: true });
  const safety = path.join(deviceContext.internalFolder, uniqueName('before-import'));
  const currentBytes = fs.readFileSync(dbPath);
  atomicWrite(safety, currentBytes);

  try {
    closeDatabase();
    atomicWrite(dbPath, candidate);
    await reopenDatabase(dbPath, { seedDemo: false });
    // Imported account IDs can differ from the previous administrator's ID.
    setCurrentUser(null);
    audit('restore', 'administration', null, null, { path: source });
    persist();
    return {
      success: true, requiresLogin: true, safetyPath: safety, summary,
      message: 'Database imported. Sign in with an account from the imported backup.'
    };
  } catch (e) {
    closeDatabase({ save: false });
    atomicWrite(dbPath, currentBytes);
    await reopenDatabase(dbPath, { seedDemo: false });
    setCurrentUser(previousUser);
    throw new Error(`Import failed. Your previous database was restored. ${e.message}`);
  }
}

/**
 * Remove all operational / test data.
 * Keeps: users (admin accounts), settings (institute profile + setup_completed).
 */
function clearTestData({ confirmPhrase, masterKey }, receiptsDir) {
  requireRole('Administrator');

  if (normalizeConfirmPhrase(confirmPhrase) !== CONFIRM_PHRASE) {
    throw new Error(`Confirmation text galat hai. Exactly type karein: ${CONFIRM_PHRASE}`);
  }
  if (normalizeMasterKey(masterKey) !== MASTER_KEY) {
    throw new Error('Master key galat hai. Sahi key: ats2723');
  }

  const db = getDb();
  const before = {
    students: db.prepare('SELECT COUNT(*) AS c FROM students').get().c,
    vouchers: db.prepare('SELECT COUNT(*) AS c FROM fee_vouchers').get().c,
    payments: db.prepare('SELECT COUNT(*) AS c FROM payments').get().c,
    expenses: db.prepare('SELECT COUNT(*) AS c FROM expenses').get().c,
    guardians: db.prepare('SELECT COUNT(*) AS c FROM guardians').get().c,
    sessions: db.prepare('SELECT COUNT(*) AS c FROM academic_sessions').get().c
  };
  const accountsRemoved = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role != 'Administrator'").get().c;

  const tx = db.transaction(() => {
    // Child → parent order
    db.exec(`
      DELETE FROM payments;
      DELETE FROM expenses;
      DELETE FROM student_ledger;
      DELETE FROM fee_voucher_items;
      DELETE FROM fee_vouchers;
      DELETE FROM fee_assignment_items;
      DELETE FROM fee_assignments;
      DELETE FROM fee_components;
      DELETE FROM fee_structures;
      DELETE FROM student_discounts;
      DELETE FROM student_enrollments;
      DELETE FROM student_guardians;
      DELETE FROM students;
      DELETE FROM guardians;
      DELETE FROM classes;
      DELETE FROM academic_sessions;
      DELETE FROM audit_logs;
      DELETE FROM sequences;
      DELETE FROM users WHERE role != 'Administrator';
    `);

    // Keep startup from recreating demo data after the database has been intentionally cleared.
    db.prepare(`
      INSERT INTO settings (key, value) VALUES ('demo_data_seeded', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
    db.prepare(`
      INSERT INTO settings (key, value) VALUES ('arrears_sample_seeded', '1')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run();
  });

  tx();
  persist();

  // Clear uploaded challan receipt images
  let receiptsCleared = 0;
  if (receiptsDir && fs.existsSync(receiptsDir)) {
    for (const name of fs.readdirSync(receiptsDir)) {
      try {
        fs.unlinkSync(path.join(receiptsDir, name));
        receiptsCleared += 1;
      } catch (_) { /* ignore locked files */ }
    }
  }

  const user = getCurrentUser();
  audit('clear_test_data', 'administration', user?.id || null, before, {
    receiptsCleared,
    accountsRemoved,
    kept: 'administrator accounts + settings (initial setup)'
  });

  return {
    success: true,
    removed: before,
    accountsRemoved,
    receiptsCleared,
    message: 'All operational data removed. Administrator accounts and institute settings were kept.'
  };
}

module.exports = {
  startupBackup,
  runBackup,
  getBackupStatus,
  configureBackupFolders,
  disconnectDrive,
  createBackup,
  restoreBackup,
  clearTestData,
  CONFIRM_PHRASE,
  MASTER_KEY
};
