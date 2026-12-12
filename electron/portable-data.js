// Windows portable launcher supplies the real EXE directory, not the NSIS
// extraction directory. Keep both application and Chromium data there.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');

const MARKER = '.community-portable-data.json';
const CONFIG = 'portable-data-path.json';
const COPY_ENTRIES = [
  'offline-public-v1.json', 'offline-assets-v1',
  'Local Storage', 'Session Storage', 'IndexedDB', 'Preferences',
  'Local State', 'Network', 'Cookies', 'Cookies-journal',
];
const EXISTING_ENTRIES = [MARKER, ...COPY_ENTRIES];
const readJson = file => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
};

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomBytes(6).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

function hasProfile(dir) {
  return EXISTING_ENTRIES.some(name => fs.existsSync(path.join(dir, name)));
}

function checkDirectory(dir) {
  fs.mkdirSync(dir, { recursive: true });
  // Reject unrelated directories rather than putting a Chromium profile in them.
  if (fs.readdirSync(dir).length && !hasProfile(dir)) {
    throw new Error('所选目录非空且不是二旦社区数据目录，请选择空目录或已有社区数据目录。');
  }
  const probe = fs.mkdtempSync(path.join(dir, '.write-test-'));
  fs.rmdirSync(probe);
  return fs.realpathSync(dir);
}

function isSame(a, b) {
  return path.relative(a, b) === '';
}

function setProfilePaths(app, dir) {
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}

function prepareTemporaryCache(app, plan) {
  if (!plan || plan.setup) return null;
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'community-fast-cache-'));
  // Chromium sessionData contains durable origin storage; preserve it on USB.
  app.commandLine.appendSwitch('disk-cache-dir', dir);
  app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
  return dir;
}

function preparePortableData(app, options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  if (platform !== 'win32' || !env.PORTABLE_EXECUTABLE_DIR) return null;
  if (!path.isAbsolute(env.PORTABLE_EXECUTABLE_DIR)) throw new Error('便携版启动目录无效');
  const root = fs.realpathSync(env.PORTABLE_EXECUTABLE_DIR);
  const legacy = app.getPath('userData');
  const defaultDir = path.join(root, 'data');
  const key = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24);
  // A machine-local override is used only when the EXE directory is read-only.
  const localConfig = path.join(path.dirname(legacy), 'shsfdy2sq-portable-paths', key + '.json');
  const sidecar = path.join(root, CONFIG);
  const plan = { root, legacy, defaultDir, localConfig, sidecar, target: defaultDir, setup: false, choose: false, export: false };
  let config;
  try {
    config = readJson(localConfig) ?? readJson(sidecar);
    if (config && (typeof config.path !== 'string' || !config.path.trim())) throw new Error('数据目录配置无效');
    if (config) plan.target = path.resolve(root, config.path);
    plan.export = config?.export === true;
    plan.choose = plan.export || config?.choose === true || (options.argv ?? process.argv).includes('--choose-data-dir');
    plan.target = checkDirectory(plan.target);
    // A new profile is initialized only after the migration choice.
    plan.setup = plan.choose || (!hasProfile(plan.target) && !isSame(legacy, plan.target) && hasProfile(legacy));
  } catch (err) {
    plan.setup = true;
    plan.choose = true;
    plan.reason = err.message;
  }
  if (plan.setup) {
    // No session is opened in the destination while copying. The ready event
    // is needed for native dialogs, so this startup uses a separate setup profile.
    const setup = path.join(app.getPath('temp'), 'shsfdy2sq-portable-setup-' + key);
    fs.mkdirSync(setup, { recursive: true });
    setProfilePaths(app, setup);
  } else {
    if (!hasProfile(plan.target)) writeJson(path.join(plan.target, MARKER), { version: 1 });
    setProfilePaths(app, plan.target);
  }
  return plan;
}

function rememberDirectory(plan, dir, choose = false, exportData = false) {
  const relative = path.relative(plan.root, dir);
  const value = { path: contains(plan.root, dir) ? relative || '.' : dir, choose, export: exportData };
  try {
    writeJson(plan.sidecar, value);
    fs.rmSync(plan.localConfig, { force: true });
  } catch {
    writeJson(plan.localConfig, value);
  }
}

