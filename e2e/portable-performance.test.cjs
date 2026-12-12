const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createServer,listen}=require('../electron/static-server');
const {createOfflineStore}=require('../electron/offline-store');
const {prepareTemporaryCache}=require('../electron/portable-data');
const {createAssetStore}=require('../electron/offline-assets');
const {performance}=require('node:perf_hooks');

test('静态资源热访问无需再打开打包文件，HEAD 与路径限制仍然正确',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'portable-perf-'));
 let server;
 try{
  await fs.writeFile(path.join(dir,'hello.js'),'const x=42;');
  server=createServer(dir);
  const base='http://127.0.0.1:'+await listen(server,19543);
  const first=await fetch(base+'/hello.js');
  assert.equal(await first.text(),'const x=42;');
  await fs.rm(path.join(dir,'hello.js'));
  const hit=await fetch(base+'/hello.js?v=2');
  assert.equal(await hit.text(),'const x=42;');
  const head=await fetch(base+'/hello.js',{method:'HEAD'});
  assert.equal(head.headers.get('content-length'),'11');
  assert.equal(await head.text(),'');
  assert.equal((await fetch(base+'/missing.js')).status,404);
  assert.equal((await fetch(base+'/%2e%2e%2foutside.js')).status,403);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
});

test('离线快照热读不重复解析磁盘，修改后仍可恢复',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'portable-perf-'));
 try{
  const store=createOfflineStore(dir);
  const snap={version:1,syncedAt:new Date().toISOString()};
  for(const k of ['users','profiles','posts','articles','wiki','wishes','comments','categories','tags'])snap[k]=[];
  snap.wiki=[{content:'中'.repeat(400000)}];
  await store.setEnabled(true);await store.save(snap);
  const file=path.join(dir,'offline-public-v1.json');
  const old=await fs.readFile(file);
  const t0=performance.now();
  for(let i=0;i<50;i++)JSON.parse(await fs.readFile(file,'utf8'));
  const diskMs=performance.now()-t0;
  const t1=performance.now();
  for(let i=0;i<50;i++)assert.equal((await store.read()).snapshot.wiki.length,1);
  const memMs=performance.now()-t1;
  console.log('synthetic snapshot bytes',old.length,'50 cold-API reads ms',diskMs.toFixed(2),'50 cached reads ms',memMs.toFixed(3));
  await fs.rename(file,file+'.bak');
  assert.equal((await store.read()).enabled,true);
  await fs.rename(file+'.bak',file);
  await store.setEnabled(false);
  assert.equal((await createOfflineStore(dir).read()).enabled,false);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('临时缓存不改变浏览器持久化目录',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'portable-perf-'));
 try{
  const switches=new Map();
  const app={getPath:n=>n==='temp'?dir:'/durable-usb',commandLine:{appendSwitch:(key,value)=>switches.set(key,value)}};
  const c=prepareTemporaryCache(app,{setup:false});
  assert.equal(path.dirname(c),dir);assert.equal(switches.get('disk-cache-dir'),c);
  assert.ok(switches.has('disable-gpu-shader-disk-cache'));
  assert.equal(prepareTemporaryCache(app,{setup:true}),null);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('资源计划不变时不重写索引，缓存资源在撤销后立即失效',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'portable-perf-'));
 let server;
 try{
  const store=createAssetStore(dir);store.setEnabled(true);
  const img={url:'https://example.com/small.png',kind:'image'};
  await store.plan({items:[img],skipped:0});
  const entry=await store.save({...img,mime:'image/png'},Uint8Array.of(1,2,3));
  const index=path.join(dir,'offline-assets-v1','index.json');
  const before=(await fs.stat(index)).mtimeMs;
  await new Promise(r=>setTimeout(r,30));
  await store.plan({items:[img],skipped:0});
  assert.equal((await fs.stat(index)).mtimeMs,before);
  server=createServer(dir,(req,res,p)=>store.serve(req,res,p));
  const base='http://127.0.0.1:'+await listen(server,19544);
  assert.deepEqual(new Uint8Array(await (await fetch(base+entry.href)).arrayBuffer()),Uint8Array.of(1,2,3));
  await store.plan({items:[],skipped:0});
  assert.equal((await fetch(base+entry.href)).status,404);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
});
