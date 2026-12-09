const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('native', {
  call: (method, args) => ipcRenderer.invoke('api', method, args),
  print: (html, mode, title) => ipcRenderer.invoke('print', { html, mode, title }),
  saveFile: (name, content, ext) => ipcRenderer.invoke('saveFile', { name, content, ext }),
  backupCreate: () => ipcRenderer.invoke('backup:create'),
  backupRestore: () => ipcRenderer.invoke('backup:restore'),
  proofPick: () => ipcRenderer.invoke('proof:pick'),
  proofRead: (stored_name) => ipcRenderer.invoke('proof:read', { stored_name }),
  proofOpen: (stored_name) => ipcRenderer.invoke('proof:open', { stored_name }),
  proofDiscard: (stored_name) => ipcRenderer.invoke('proof:discard', { stored_name }),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateLast: () => ipcRenderer.invoke('update:last'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updatePage: () => ipcRenderer.invoke('update:page'),
  onUpdate: (cb) => ipcRenderer.on('update:available', (_e, info) => cb(info)),
  onUpdateProgress: (cb) => ipcRenderer.on('update:progress', (_e, p) => cb(p)),
  brand: () => ipcRenderer.invoke('brand:get'),
  logoPick: () => ipcRenderer.invoke('logo:pick'),
  reset: () => ipcRenderer.invoke('app:reset'),
  info: () => ipcRenderer.invoke('app:info')
});
