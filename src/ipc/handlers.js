const auth = require('../services/auth');
const setup = require('../services/setup');
const sessions = require('../services/sessions');
const classes = require('../services/classes');
const students = require('../services/students');
const enrollments = require('../services/enrollments');
const fees = require('../services/fees');
const vouchers = require('../services/vouchers');
const payments = require('../services/payments');
const ledger = require('../services/ledger');
const dashboard = require('../services/dashboard');
const reports = require('../services/reports');
const settings = require('../services/settings');
const backup = require('../services/backup');
const guardians = require('../services/guardians');
const expenses = require('../services/expenses');
const googleDrive = require('../services/google-drive');
const { requireRole } = require('../services/helpers');

function wrap(fn) {
  return async (...args) => {
    try {
      const result = await fn(...args);
      return { ok: true, data: result };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  };
}

function registerHandlers(ipcMain, ctx) {
  const { getMainWindow, dialog, userDataPath, shell } = ctx;
  const path = require('path');
  const fs = require('fs');

  const receiptsDir = () => {
    const dir = path.join(userDataPath, 'challan-receipts');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  const mimeFor = (ext) => {
    const e = String(ext || '').toLowerCase();
    if (e === '.png') return 'image/png';
    if (e === '.webp') return 'image/webp';
    if (e === '.gif') return 'image/gif';
    return 'image/jpeg';
  };

  const toDataUrl = (filePath) => {
    const ext = path.extname(filePath);
    const buf = fs.readFileSync(filePath);
    return `data:${mimeFor(ext)};base64,${buf.toString('base64')}`;
  };

  // Auth
  ipcMain.handle('auth:login', wrap((_, creds) => auth.login(creds)));
  ipcMain.handle('auth:logout', wrap(() => auth.logout()));
  ipcMain.handle('auth:currentUser', wrap(() => auth.currentUser()));
  ipcMain.handle('auth:changePassword', wrap((_, data) => auth.changePassword(data)));
  ipcMain.handle('auth:recoveryQuestion', wrap((_, username) => setup.getRecoveryQuestion(username)));
  ipcMain.handle('auth:resetPassword', wrap((_, data) => setup.resetPasswordWithRecovery(data)));
  ipcMain.handle('auth:updateRecovery', wrap((_, data) => setup.updateRecovery(data)));
  ipcMain.handle('auth:recoveryQuestionByName', wrap((_, fullName) => setup.getRecoveryQuestionByName(fullName)));
  ipcMain.handle('auth:lookupUsername', wrap((_, data) => setup.lookupUsername(data)));

  // First-time setup
  ipcMain.handle('setup:status', wrap(() => setup.status()));
  ipcMain.handle('setup:complete', wrap((_, data) => setup.completeSetup(data)));

  // Sessions
  ipcMain.handle('sessions:list', wrap(() => sessions.list()));
  ipcMain.handle('sessions:get', wrap((_, id) => sessions.get(id)));
  ipcMain.handle('sessions:create', wrap((_, data) => sessions.create(data)));
  ipcMain.handle('sessions:update', wrap((_, data) => sessions.update(data)));
  ipcMain.handle('sessions:setActive', wrap((_, id) => sessions.setActive(id)));

  // Classes
  ipcMain.handle('classes:list', wrap((_, f) => classes.list(f || {})));
  ipcMain.handle('classes:get', wrap((_, id) => classes.get(id)));
  ipcMain.handle('classes:details', wrap((_, id) => classes.details(id)));
  ipcMain.handle('classes:create', wrap((_, data) => classes.create(data)));
  ipcMain.handle('classes:update', wrap((_, data) => classes.update(data)));

  // Students
  ipcMain.handle('students:list', wrap((_, f) => students.list(f || {})));
  ipcMain.handle('students:get', wrap((_, id) => students.get(id)));
  ipcMain.handle('students:create', wrap((_, data) => students.create(data)));
  ipcMain.handle('students:update', wrap((_, data) => students.update(data)));
  ipcMain.handle('students:deleteSummary', wrap((_, id) => students.getDeleteSummary(id)));
  ipcMain.handle('students:delete', wrap((_, id) => {
    const dir = path.join(userDataPath, 'challan-receipts');
    return students.remove(id, dir);
  }));
  ipcMain.handle('students:search', wrap((_, f) => students.search(f || {})));
  ipcMain.handle('students:nextId', wrap(() => students.nextId()));

  // Guardians
  ipcMain.handle('guardians:list', wrap((_, f) => guardians.list(f || {})));
  ipcMain.handle('guardians:get', wrap((_, id) => guardians.get(id)));
  ipcMain.handle('guardians:create', wrap((_, data) => guardians.create(data)));
  ipcMain.handle('guardians:update', wrap((_, data) => guardians.update(data)));
  ipcMain.handle('guardians:setStudentGuardian', wrap((_, data) => guardians.setStudentGuardian(data.student_id, data)));

  // Enrollments
  ipcMain.handle('enrollments:list', wrap((_, f) => enrollments.list(f || {})));
  ipcMain.handle('enrollments:create', wrap((_, data) => enrollments.create(data)));
  ipcMain.handle('enrollments:history', wrap((_, id) => enrollments.history(id)));
  ipcMain.handle('enrollments:promote', wrap((_, data) => enrollments.promote(data)));

  // Fee structures
  ipcMain.handle('feeStructures:list', wrap((_, f) => fees.listStructures(f || {})));
  ipcMain.handle('feeStructures:get', wrap((_, id) => fees.getStructure(id)));
  ipcMain.handle('feeStructures:create', wrap((_, data) => fees.createStructure(data)));
  ipcMain.handle('feeStructures:update', wrap((_, data) => fees.updateStructure(data)));
  ipcMain.handle('feeStructures:addComponent', wrap((_, data) => fees.addComponent(data)));
  ipcMain.handle('feeStructures:updateComponent', wrap((_, data) => fees.updateComponent(data)));
  ipcMain.handle('feeStructures:deleteComponent', wrap((_, id) => fees.deleteComponent(id)));

  // Discounts
  ipcMain.handle('discounts:list', wrap((_, f) => fees.listDiscounts(f || {})));
  ipcMain.handle('discounts:create', wrap((_, data) => fees.createDiscount(data)));
  ipcMain.handle('discounts:update', wrap((_, data) => fees.updateDiscount(data)));
  ipcMain.handle('discounts:deactivate', wrap((_, id) => fees.deactivateDiscount(id)));

  // Fee assignments
  ipcMain.handle('feeAssignments:preview', wrap((_, data) => fees.previewAssignment(data)));
  ipcMain.handle('feeAssignments:assign', wrap((_, data) => fees.assignFees(data)));
  ipcMain.handle('feeAssignments:list', wrap((_, f) => fees.listAssignments(f || {})));
  ipcMain.handle('feeAssignments:get', wrap((_, id) => fees.getAssignment(id)));
  ipcMain.handle('feeAssignments:delete', wrap((_, id) => fees.deleteAssignment(id)));

  // Vouchers
  ipcMain.handle('vouchers:previewGenerate', wrap((_, data) => vouchers.previewGenerate(data)));
  ipcMain.handle('vouchers:generate', wrap((_, data) => vouchers.generate(data)));
  ipcMain.handle('vouchers:addPending', wrap((_, data) => vouchers.addPending(data)));
  ipcMain.handle('vouchers:list', wrap((_, f) => vouchers.list(f || {})));
  ipcMain.handle('vouchers:get', wrap((_, id) => vouchers.get(id)));
  ipcMain.handle('vouchers:search', wrap((_, f) => vouchers.search(f || {})));
  ipcMain.handle('vouchers:cancel', wrap((_, id) => vouchers.cancel(id)));
  ipcMain.handle('vouchers:challan', wrap((_, id) => vouchers.getChallan(id)));
  ipcMain.handle('vouchers:challanBatch', wrap((_, f) => vouchers.getChallanBatch(f || {})));

  // Payments
  ipcMain.handle('payments:collect', wrap((_, data) => payments.collect(data)));
  ipcMain.handle('payments:verifyBank', wrap((_, data) => payments.verifyBankChallan(data)));
  ipcMain.handle('payments:list', wrap((_, f) => payments.list(f || {})));
  ipcMain.handle('payments:byVoucher', wrap((_, id) => payments.byVoucher(id)));

  // Expenses
  ipcMain.handle('expenses:list', wrap((_, f) => expenses.list(f || {})));
  ipcMain.handle('expenses:create', wrap((_, data) => expenses.create(data)));
  ipcMain.handle('expenses:update', wrap((_, data) => expenses.update(data)));
  ipcMain.handle('expenses:void', wrap((_, id) => expenses.voidExpense(id)));

  ipcMain.handle('payments:pickChallanImage', wrap(async () => {
    const win = getMainWindow();
    const result = await dialog.showOpenDialog(win, {
      title: 'Upload Paid Bank Challan Image',
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      properties: ['openFile']
    });
    if (result.canceled || !result.filePaths.length) {
      return { cancelled: true };
    }
    const src = result.filePaths[0];
    const ext = path.extname(src).toLowerCase() || '.jpg';
    const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
    if (!allowed.includes(ext)) throw new Error('Only JPG, PNG or WEBP images are allowed');

    const fileName = `challan-${Date.now()}${ext === '.jpeg' ? '.jpg' : ext}`;
    const dest = path.join(receiptsDir(), fileName);
    fs.copyFileSync(src, dest);
    return {
      cancelled: false,
      fileName,
      dataUrl: toDataUrl(dest)
    };
  }));

  ipcMain.handle('payments:getChallanImage', wrap((_, fileName) => {
    if (!fileName) throw new Error('Image not found');
    const safe = path.basename(String(fileName));
    const filePath = path.join(receiptsDir(), safe);
    if (!fs.existsSync(filePath)) throw new Error('Challan image file missing');
    return { fileName: safe, dataUrl: toDataUrl(filePath) };
  }));

  // Ledger
  ipcMain.handle('ledger:get', wrap((_, id) => ledger.get(id)));

  // Dashboard
  ipcMain.handle('dashboard:stats', wrap(() => dashboard.stats()));
  ipcMain.handle('dashboard:charts', wrap(() => dashboard.charts()));

  // Reports
  ipcMain.handle('reports:students', wrap((_, type, f) => reports.studentReports(type, f || {})));
  ipcMain.handle('reports:fees', wrap((_, type, f) => reports.feeReports(type, f || {})));
  ipcMain.handle('reports:collection', wrap((_, type, f) => reports.collectionReports(type, f || {})));
  ipcMain.handle('reports:discounts', wrap((_, f) => reports.discountReport(f || {})));
  ipcMain.handle('reports:classFinancial', wrap((_, f) => reports.classFinancial(f || {})));

  // Users
  ipcMain.handle('users:list', wrap(() => auth.listUsers()));
  ipcMain.handle('users:create', wrap((_, data) => auth.createUser(data)));
  ipcMain.handle('users:update', wrap((_, data) => auth.updateUser(data)));
  ipcMain.handle('users:deactivate', wrap((_, id) => auth.deactivateUser(id)));

  // Settings & Audit
  ipcMain.handle('settings:get', wrap(() => settings.getSettings()));
  ipcMain.handle('settings:update', wrap((_, data) => settings.updateSettings(data)));
  ipcMain.handle('audit:list', wrap((_, f) => settings.listAudit(f || {})));

  // Backup
  ipcMain.handle('backup:status', wrap(() => backup.getBackupStatus()));
  ipcMain.handle('backup:run', wrap(() => backup.runBackup()));
  ipcMain.handle('backup:chooseFolder', wrap((_, kind) => backup.configureBackupFolders(dialog, getMainWindow(), kind)));
  ipcMain.handle('backup:disconnectDrive', wrap(() => backup.disconnectDrive()));
  ipcMain.handle('backup:googleConfigure', wrap(() => googleDrive.configure(dialog, getMainWindow())));
  ipcMain.handle('backup:googleConnect', wrap(() => googleDrive.connect()));
  ipcMain.handle('backup:googleDisconnect', wrap(() => googleDrive.disconnect()));
  ipcMain.handle('backup:googleHelp', wrap(() => {
    requireRole('Administrator');
    return shell.openExternal('https://developers.google.com/workspace/drive/api/quickstart/js#authorize_credentials_for_a_desktop_application');
  }));
  ipcMain.handle('backup:openFolder', wrap(async (_, kind = 'local') => {
    const status = backup.getBackupStatus();
    const folder = kind === 'googleDrive' ? status.driveFolder : kind === 'local' ? status.localFolder : null;
    if (!folder) throw new Error('Choose a backup folder first.');
    if (!fs.existsSync(folder)) throw new Error('Backup folder is unavailable. Choose another folder in Backup & Restore.');
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
    return { success: true };
  }));
  ipcMain.handle('backup:create', wrap(async () => {
    return backup.createBackup(dialog, getMainWindow());
  }));
  ipcMain.handle('backup:restore', wrap(async () => {
    return backup.restoreBackup(dialog, getMainWindow());
  }));
  ipcMain.handle('backup:clearData', wrap((_, data) => {
    const dir = path.join(userDataPath, 'challan-receipts');
    return backup.clearTestData(data || {}, dir);
  }));
  ipcMain.handle('backup:clearMeta', wrap(() => ({
    confirmPhrase: backup.CONFIRM_PHRASE,
    hintLabel: 'Master recovery key (same as forgot-password fallback)'
  })));
}

module.exports = { registerHandlers };