// Never merge or overwrite an existing profile. Build a sibling staging folder
// and commit it only after every file has been copied. Leave the source intact.
async function initializeDirectory(target, source = null) {
  target = checkDirectory(target);
  if (hasProfile(target)) return false;
  if (source) {
    source = fs.realpathSync(source);
    if (contains(source, target) || contains(target, source)) throw new Error('源目录和目标目录不能相互包含。');
  }
  const staging = await fs.promises.mkdtemp(path.join(path.dirname(target), '.community-migration-'));
  try {
    if (source) {
      for (const name of COPY_ENTRIES) {
        const from = path.join(source, name);
        if (!fs.existsSync(from)) continue;
        await fs.promises.cp(from, path.join(staging, name), {
          recursive: true, errorOnExist: true, force: false,
          filter: async candidate => {
            const stat = await fs.promises.lstat(candidate);
            // Do not copy transient browser locks, symlinks or junctions.
            return !stat.isSymbolicLink() && !['LOCK','SingletonLock','SingletonCookie','SingletonSocket'].includes(path.basename(candidate));
          },
        });
      }
    }
    writeJson(path.join(staging, MARKER), { version: 1 });
    if (fs.readdirSync(target).length) throw new Error('目标目录在迁移期间发生变化，请重新启动后检查。');
    await fs.promises.rmdir(target);
    await fs.promises.rename(staging, target);
    return true;
  } finally {
    // Only remove the staging directory created by this invocation.
    await fs.promises.rm(staging, { recursive: true, force: true });
  }
}

async function finishPortableSetup(plan, dialog) {
  const title = '二旦社区 · 便携数据';
  let target = plan.target;
  if (plan.choose) {
    if (plan.reason) {
      const answer = await dialog.showMessageBox({
        type: 'warning', title, message: '无法使用当前便携数据目录',
        detail: target + '\n' + plan.reason + '\n请选择其他可写的社区数据目录。不会自动切换到 AppData。',
        buttons: ['选择目录', '退出'], cancelId: 1, defaultId: 0,
      });
      if (answer.response !== 0) return false;
    }
    const result = await dialog.showOpenDialog({ title: plan.export ? '选择空目录用于备份' : '选择数据目录（空目录或已有社区数据目录）', properties: ['openDirectory','createDirectory'], defaultPath: plan.root });
    if (result.canceled || !result.filePaths[0]) {
      // A voluntary location change can be cancelled; the current location stays.
      if (!plan.reason && hasProfile(plan.target)) rememberDirectory(plan, plan.target);
      return false;
    }
    target = result.filePaths[0];
  }
  target = checkDirectory(target);
  if (plan.export) {
    if (hasProfile(target)) throw new Error('备份目录必须为空，不会覆盖已有数据。');
    if (!hasProfile(plan.target)) throw new Error('当前数据目录不可用，无法备份。');
    await initializeDirectory(target, plan.target);
    rememberDirectory(plan, plan.target);
    await dialog.showMessageBox({ type: 'info', title, message: '数据备份完成',
      detail: target + '\n原数据未改动。请重新打开客户端继续使用。备份文件可能包含登录信息和个人草稿，请妥善保管。', buttons: ['确定'] });
    return true;
  }
  if (!hasProfile(target)) {
    // When changing location, prefer the current portable profile over AppData.
    const source = hasProfile(plan.target) && !isSame(plan.target, target) ? plan.target : plan.legacy;
    let copyFrom = null;
    if (hasProfile(source) && !isSame(source, target)) {
      const answer = await dialog.showMessageBox({
        type: 'question', title, message: '是否复制已有社区数据？',
        detail: '来源：' + source + '\n目标：' + target +
          '\n请先退出旧版社区客户端（包括系统托盘）。将复制离线资料、设置和浏览器本地存储，保留原数据。跨设备后可能需要重新登录。便携数据包含个人信息，请妥善保管。',
        buttons: ['复制旧数据', '使用空白数据', '取消'], cancelId: 2, defaultId: 0,
      });
      if (answer.response === 2) return false;
      if (answer.response === 0) copyFrom = source;
    }
    await initializeDirectory(target, copyFrom);
  }
  rememberDirectory(plan, target);
  await dialog.showMessageBox({ type: 'info', title, message: '便携数据目录已准备就绪',
    detail: target + '\n请重新打开便携版 EXE。今后复制 EXE 及数据文件夹即可迁移数据。', buttons: ['确定'] });
  return true;
}

module.exports = { prepareTemporaryCache, preparePortableData, finishPortableSetup, rememberDirectory, initializeDirectory, checkDirectory };
