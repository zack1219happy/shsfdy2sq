/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function start(locked) {
  const handlers = {};
  const events = [];
  const win = { isMinimized: () => true, restore: () => events.push('restore'), show: () => events.push('show'), focus: () => events.push('focus') };
  const app = { requestSingleInstanceLock: () => locked, quit: () => events.push('quit'), on: (event, fn) => { handlers[event] = fn; }, whenReady: () => new Promise(() => {}) };
  const electron = { app, BrowserWindow: { getAllWindows: () => [win] }, Menu: {}, ipcMain: { handle() {} }, shell: {}, dialog: {} };
  const filename = path.resolve(__dirname, '../electron/main.js');
  const source = fs.readFileSync(filename, 'utf8');
  vm.runInNewContext(source, { require: name => name === 'electron' ? electron : name === './static-server' || name === './offline-store' || name === './offline-assets' ? {} : name === './portable-data' ? {preparePortableData:()=>null} : require(name), __dirname: path.dirname(filename), console });
  return { events, handlers };
}

test('重复启动时退出新进程并唤醒原窗口', () => {
  const second = start(false);
  assert.deepEqual(second.events, ['quit']);
  const first = start(true);
  first.handlers['second-instance']();
  assert.deepEqual(first.events, ['restore', 'show', 'focus']);
});

// Exercise the actual main-process lifecycle, not just source patterns.
test('关闭窗口隐藏至托盘，通知唤醒窗口，退出时允许销毁', async () => {
  const handlers = {}, ipc = {}, windowEvents = {}, trayEvents = {}, events = [];
  let ready, menu, notice;
  const app = { requestSingleInstanceLock: () => true, on: (name, fn) => { handlers[name] = fn; }, getPath: () => '/tmp', whenReady: () => ({ then: fn => { ready = fn; } }), quit: () => { handlers['before-quit'](); events.push('quit'); } };
  class Win {
    constructor() { this.webContents = {}; this.visible = true; }
    on(name, fn) { windowEvents[name] = fn; }
    loadURL(url) { events.push(url); }
    isDestroyed() { return false; }
    isMinimized() { return false; }
    isVisible() { return this.visible; }
    isFocused() { return this.visible; }
    hide() { this.visible = false; events.push('hide'); }
    show() { this.visible = true; events.push('show'); }
    focus() { events.push('focus'); }
  }
  class Tray {
    setToolTip() {} setContextMenu(value) { menu = value; }
    on(name, fn) { trayEvents[name] = fn; }
    isDestroyed() { return false; }
  }
  class Notification {
    static isSupported() { return true; }
    constructor() { this.events = {}; notice = this; }
    on(name, fn) { this.events[name] = fn; }
    show() { events.push('notification'); }
  }
  let win;
  const electron = { app, BrowserWindow: class extends Win { constructor() { super(); win = this; } static getAllWindows() { return [win]; } }, Tray, Notification, Menu: { setApplicationMenu() {}, buildFromTemplate: v => v }, ipcMain: { handle: (name, fn) => { ipc[name] = fn; } }, shell: {}, dialog: {} };
  const filename = path.resolve(__dirname, '../electron/main.js');
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { require: name => name === 'electron' ? electron : name === './static-server' ? { createServer: () => ({}), listen: async () => 3456 } : name === './offline-store' ? { createOfflineStore: () => ({read: async () => ({enabled:false})}) } : name === './offline-assets' ? {createAssetStore:()=>({setEnabled(){}})} : name === './portable-data' ? {preparePortableData:()=>null} : require(name), __dirname: path.dirname(filename), console, process: { platform: 'linux' }, URL });
  await ready();
  let prevented = false;
  windowEvents.close({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(win.visible, false);
  assert.equal(ipc['desktop-notification']({ sender: win.webContents }, { title: '新消息', body: '测试', href: '/dm?conv=test' }), true);
  notice.events.click();
  assert.equal(win.visible, true);
  assert.ok(events.includes('http://localhost:3456/dm?conv=test'));
  trayEvents.click();
  menu.find(item => item.label === '退出程序').click();
  prevented = false;
  windowEvents.close({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
});
