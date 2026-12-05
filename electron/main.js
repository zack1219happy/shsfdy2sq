// ============================================
// Electron 主进程 — 内嵌 HTTP 服务器加载静态导出
// ============================================
const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const { createServer, listen } = require('./static-server');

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
    },
  });

  win.loadURL(`http://localhost:${port}`);

  win.on('closed', () => { /* no-op */ });
}

// -------------------------------------------------
// IPC：外部链接 → 系统默认浏览器打开
// -------------------------------------------------
ipcMain.handle('open-external', async (_event, url) => {
  if (typeof url === 'string' && (url.startsWith('https:') || url.startsWith('http:'))) {
    await shell.openExternal(url);
  }
});

// -------------------------------------------------
// 启动
// -------------------------------------------------
app.whenReady().then(async () => {
  // 移除默认菜单栏（File / Edit / View / Window / Help）
  Menu.setApplicationMenu(null);

  try {
    const server = createServer(STATIC_DIR);
    const port = await listen(server, PORT);
    createWindow(port);
  } catch (err) {
    console.error(err.message);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
