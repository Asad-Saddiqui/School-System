const auth = require('../services/auth');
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
  const { getMainWindow, dialog } = ctx;

  // Auth
  ipcMain.handle('auth:login', wrap((_, creds) => auth.login(creds)));
  ipcMain.handle('auth:logout', wrap(() => auth.logout()));
  ipcMain.handle('auth:currentUser', wrap(() => auth.currentUser()));
  ipcMain.handle('auth:changePassword', wrap((_, data) => auth.changePassword(data)));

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
  ipcMain.handle('students:search', wrap((_, f) => students.search(f || {})));
  ipcMain.handle('students:nextId', wrap(() => students.nextId()));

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

  // Vouchers
  ipcMain.handle('vouchers:previewGenerate', wrap((_, data) => vouchers.previewGenerate(data)));
  ipcMain.handle('vouchers:generate', wrap((_, data) => vouchers.generate(data)));
  ipcMain.handle('vouchers:list', wrap((_, f) => vouchers.list(f || {})));
  ipcMain.handle('vouchers:get', wrap((_, id) => vouchers.get(id)));
  ipcMain.handle('vouchers:search', wrap((_, f) => vouchers.search(f || {})));
  ipcMain.handle('vouchers:cancel', wrap((_, id) => vouchers.cancel(id)));
  ipcMain.handle('vouchers:challan', wrap((_, id) => vouchers.getChallan(id)));
  ipcMain.handle('vouchers:challanBatch', wrap((_, f) => vouchers.getChallanBatch(f || {})));

  // Payments
  ipcMain.handle('payments:collect', wrap((_, data) => payments.collect(data)));
  ipcMain.handle('payments:list', wrap((_, f) => payments.list(f || {})));
  ipcMain.handle('payments:byVoucher', wrap((_, id) => payments.byVoucher(id)));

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
  ipcMain.handle('backup:create', wrap(async () => {
    return backup.createBackup(dialog, getMainWindow());
  }));
  ipcMain.handle('backup:restore', wrap(async () => {
    return backup.restoreBackup(dialog, getMainWindow());
  }));
}

module.exports = { registerHandlers };
