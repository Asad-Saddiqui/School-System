const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { initDatabase, getDbPath } = require('../database/db');
const { registerHandlers } = require('../ipc/handlers');

let mainWindow = null;

const APP_ICON = path.join(__dirname, '../../assets/app-icon.png');
const APP_TITLE = 'School System';

function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    frame: false,
    transparent: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    backgroundColor: '#f3f5f8',
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    title: APP_TITLE
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.webContents.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: {
      width: 1200,
      height: 850,
      autoHideMenuBar: true,
      icon: APP_ICON,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    }
  }));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.maximize();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized', false);
  });

  // Enable Ctrl+R / Ctrl+Shift+R / F5 (frameless windows have no default menu accelerators)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    if (input.control && input.shift && key === 'r') {
      mainWindow.webContents.reloadIgnoringCache();
      event.preventDefault();
      return;
    }
    if ((input.control && key === 'r') || key === 'f5') {
      mainWindow.webContents.reload();
      event.preventDefault();
    }
  });
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.skylink.management');
  }

  const userDataPath = app.getPath('userData');
  try {
    const dbDir = path.join(userDataPath, 'data');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    await initDatabase(path.join(dbDir, 'school.db'));
    registerHandlers(ipcMain, {
      getMainWindow: () => mainWindow,
      dialog,
      getDbPath,
      userDataPath
    });
  } catch (err) {
    console.error('Startup failed', err);
    dialog.showErrorBox(
      'School System — Startup Error',
      String(err && err.message ? err.message : err)
    );
    app.quit();
    return;
  }

  ipcMain.handle('window:minimize', () => {
    if (mainWindow) mainWindow.minimize();
  });
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle('window:close', () => {
    if (mainWindow) mainWindow.close();
  });
  ipcMain.handle('window:isMaximized', () => {
    return mainWindow ? mainWindow.isMaximized() : false;
  });

  // Fee challan preview / print / PDF
  ipcMain.handle('challan:open', async (_e, html) => {
    try {
      const tmpDir = path.join(app.getPath('userData'), 'temp');
      if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
      const tmp = path.join(tmpDir, `fee-challan-${Date.now()}.html`);
      fs.writeFileSync(tmp, String(html || ''), 'utf8');

      const win = new BrowserWindow({
        width: 1400,
        height: 920,
        minWidth: 1000,
        minHeight: 700,
        show: true,
        center: true,
        autoHideMenuBar: true,
        title: 'Fee Challan',
        icon: APP_ICON,
        backgroundColor: '#f1f5f9',
        parent: mainWindow || undefined,
        modal: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false
        }
      });

      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) {
          win.show();
          win.focus();
        }
      });

      await win.loadFile(tmp);

      if (!win.isDestroyed()) {
        win.show();
        win.focus();
        try { win.moveTop(); } catch (_) {}
      }

      win.on('closed', () => {
        try { fs.unlinkSync(tmp); } catch (_) {}
      });

      return { opened: true, path: tmp };
    } catch (err) {
      console.error('challan:open failed', err);
      throw err;
    }
  });

  ipcMain.handle('challan:savePdf', async (_e, html) => {
    const tmp = path.join(app.getPath('temp'), `fee-challan-pdf-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');

    const win = new BrowserWindow({
      width: 1200,
      height: 800,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    try {
      await win.loadFile(tmp);
      await new Promise((r) => setTimeout(r, 400));
      const pdf = await win.webContents.printToPDF({
        landscape: true,
        pageSize: 'A4',
        printBackground: true,
        margins: { marginType: 'custom', top: 0.12, bottom: 0.12, left: 0.16, right: 0.16 }
      });

      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow || win, {
        title: 'Save Fee Challan PDF',
        defaultPath: `fee-challan-${Date.now()}.pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      });
      if (canceled || !filePath) return { canceled: true };
      fs.writeFileSync(filePath, pdf);
      return { path: filePath };
    } finally {
      win.destroy();
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
  });

  ipcMain.handle('challan:printSilent', async (_e, html) => {
    const tmp = path.join(app.getPath('temp'), `fee-challan-print-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const win = new BrowserWindow({
      width: 1200,
      height: 800,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false }
    });
    try {
      await win.loadFile(tmp);
      await new Promise((r) => setTimeout(r, 400));
      await new Promise((resolve, reject) => {
        win.webContents.print(
          { silent: false, landscape: true, printBackground: true },
          (success, failureReason) => {
            if (!success) reject(new Error(failureReason || 'Print cancelled'));
            else resolve(true);
          }
        );
      });
      return { printed: true };
    } finally {
      win.destroy();
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
