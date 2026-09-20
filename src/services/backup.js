const fs = require('fs');
const { getDbPath, closeDatabase, reopenDatabase, persist } = require('../database/db');
const { requireRole, audit } = require('./helpers');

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

module.exports = { createBackup, restoreBackup };
