const { contextBridge, ipcRenderer } = require('electron');

const api = {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),

  // Auth
  login: (credentials) => ipcRenderer.invoke('auth:login', credentials),
  logout: () => ipcRenderer.invoke('auth:logout'),
  getCurrentUser: () => ipcRenderer.invoke('auth:currentUser'),
  changePassword: (data) => ipcRenderer.invoke('auth:changePassword', data),
  recoveryQuestion: (username) => ipcRenderer.invoke('auth:recoveryQuestion', username),
  resetPassword: (data) => ipcRenderer.invoke('auth:resetPassword', data),
  updateRecovery: (data) => ipcRenderer.invoke('auth:updateRecovery', data),
  recoveryQuestionByName: (fullName) => ipcRenderer.invoke('auth:recoveryQuestionByName', fullName),
  lookupUsername: (data) => ipcRenderer.invoke('auth:lookupUsername', data),

  setup: {
    status: () => ipcRenderer.invoke('setup:status'),
    complete: (data) => ipcRenderer.invoke('setup:complete', data)
  },

  // Sessions
  sessions: {
    list: () => ipcRenderer.invoke('sessions:list'),
    get: (id) => ipcRenderer.invoke('sessions:get', id),
    create: (data) => ipcRenderer.invoke('sessions:create', data),
    update: (data) => ipcRenderer.invoke('sessions:update', data),
    setActive: (id) => ipcRenderer.invoke('sessions:setActive', id)
  },

  // Classes
  classes: {
    list: (filters) => ipcRenderer.invoke('classes:list', filters),
    get: (id) => ipcRenderer.invoke('classes:get', id),
    details: (id) => ipcRenderer.invoke('classes:details', id),
    create: (data) => ipcRenderer.invoke('classes:create', data),
    update: (data) => ipcRenderer.invoke('classes:update', data)
  },

  // Students
  students: {
    list: (filters) => ipcRenderer.invoke('students:list', filters),
    get: (id) => ipcRenderer.invoke('students:get', id),
    create: (data) => ipcRenderer.invoke('students:create', data),
    update: (data) => ipcRenderer.invoke('students:update', data),
    deleteSummary: (id) => ipcRenderer.invoke('students:deleteSummary', id),
    delete: (id) => ipcRenderer.invoke('students:delete', id),
    search: (filters) => ipcRenderer.invoke('students:search', filters),
    nextId: () => ipcRenderer.invoke('students:nextId')
  },

  // Guardians
  guardians: {
    list: (filters) => ipcRenderer.invoke('guardians:list', filters),
    get: (id) => ipcRenderer.invoke('guardians:get', id),
    create: (data) => ipcRenderer.invoke('guardians:create', data),
    update: (data) => ipcRenderer.invoke('guardians:update', data),
    setStudentGuardian: (data) => ipcRenderer.invoke('guardians:setStudentGuardian', data)
  },

  // Enrollments
  enrollments: {
    list: (filters) => ipcRenderer.invoke('enrollments:list', filters),
    create: (data) => ipcRenderer.invoke('enrollments:create', data),
    history: (studentId) => ipcRenderer.invoke('enrollments:history', studentId),
    promote: (data) => ipcRenderer.invoke('enrollments:promote', data)
  },

  // Fee Structures
  feeStructures: {
    list: (filters) => ipcRenderer.invoke('feeStructures:list', filters),
    get: (id) => ipcRenderer.invoke('feeStructures:get', id),
    create: (data) => ipcRenderer.invoke('feeStructures:create', data),
    update: (data) => ipcRenderer.invoke('feeStructures:update', data),
    addComponent: (data) => ipcRenderer.invoke('feeStructures:addComponent', data),
    updateComponent: (data) => ipcRenderer.invoke('feeStructures:updateComponent', data),
    deleteComponent: (id) => ipcRenderer.invoke('feeStructures:deleteComponent', id)
  },

  // Discounts
  discounts: {
    list: (filters) => ipcRenderer.invoke('discounts:list', filters),
    create: (data) => ipcRenderer.invoke('discounts:create', data),
    update: (data) => ipcRenderer.invoke('discounts:update', data),
    deactivate: (id) => ipcRenderer.invoke('discounts:deactivate', id)
  },

  // Fee Assignment
  feeAssignments: {
    preview: (data) => ipcRenderer.invoke('feeAssignments:preview', data),
    assign: (data) => ipcRenderer.invoke('feeAssignments:assign', data),
    list: (filters) => ipcRenderer.invoke('feeAssignments:list', filters),
    get: (id) => ipcRenderer.invoke('feeAssignments:get', id),
    delete: (id) => ipcRenderer.invoke('feeAssignments:delete', id)
  },

  // Vouchers
  vouchers: {
    addPending: (data) => ipcRenderer.invoke('vouchers:addPending', data),
    previewGenerate: (data) => ipcRenderer.invoke('vouchers:previewGenerate', data),
    generate: (data) => ipcRenderer.invoke('vouchers:generate', data),
    list: (filters) => ipcRenderer.invoke('vouchers:list', filters),
    get: (id) => ipcRenderer.invoke('vouchers:get', id),
    search: (filters) => ipcRenderer.invoke('vouchers:search', filters),
    cancel: (id) => ipcRenderer.invoke('vouchers:cancel', id),
    challan: (id) => ipcRenderer.invoke('vouchers:challan', id),
    challanBatch: (filters) => ipcRenderer.invoke('vouchers:challanBatch', filters)
  },

  // Payments
  payments: {
    collect: (data) => ipcRenderer.invoke('payments:collect', data),
    verifyBank: (data) => ipcRenderer.invoke('payments:verifyBank', data),
    list: (filters) => ipcRenderer.invoke('payments:list', filters),
    byVoucher: (voucherId) => ipcRenderer.invoke('payments:byVoucher', voucherId),
    pickChallanImage: () => ipcRenderer.invoke('payments:pickChallanImage'),
    getChallanImage: (fileName) => ipcRenderer.invoke('payments:getChallanImage', fileName)
  },

  // Expenses
  expenses: {
    list: (filters) => ipcRenderer.invoke('expenses:list', filters),
    create: (data) => ipcRenderer.invoke('expenses:create', data),
    update: (data) => ipcRenderer.invoke('expenses:update', data),
    void: (id) => ipcRenderer.invoke('expenses:void', id)
  },

  // Ledger
  ledger: {
    get: (studentId) => ipcRenderer.invoke('ledger:get', studentId)
  },

  // Dashboard
  dashboard: {
    stats: () => ipcRenderer.invoke('dashboard:stats'),
    charts: () => ipcRenderer.invoke('dashboard:charts')
  },

  // Reports
  reports: {
    students: (type, filters) => ipcRenderer.invoke('reports:students', type, filters),
    fees: (type, filters) => ipcRenderer.invoke('reports:fees', type, filters),
    collection: (type, filters) => ipcRenderer.invoke('reports:collection', type, filters),
    discounts: (filters) => ipcRenderer.invoke('reports:discounts', filters),
    classFinancial: (filters) => ipcRenderer.invoke('reports:classFinancial', filters)
  },

  // Users
  users: {
    list: () => ipcRenderer.invoke('users:list'),
    create: (data) => ipcRenderer.invoke('users:create', data),
    update: (data) => ipcRenderer.invoke('users:update', data),
    deactivate: (id) => ipcRenderer.invoke('users:deactivate', id)
  },

  // Settings
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (data) => ipcRenderer.invoke('settings:update', data)
  },

  // Audit
  audit: {
    list: (filters) => ipcRenderer.invoke('audit:list', filters)
  },

  // Backup
  backup: {
    status: () => ipcRenderer.invoke('backup:status'),
    run: () => ipcRenderer.invoke('backup:run'),
    chooseFolder: (kind) => ipcRenderer.invoke('backup:chooseFolder', kind),
    disconnectDrive: () => ipcRenderer.invoke('backup:disconnectDrive'),
    openFolder: (kind = 'local') => ipcRenderer.invoke('backup:openFolder', kind),
    googleConfigure: () => ipcRenderer.invoke('backup:googleConfigure'),
    googleConnect: () => ipcRenderer.invoke('backup:googleConnect'),
    googleDisconnect: () => ipcRenderer.invoke('backup:googleDisconnect'),
    googleHelp: () => ipcRenderer.invoke('backup:googleHelp'),
    create: () => ipcRenderer.invoke('backup:create'),
    restore: () => ipcRenderer.invoke('backup:restore'),
    clearData: (data) => ipcRenderer.invoke('backup:clearData', data),
    clearMeta: () => ipcRenderer.invoke('backup:clearMeta')
  },

  // Window controls (frameless)
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximized: (cb) => {
      ipcRenderer.on('window:maximized', (_e, value) => cb(value));
    }
  },

  // Challan print / PDF (native Electron)
  challan: {
    open: (html) => ipcRenderer.invoke('challan:open', html),
    savePdf: (html) => ipcRenderer.invoke('challan:savePdf', html),
    print: (html) => ipcRenderer.invoke('challan:printSilent', html)
  }
};

contextBridge.exposeInMainWorld('api', api);
