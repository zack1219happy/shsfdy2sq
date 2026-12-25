const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const http=require('node:http');
const {createAssetStore,downloadProjectAsset}=require('../electron/offline-assets');
const {createServer,listen}=require('../electron/static-server');
const image={url:'https://example.com/image.png',kind:'image'};
const file={url:'https://iiiyoafpzfqxpaqheojg.supabase.co/functions/v1/file-gateway/download/00000000-0000-0000-0000-000000000001',kind:'attachment',name:'资料.pdf'};

test('资源去重、保存、重启、HTTP 下载与权限撤销',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'offline-assets-'));
 let server;
 try{
  let store=createAssetStore(dir);
  store.setEnabled(true);
  assert.equal((await store.plan({items:[image,image,file],skipped:1})).total,2);
  const png=Uint8Array.of(137,80,78,71);
  const e=await store.save({...image,mime:'image/png'},png);
  await store.save({...file,mime:'text/html'},Uint8Array.of(1,2,3));
  await assert.rejects(store.save({...image,mime:'text/html'},png),/supported image/);
  await assert.rejects(store.save({url:'https://example.com/other',kind:'image',mime:'image/png'},png),/current plan/);
  store=createAssetStore(dir);store.setEnabled(true);
  const read=await store.read();
  assert.equal(read.entries.length,2);
  assert.equal(read.total,2);
  assert.equal(read.skipped,1);
  assert.notEqual(read.entries.find(x=>x.kind==='image').href,e.href);
  server=createServer(dir,(req,res,p)=>store.serve(req,res,p));
  const port=await listen(server,19450);
  const base='http://127.0.0.1:'+port;
  const img=read.entries.find(x=>x.kind==='image');
  const attachment=read.entries.find(x=>x.kind==='attachment');
  const r=await fetch(base+img.href);
  assert.equal(r.headers.get('content-type'),'image/png');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),png);
  const d=await fetch(base+attachment.href);
  assert.equal(d.headers.get('content-type'),'application/octet-stream');
  assert.match(d.headers.get('content-disposition'),/^attachment;/);
  await d.arrayBuffer();
  assert.equal((await fetch(base+e.href)).status,404);
  await store.plan({items:[image],skipped:0});
  assert.equal((await fetch(base+attachment.href)).status,404);
  assert.equal((await store.read()).entries.length,1);
  store.setEnabled(false);
  assert.equal((await fetch(base+img.href)).status,404);
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  await fs.rm(dir,{recursive:true,force:true});
 }
});

test('文件网关只跟随本项目的签名文件地址，外站重定向拒绝',async()=>{
 let requests=[];
 const signed='https://iiiyoafpzfqxpaqheojg.supabase.co/storage/v1/object/sign/files/example?token=mock';
 const fetcher=async(url,opts)=>{
  requests.push([url,opts.redirect]);
  return url===file.url ? new Response(null,{status:302,headers:{location:signed}}) : new Response(Uint8Array.of(1,2,3),{headers:{'content-type':'application/pdf','content-disposition':'attachment; filename="test.pdf"'}});
 };
 const result=await downloadProjectAsset(file,fetcher);
 assert.equal(result.name,'test.pdf');
 assert.equal(result.bytes.length,3);
 assert.deepEqual(requests,[[file.url,'manual'],[signed,'error']]);
 await assert.rejects(downloadProjectAsset(file,async()=>new Response(null,{status:302,headers:{location:'https://example.com/file'}})),/Untrusted/);
 await assert.rejects(downloadProjectAsset({...image,kind:'image'},fetcher),/Unsupported/);
});

test('附件持久化上限为 100 MiB，图片上限仍为 20 MiB',async()=>{
 const {downloadProjectAsset,MAX,MAX_ATTACHMENT}=require('../electron/offline-assets');
 const origin='https://iiiyoafpzfqxpaqheojg.supabase.co';
 const attachment={kind:'attachment',url:origin+'/functions/v1/file-gateway/download/00000000-0000-4000-8000-000000000001'};
 const image={kind:'image',url:origin+'/storage/v1/object/public/images/test.png'};
 const response=(size,mime)=>async()=>new Response(new Uint8Array([1]),{headers:{'content-type':mime,'content-length':String(size)}});
 assert.equal(MAX_ATTACHMENT,100*1024*1024);
 assert.equal(MAX,20*1024*1024);
 assert.equal((await downloadProjectAsset(attachment,response(MAX_ATTACHMENT,'application/octet-stream'))).bytes.length,1);
 await assert.rejects(downloadProjectAsset(attachment,response(MAX_ATTACHMENT+1,'application/octet-stream')),/size/);
 await assert.rejects(downloadProjectAsset(image,response(MAX+1,'image/png')),/size/);
});
