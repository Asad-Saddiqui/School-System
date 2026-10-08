const fs = require('fs');
const path = require('path');
const { getDbPath, getDb, closeDatabase, reopenDatabase, persist } = require('../database/db');
const { requireRole, audit, getCurrentUser } = require('./helpers');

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
  const dbPath = getDbPath();
  const defaultName = `school-backup-${new Date().toISOString().slice(0, 10)}.db`;

  const result = await dialog.showSaveDialog(BrowserWindow, {
    title: 'Backup Database',
    defaultPath: defaultName,
    filters: [{ name: 'SQLite Database', extensions: ['db'] }]
  });

  if (result.canceled || !result.filePath) {
    return { success: false, cancelled: true };
  }

  persist();
  fs.copyFileSync(dbPath, result.filePath);
  audit('backup', 'administration', null, null, { path: result.filePath });
  return { success: true, path: result.filePath };
}

async function restoreBackup(dialog, BrowserWindow) {
  requireRole('Administrator');
  const dbPath = getDbPath();

  const openResult = await dialog.showOpenDialog(BrowserWindow, {
    title: 'Restore Database',
    filters: [{ name: 'SQLite Database', extensions: ['db'] }],
    properties: ['openFile']
  });

  if (openResult.canceled || !openResult.filePaths.length) {
    return { success: false, cancelled: true };
  }

  const confirm = await dialog.showMessageBox(BrowserWindow, {
    type: 'warning',
    buttons: ['Cancel', 'Restore'],
    defaultId: 0,
    cancelId: 0,
    title: 'Confirm Restore',
    message: 'Restoring will replace the current database. This cannot be undone. Continue?'
  });

  if (confirm.response !== 1) {
    return { success: false, cancelled: true };
  }

  const source = openResult.filePaths[0];
  persist();
  closeDatabase();

  const safety = dbPath + '.pre-restore.bak';
  if (fs.existsSync(dbPath)) {
    fs.copyFileSync(dbPath, safety);
  }

  try {
    fs.copyFileSync(source, dbPath);
    await reopenDatabase(dbPath);
    audit('restore', 'administration', null, null, { path: source });
    return { success: true };
  } catch (e) {
    if (fs.existsSync(safety)) fs.copyFileSync(safety, dbPath);
    await reopenDatabase(dbPath);
    throw e;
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
  createBackup,
  restoreBackup,
  clearTestData,
  CONFIRM_PHRASE,
  MASTER_KEY
};
