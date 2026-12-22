const { contextBridge, ipcRenderer } = require('electron');

function on(channel, fn) {
  const handler = (_event, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('daisy', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  getStatus: () => ipcRenderer.invoke('get-status'),
  getLogs: () => ipcRenderer.invoke('get-logs'),
  clearLogs: () => ipcRenderer.invoke('clear-logs'),
  connect: () => ipcRenderer.invoke('connect'),
  disconnect: () => ipcRenderer.invoke('disconnect'),
  refreshMetrics: () => ipcRenderer.invoke('refresh-metrics'),
  serviceAction: (action, service) => ipcRenderer.invoke('service-action', { action, service }),
  exportDiagnostics: () => ipcRenderer.invoke('export-diagnostics'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  openSshTerminal: () => ipcRenderer.invoke('open-ssh-terminal'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onMetrics: (fn) => on('metrics', fn),
  onStatus: (fn) => on('status', fn),
  onLog: (fn) => on('log', fn)
});
