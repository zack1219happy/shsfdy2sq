const fs = require('node:fs/promises');
const path = require('node:path');

const arrays = ['users','profiles','posts','articles','wiki','wishes','comments','categories','tags'];
function validSnapshot(s) {
  return s && s.version === 1 && Number.isFinite(Date.parse(s.syncedAt)) && arrays.every(k => Array.isArray(s[k])) && ['benben','agreements','wikiVersions'].every(k=>s[k]===undefined || Array.isArray(s[k]));
}
function createOfflineStore(dir) {
  const file = path.join(dir, 'offline-public-v1.json');
  let pending = Promise.resolve();
  let state;
  let loading;
  async function readDisk() {
    try {
      const v = JSON.parse(await fs.readFile(file, 'utf8'));
      return { enabled: v.enabled === true, snapshot: validSnapshot(v.snapshot) ? v.snapshot : null };
    } catch (e) {
      if (e.code === 'ENOENT') return { enabled: false, snapshot: null };
      throw e;
    }
  }
  async function read() {
    if (state !== undefined) return state;
    if (!loading) loading = readDisk().then(value => {state=value;return value;}).finally(()=>{loading=undefined;});
    return loading;
  }
  function update(change) {
    const job = pending.then(async () => {
      const next = change(await read());
      await fs.mkdir(dir, { recursive: true });
      const temp = file + '.tmp';
      await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600 });
      await fs.rename(temp, file);
      state = next;
      return next;
    });
    pending = job.catch(() => {});
    return job;
  }
  return {
    read,
    setEnabled: enabled => update(old => ({ ...old, enabled: enabled === true })),
    save: snapshot => {
      if (!validSnapshot(snapshot)) throw new Error('Invalid public snapshot');
      return update(old => {
        if (!old.enabled) throw new Error('Offline synchronization disabled');
        return { ...old, snapshot };
      });
    },
  };
}
module.exports = { createOfflineStore, validSnapshot };
