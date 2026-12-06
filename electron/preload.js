const { contextBridge, ipcRenderer } = require('electron');

// 暴露少量 API 给渲染进程，标识当前运行在 Electron 环境
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  offlineRead: () => ipcRenderer.invoke('offline-read'),
  offlineEnable: (value) => ipcRenderer.invoke('offline-enable', value),
  offlineSave: (value) => ipcRenderer.invoke('offline-save', value),
  offlineAssetsRead: () => ipcRenderer.invoke('offline-assets-read'),
  offlineAssetsPlan: (items) => ipcRenderer.invoke('offline-assets-plan', items),
  offlineAssetDownload: (item) => ipcRenderer.invoke('offline-asset-download', item),
  offlineAssetSave: (item, bytes) => ipcRenderer.invoke('offline-asset-save', {item, bytes}),
  showNotification: (payload) => ipcRenderer.invoke('desktop-notification', payload),
  /** 在系统默认浏览器中打开 URL（外部链接） */
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
});
