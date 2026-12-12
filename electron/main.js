// ============================================
// Electron 主进程 — 内嵌 HTTP 服务器加载静态导出
// ============================================
const { app, BrowserWindow, Menu, ipcMain, shell, dialog, Tray, Notification } = require('electron');
const path = require('path');
const fs = require('node:fs');
const { createServer, listen } = require('./static-server');
const { createOfflineStore } = require('./offline-store');
const { createAssetStore } = require('./offline-assets');
const { prepareTemporaryCache, preparePortableData, finishPortableSetup, rememberDirectory } = require('./portable-data');

let tray;
let quitting = false;
let mainWindow;
let localOrigin;
let offlineStore;
let assetStore;
const activeNotifications = new Set();
function reveal(win) {
  if (!win || win.isDestroyed?.()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
const PORT = 3456;
const STATIC_DIR = path.join(__dirname, '..', 'out');

// -------------------------------------------------
// 创建窗口
// -------------------------------------------------
function createWindow(port) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 400,
    minHeight: 300,
    title: '二旦社区',
    icon: path.join(STATIC_DIR, 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow = win;
  localOrigin = `http://localhost:${port}`;
  win.on('close', (event) => {
    if (!quitting && tray && !tray.isDestroyed()) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = undefined;
  });
  win.loadURL(localOrigin);
  return win;
}

// -------------------------------------------------
// IPC：外部链接 → 系统默认浏览器打开
// -------------------------------------------------
ipcMain.handle('open-external', async (_event, url) => {
  if (typeof url === 'string' && (url.startsWith('https:') || url.startsWith('http:'))) {
    await shell.openExternal(url);
  }
});

ipcMain.handle('desktop-notification', (event, payload) => {
  const win = mainWindow;
  if (!win || event.sender !== win.webContents || !localOrigin || !Notification.isSupported()) return false;
  if (win.isVisible() && !win.isMinimized() && win.isFocused()) return false;
  if (!payload || typeof payload.title !== 'string' || typeof payload.body !== 'string') return false;
  let target;
  try { target = new URL(payload.href || '/notice', localOrigin); } catch { return false; }
  if (target.origin !== localOrigin) return false;
  const notification = new Notification({ title: payload.title.slice(0, 100), body: payload.body.slice(0, 300), icon: path.join(STATIC_DIR, 'logo.png') });
  activeNotifications.add(notification);
  const cleanup = () => activeNotifications.delete(notification);
  notification.on('click', () => { reveal(win); if (!win.isDestroyed()) void win.loadURL(target.href); cleanup(); });
  notification.on('close', cleanup);
  notification.on('failed', cleanup);
  notification.show();
  return true;
});
function trustedOfflineSender(event) {
  return offlineStore && mainWindow && event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame &&
    new URL(event.senderFrame.url).origin === localOrigin;
}
for (const [channel, fn] of [
  ['offline-read', () => offlineStore.read()],
  ['offline-enable', async (value) => { const state = await offlineStore.setEnabled(value); assetStore.setEnabled(state.enabled); return state; }],
  ['offline-save', (value) => offlineStore.save(value)],
  ['offline-assets-read', () => assetStore.read()],
  ['offline-assets-plan', (value) => assetStore.plan(value)],
  ['offline-asset-save', (value) => assetStore.save(value.item, value.bytes)],
  ['offline-asset-download', (value) => assetStore.download(value)],
]) ipcMain.handle(channel, (event, value) => {
  if (!trustedOfflineSender(event)) throw new Error('Unauthorized offline storage request');
  return fn(value);
});
app.on('before-quit', () => { quitting = true; });
// -------------------------------------------------
// 启动
// -------------------------------------------------
let portableData;
let startupError;
let temporaryCache;
try {
  portableData = preparePortableData(app);
  if (portableData && !portableData.setup) {
    try { temporaryCache = prepareTemporaryCache(app, portableData); }
    catch (err) { console.warn('Temporary cache unavailable; using normal cache',err.message); }
  }
} catch (err) { startupError = err; }
app.on('quit', () => {
  if (temporaryCache) {
    try { fs.rmSync(temporaryCache, {recursive:true, force:true}); }
    catch (err) { console.warn('Temporary cache cleanup incomplete',err.message); }
  }
});
if (startupError) {
  dialog.showErrorBox('无法初始化便携数据', startupError.message);
  app.quit();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(async () => {
    // 移除默认菜单栏（File / Edit / View / Window / Help）
    Menu.setApplicationMenu(null);

    try {
      if (portableData?.setup) {
        try { await finishPortableSetup(portableData, dialog); }
        catch (err) { dialog.showErrorBox('便携数据配置失败', err.message + '\n原数据未删除，请检查目录权限后重新启动。'); }
        app.quit();
        return;
      }
      offlineStore = createOfflineStore(app.getPath('userData'));
      assetStore = createAssetStore(app.getPath('userData'));
      assetStore.setEnabled((await offlineStore.read().catch(err=>{console.error('Offline data unavailable',err);return {enabled:false}})).enabled);
      const server = createServer(STATIC_DIR, (req,res,pathname) => assetStore.serve(req,res,pathname));
      // Keep the same storage origin for portable profiles across computers.
      const port = await listen(server, PORT, portableData ? 1 : 10);
      if (process.platform === 'win32') app.setAppUserModelId('shsfdy2sq');
      createWindow(port);
      try {
        tray = new Tray(path.join(STATIC_DIR, 'logo.png'));
        tray.setToolTip('二旦社区');
        tray.setContextMenu(Menu.buildFromTemplate([
          { label: '打开二旦社区', click: () => reveal(mainWindow) },
          { label: '打开数据目录', click: () => { void shell.openPath(app.getPath('userData')); } },
          ...(portableData ? [{ label: '更改便携数据目录…', click: async () => {
            const answer = await dialog.showMessageBox({
              type: 'question', title: '更改便携数据目录', message: '退出程序并在下次启动时选择目录？',
              detail: '旧数据不会被删除；请保存正在编辑的内容。', buttons: ['退出并更改', '取消'], defaultId: 1, cancelId: 1,
            });
            if (answer.response !== 0) return;
            try { rememberDirectory(portableData, portableData.target, true); app.quit(); }
            catch (err) { dialog.showErrorBox('无法保存目录设置', err.message); }
          } }, { label: '备份便携数据…', click: async () => {
            const answer = await dialog.showMessageBox({
              type: 'question', title: '备份便携数据', message: '退出程序并在下次启动时选择备份目录？',
              detail: '请先保存正在编辑的内容。备份包含离线资料和个人设置，可能包含登录信息。', buttons: ['退出并备份', '取消'], defaultId: 1, cancelId: 1,
            });
            if (answer.response !== 0) return;
            try { rememberDirectory(portableData, portableData.target, false, true); app.quit(); }
            catch (err) { dialog.showErrorBox('无法保存备份请求', err.message); }
          } }] : []),
          { label: '退出程序', click: () => app.quit() },
        ]));
        tray.on('click', () => reveal(mainWindow));
      } catch (err) { console.error('无法创建系统托盘', err); tray?.destroy(); tray = undefined; }
    } catch (err) {
      console.error(err.message);
      dialog.showErrorBox('无法启动二旦社区', `无法启动本地页面服务：${err.message}`);
      app.quit();
    }
  });
}

app.on('window-all-closed', () => {
  // Normal tray close is intercepted before the window is destroyed.
  app.quit();
});
