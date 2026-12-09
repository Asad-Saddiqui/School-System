const { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeImage } = require('electron');
const { spawn } = require('child_process');
const upd = require('./core/update');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { openDb } = require('./core/db');
const { createApi } = require('./core/api');
const { AppError } = require('./core/util');

const ICON = path.join(__dirname, '..', 'build', 'icon.png');
let db = null;
let api = null;
let currentUser = null;
let splash = null;
let mainWin = null;

// One fixed data folder for dev and packaged builds (and never shared with other apps).
app.setPath('userData', process.env.SCHOOL_USER_DATA || path.join(app.getPath('appData'), 'school-system'));
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); }
});

const dataDir = () => path.join(app.getPath('userData'), 'data');
const dbFile = () => path.join(dataDir(), 'school.db');
const backupDir = () => path.join(app.getPath('userData'), 'backups');
const brandFile = () => path.join(app.getPath('userData'), 'brand.json');
function readBrand() {
  try { return JSON.parse(fs.readFileSync(brandFile(), 'utf8')); } catch (_) { return { name: '', logo: '' }; }
}
/** The splash screen opens before the database does, so name + logo are mirrored in a tiny file. */
function writeBrand() {
  try {
    const s = require('./core/util').getSettings(db);
    const brand = { name: s.school_name || '', logo: s.school_logo || '' };
    fs.writeFileSync(brandFile(), JSON.stringify(brand));
    if (mainWin && !mainWin.isDestroyed()) mainWin.setTitle(brand.name || 'School System');
    return brand;
  } catch (_) { return readBrand(); }
}
const pushSplashStatus = (t) => {
  if (splash && !splash.isDestroyed()) splash.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(t)})`).catch(() => {});
};
const pushBrandToSplash = (b) => {
  if (splash && !splash.isDestroyed()) splash.webContents.executeJavaScript(`window.setBrand && window.setBrand(${JSON.stringify(b.name)}, ${JSON.stringify(b.logo)})`).catch(() => {});
};
const proofDir = () => path.join(app.getPath('userData'), 'proofs');
const PROOF_NAME = /^[a-f0-9]{24}.(png|jpg|jpeg|webp|pdf)$/;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' };

function autoBackup() {
  try {
    if (!fs.existsSync(dbFile())) return;
    fs.mkdirSync(backupDir(), { recursive: true });
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const name = `school-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.db`;
    fs.copyFileSync(dbFile(), path.join(backupDir(), name));
    const all = fs.readdirSync(backupDir()).filter((f) => f.endsWith('.db')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - 15))) fs.unlinkSync(path.join(backupDir(), old));
  } catch (e) { console.error('Auto backup failed:', e.message); }
}

// ---------------------------------------------------------------------------------------------
// Updates: the newest version is published in the GitHub repo (update.json + installer).
// ---------------------------------------------------------------------------------------------
const UPDATE_BASE = process.env.SCHOOL_UPDATE_BASE || upd.defaultBase();
const UPDATE_ANY_HOST = !!process.env.SCHOOL_UPDATE_BASE; // tests only
const isPortable = () => !!process.env.PORTABLE_EXECUTABLE_DIR;
const canSelfUpdate = () => (app.isPackaged && process.platform === 'win32' && !isPortable()) || !!process.env.SCHOOL_UPDATE_FORCE;
let lastUpdate = null;
let lastUpdateCheck = 0;
let notifiedVersion = '';
const attemptFile = () => path.join(app.getPath('userData'), 'updates', 'attempt.json');

async function updateCheck() {
  const manifest = await upd.fetchManifest(UPDATE_BASE, { allowAnyHost: UPDATE_ANY_HOST });
  lastUpdate = { ...upd.describe(app.getVersion(), manifest, UPDATE_BASE, UPDATE_ANY_HOST), portable: isPortable(), canInstall: canSelfUpdate(), page: upd.releasePage() };
  lastUpdateCheck = Date.now();
  return lastUpdate;
}

async function updateInstall(onProgress) {
  const info = lastUpdate && lastUpdate.available ? lastUpdate : await updateCheck();
  if (!info.available) throw new Error('You already have the newest version.');
  if (!info.canInstall) throw new Error(info.portable ? 'The portable version cannot update itself. Download the new file instead.' : 'Automatic installation works only in the installed Windows app.');
  const dir = path.join(app.getPath('userData'), 'updates');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `School-System-Setup-${info.latest}.exe`);
  await upd.downloadVerified(info.url, dest, { sha256: info.sha256, size: info.size, onProgress, allowAnyHost: UPDATE_ANY_HOST });
  fs.writeFileSync(attemptFile(), JSON.stringify({ version: info.latest, at: Date.now() }));
  if (db) db.save();
  if (process.env.SCHOOL_UPDATE_DRYRUN) { // tests: record what would be started instead of running it
    fs.writeFileSync(process.env.SCHOOL_UPDATE_DRYRUN, JSON.stringify({ file: dest, args: ['/S', '--updated', '--force-run'] }));
    return { started: false, dryRun: true, file: dest };
  }
  // /S = silent, --force-run = start the app again when finished. Data lives in the user-data folder and is untouched.
  spawn(dest, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 600);
  return { started: true, file: dest };
}

/** Looks for a new version now and then, and tells the open window about it (once per version). */
async function pollUpdates() {
  try {
    const info = await updateCheck();
    if (info.available && notifiedVersion !== info.latest && mainWin && !mainWin.isDestroyed()) {
      notifiedVersion = info.latest;
      mainWin.webContents.send('update:available', info);
    }
  } catch (_) { /* offline: try again later */ }
}
function startUpdateWatcher() {
  setTimeout(pollUpdates, 8000);
  setInterval(pollUpdates, 30 * 60 * 1000);
  if (mainWin) mainWin.on('focus', () => { if (Date.now() - lastUpdateCheck > 5 * 60 * 1000) pollUpdates(); });
}
/** Before the window opens: install a waiting update automatically (if the setting is on). */
async function autoUpdateAtStart() {
  try {
    const s = require('./core/util').getSettings(db);
    if (s.auto_update !== '1' || !canSelfUpdate()) return false;
    let tried = null;
    try { tried = JSON.parse(fs.readFileSync(attemptFile(), 'utf8')); } catch (_) { /* first time */ }
    pushSplashStatus('Checking for updates…');
    const info = await updateCheck();
    if (!info.available) return false;
    if (tried && tried.version === info.latest && Date.now() - tried.at < 24 * 3600 * 1000) return false; // already tried today: do not loop
    pushSplashStatus(`Updating to version ${info.latest}…`);
    const r = await updateInstall((p) => { if (p.total) pushSplashStatus(`Downloading update… ${Math.round((p.received / p.total) * 100)}%`); });
    if (r.started) { pushSplashStatus('Installing — the app will reopen…'); return true; }
  } catch (e) { console.error('Auto update skipped:', e.message); }
  return false;
}

function friendly(e) {
  if (e instanceof AppError || (e && e.isSaveError)) return e.message;
  const msg = String(e && e.message || e);
  if (/UNIQUE constraint/i.test(msg)) return 'This record already exists.';
  if (/FOREIGN KEY/i.test(msg)) return 'This record is used elsewhere and cannot be changed this way.';
  console.error(e);
  return 'Something went wrong. Please try again.';
}

function registerIpc() {
  ipcMain.handle('api', (_e, method, args) => {
    try {
      if (method === 'auth.logout') { currentUser = null; return { ok: true, data: { ok: true } }; }
      if (method === 'auth.me') return { ok: true, data: { user: currentUser } };
      const data = api.call(method, args, currentUser);
      if ((method === 'auth.login' || method === 'auth.setup') && data.user) currentUser = data.user;
      if (method === 'settings.save' || method === 'auth.setup') writeBrand();
      return { ok: true, data };
    } catch (e) {
      return { ok: false, error: friendly(e) };
    }
  });

  ipcMain.handle('print', async (_e, { html, mode, title }) => {
    const tmp = path.join(app.getPath('temp'), `school-print-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    try {
      await win.loadFile(tmp);
      if (mode === 'pdf') {
        const buf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
        const r = await dialog.showSaveDialog(mainWin, {
          defaultPath: `${(title || 'document').replace(/[^\w\- ]+/g, '')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }]
        });
        if (r.canceled || !r.filePath) return { ok: true, data: { saved: false } };
        fs.writeFileSync(r.filePath, buf);
        return { ok: true, data: { saved: true, path: r.filePath } };
      }
      const printed = await new Promise((resolve) => {
        win.webContents.print({ silent: false, printBackground: true }, (success, reason) => resolve({ success, reason }));
      });
      return { ok: true, data: { printed: printed.success, reason: printed.reason } };
    } catch (e) {
      return { ok: false, error: friendly(e) };
    } finally {
      win.destroy();
      fs.unlink(tmp, () => {});
    }
  });

  ipcMain.handle('saveFile', async (_e, { name, content, ext }) => {
    const r = await dialog.showSaveDialog(mainWin, {
      defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    });
    if (r.canceled || !r.filePath) return { ok: true, data: { saved: false } };
    fs.writeFileSync(r.filePath, ext === 'csv' ? `﻿${content}` : content, 'utf8');
    return { ok: true, data: { saved: true, path: r.filePath } };
  });

  ipcMain.handle('backup:create', async () => {
    try {
      db.save();
      const stamp = new Date().toISOString().slice(0, 10);
      const r = await dialog.showSaveDialog(mainWin, {
        defaultPath: `school-backup-${stamp}.db`, filters: [{ name: 'Database', extensions: ['db'] }]
      });
      if (r.canceled || !r.filePath) return { ok: true, data: { saved: false } };
      fs.copyFileSync(dbFile(), r.filePath);
      return { ok: true, data: { saved: true, path: r.filePath } };
    } catch (e) { return { ok: false, error: friendly(e) }; }
  });

  ipcMain.handle('backup:restore', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile'], filters: [{ name: 'Database', extensions: ['db'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, data: { restored: false } };
      // Validate the chosen file by opening it as a database before touching the live one.
      const { DB, loadSql } = require('./core/db');
      let ok = false;
      try {
        const test = new DB(await loadSql(), null, fs.readFileSync(r.filePaths[0]));
        ok = test.value(`SELECT COUNT(*) FROM sqlite_master WHERE name IN ('users','charges','payments','students')`) === 4;
        test.raw.close();
      } catch (_) { ok = false; }
      if (!ok) return { ok: false, error: 'This file is not a School System backup.' };
      db.save();
      fs.mkdirSync(backupDir(), { recursive: true });
      fs.copyFileSync(dbFile(), path.join(backupDir(), `before-restore-${Date.now()}.db`));
      db.raw.close();
      db = null;
      fs.copyFileSync(r.filePaths[0], dbFile());
      app.relaunch();
      app.exit(0);
      return { ok: true, data: { restored: true } };
    } catch (e) { return { ok: false, error: friendly(e) }; }
  });

  // Erase everything: the current database is moved to backups/ and a brand-new empty one is created.
  ipcMain.handle('app:reset', async () => {
    try {
      if (!currentUser || currentUser.role !== 'Admin') return { ok: false, error: 'Only an Admin can erase data.' };
      db.save();
      db.raw.close();
      fs.mkdirSync(backupDir(), { recursive: true });
      fs.renameSync(dbFile(), path.join(backupDir(), `before-erase-${Date.now()}.db`));
      db = await openDb(dbFile());
      api = createApi(db);
      currentUser = null;
      writeBrand();
      return { ok: true, data: { erased: true } };
    } catch (e) { return { ok: false, error: friendly(e) }; }
  });

  // ---- bank proof files (photo / PDF of the stamped challan) ----
  ipcMain.handle('proof:pick', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile'], filters: [{ name: 'Photo or PDF of the challan', extensions: Object.keys(MIME) }] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, data: { picked: false } };
      const src = r.filePaths[0];
      const ext = path.extname(src).slice(1).toLowerCase();
      if (!MIME[ext]) return { ok: false, error: 'Choose a PNG, JPG, WEBP or PDF file.' };
      if (fs.statSync(src).size > 15 * 1024 * 1024) return { ok: false, error: 'File is larger than 15 MB.' };
      fs.mkdirSync(proofDir(), { recursive: true });
      const stored = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
      fs.copyFileSync(src, path.join(proofDir(), stored));
      return { ok: true, data: { picked: true, stored_name: stored, original_name: path.basename(src), mime: MIME[ext] } };
    } catch (e) { return { ok: false, error: friendly(e) }; }
  });
  ipcMain.handle('proof:read', (_e, { stored_name }) => {
    try {
      if (!PROOF_NAME.test(String(stored_name))) return { ok: false, error: 'Bad file name' };
      const ext = stored_name.split('.').pop();
      const file = path.join(proofDir(), stored_name);
      if (!fs.existsSync(file)) return { ok: false, error: 'The file is missing from the proofs folder.' };
      if (ext === 'pdf') return { ok: true, data: { pdf: true } };
      return { ok: true, data: { dataUrl: `data:${MIME[ext]};base64,${fs.readFileSync(file).toString('base64')}` } };
    } catch (e) { return { ok: false, error: friendly(e) }; }
  });
  ipcMain.handle('proof:open', async (_e, { stored_name }) => {
    if (!PROOF_NAME.test(String(stored_name))) return { ok: false, error: 'Bad file name' };
    const err = await shell.openPath(path.join(proofDir(), stored_name));
    return err ? { ok: false, error: err } : { ok: true, data: {} };
  });
  ipcMain.handle('proof:discard', (_e, { stored_name }) => {
    if (PROOF_NAME.test(String(stored_name))) fs.unlink(path.join(proofDir(), stored_name), () => {});
    return { ok: true, data: {} };
  });

  ipcMain.handle('update:check', async () => {
    try { return { ok: true, data: await updateCheck() }; } catch (e) { return { ok: false, error: `Could not check for updates: ${e.message}` }; }
  });
  ipcMain.handle('update:last', () => ({ ok: true, data: lastUpdate }));
  ipcMain.handle('update:install', async (e) => {
    if (!currentUser || currentUser.role !== 'Admin') return { ok: false, error: 'Only an Admin can update the app.' };
    try { return { ok: true, data: await updateInstall((p) => e.sender.send('update:progress', p)) }; } catch (err) { return { ok: false, error: friendly(err) }; }
  });
  ipcMain.handle('update:page', () => { shell.openExternal(upd.releasePage()); return { ok: true, data: {} }; });

  ipcMain.handle('brand:get', () => ({ ok: true, data: readBrand() }));
  ipcMain.handle('logo:pick', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile'], filters: [{ name: 'Logo image', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, data: { picked: false } };
      let img = nativeImage.createFromPath(r.filePaths[0]);
      if (img.isEmpty()) return { ok: false, error: 'This file could not be read as an image.' };
      const { width, height } = img.getSize();
      const max = 320;
      if (Math.max(width, height) > max) {
        const k = max / Math.max(width, height);
        img = img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' });
      }
      const dataUrl = `data:image/png;base64,${img.toPNG().toString('base64')}`;
      if (dataUrl.length > 600000) return { ok: false, error: 'The logo is too detailed. Use a simpler or smaller image.' };
      return { ok: true, data: { picked: true, dataUrl } };
    } catch (e) { return { ok: false, error: friendly(e) }; }
  });

  ipcMain.handle('app:info', () => ({
    ok: true, data: { version: app.getVersion(), dbPath: dbFile(), backupDir: backupDir(), proofDir: proofDir(), portable: isPortable() }
  }));
}

function createSplash() {
  splash = new BrowserWindow({
    width: 560, height: 360, frame: false, resizable: false, center: true, show: false,
    backgroundColor: '#0B1F2A', icon: ICON, alwaysOnTop: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  splash.once('ready-to-show', () => splash.show());
  splash.webContents.once('did-finish-load', () => pushBrandToSplash(readBrand()));
  splash.loadFile(path.join(__dirname, 'splash.html'));
}

function createMain() {
  mainWin = new BrowserWindow({
    width: 1360, height: 840, minWidth: 1100, minHeight: 680, show: false, icon: ICON,
    backgroundColor: '#0B1F2A', title: 'School System',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  // Ctrl+R / F5 reloads the screen (menu is hidden, so handle the keys here)
  mainWin.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r'))) {
      e.preventDefault(); mainWin.webContents.reloadIgnoringCache();
    }
  });
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return new Promise((resolve) => mainWin.once('ready-to-show', resolve));
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  createSplash();
  const started = Date.now();
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    autoBackup();
    db = await openDb(dbFile());
    api = createApi(db);
    registerIpc();
    if (await autoUpdateAtStart()) return;
    await createMain();
    startUpdateWatcher();
    pushBrandToSplash(writeBrand());
  } catch (e) {
    dialog.showErrorBox('School System could not start', String(e && e.message || e));
    app.quit();
    return;
  }
  const wait = Math.max(0, 2200 - (Date.now() - started));
  setTimeout(() => {
    mainWin.show();
    if (splash && !splash.isDestroyed()) splash.close();
    splash = null;
  }, wait);
});

app.on('before-quit', () => { try { if (db) db.save(); } catch (_) { /* ignore */ } });
app.on('window-all-closed', () => app.quit());
