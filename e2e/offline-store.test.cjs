const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createOfflineStore } = require('../electron/offline-store');
const keys = ['users','profiles','posts','articles','wiki','wishes','comments','categories','tags'];
const snapshot = () => ({version:1,syncedAt:new Date().toISOString(), ...Object.fromEntries(keys.map(k=>[k,[]]))});
test('开启、持久化、重启读取、替换删除和关闭后保留副本', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'community-offline-'));
  try {
    let store = createOfflineStore(dir);
    assert.deepEqual(await store.read(),{enabled:false,snapshot:null});
    await store.setEnabled(true);
    const first=snapshot(); first.posts.push({id:'old'});
    await store.save(first);
    store=createOfflineStore(dir);
    assert.deepEqual((await store.read()).snapshot,first);
    assert.throws(()=>store.save({version:1}),/Invalid/);
    assert.deepEqual((await store.read()).snapshot,first);
    const second=snapshot(); second.posts.push({id:'new'});
    await store.save(second);
    assert.deepEqual((await store.read()).snapshot.posts,[{id:'new'}]);
    await store.setEnabled(false);
    await assert.rejects(store.save(first),/disabled/);
    assert.deepEqual(await store.read(),{enabled:false,snapshot:second});
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
