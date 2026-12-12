// Local, URL-addressed resource store. Only the fixed community origin can be
// fetched by the privileged process; third-party images use renderer CORS.
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const MAX = 20 * 1024 * 1024;
const MAX_ATTACHMENT = 100 * 1024 * 1024;
const maxBytes = kind => kind === 'attachment' ? MAX_ATTACHMENT : MAX;
const hash = s => createHash('sha256').update(s).digest('hex');
const imageMime = /^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/i;
const prefix = '/__offline_asset/';
const PROJECT_ORIGIN = 'https://iiiyoafpzfqxpaqheojg.supabase.co';
function projectAssetUrl(item) {
  const u = new URL(item.url);
  if (u.origin !== PROJECT_ORIGIN || u.username || u.password || u.hash) return null;
  const allowed = item.kind === 'attachment'
    ? /^\/functions\/v1\/file-gateway\/download\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/i.test(u.pathname)
    : /^\/storage\/v1\/object\/public\/images\/.+/.test(u.pathname);
  return allowed ? u : null;
}
async function downloadProjectAsset(item, fetcher = fetch) {
  const start = projectAssetUrl(item);
  if (!start) throw Error('Unsupported project resource URL');
  const signal = AbortSignal.timeout(item.kind === 'attachment' ? 180000 : 45000);
  let response = await fetcher(start.href,{redirect:'manual',signal});
  if ([301,302,303,307,308].includes(response.status)) {
    const location = response.headers.get('location');
    if (!location) throw Error('Missing resource redirect');
    const target = new URL(location,start);
    if (item.kind !== 'attachment' || target.origin !== PROJECT_ORIGIN ||
      !target.pathname.startsWith('/storage/v1/object/sign/files/')) throw Error('Untrusted resource redirect');
    response = await fetcher(target.href,{redirect:'error',signal});
  }
  if (!response.ok) throw Error('HTTP '+response.status);
  const mime=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if (item.kind!=='attachment' && !imageMime.test(mime)) throw Error('Not a supported image');
  const limit = maxBytes(item.kind);
  if (Number(response.headers.get('content-length')||0)>limit || !response.body) throw Error('Invalid resource size');
  let size=0;
  const parts=[];
  for await (const chunk of response.body) {
    size+=chunk.byteLength;
    if(size>limit)throw Error('Resource exceeds '+(limit/1048576)+' MiB');
    parts.push(Buffer.from(chunk));
  }
  if(!size)throw Error('Empty resource');
  let name=item.name||'attachment';
  const disposition=response.headers.get('content-disposition');
  const encoded=disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if(encoded){try{name=decodeURIComponent(encoded)}catch{}}
  else name=disposition?.match(/filename="([^"]+)"/i)?.[1]||name;
  return {bytes:Buffer.concat(parts),mime,name};
}
function createAssetStore(dir) {
  const root = path.join(dir, 'offline-assets-v1');
  const index = path.join(root, 'index.json');
  const secret = randomBytes(24).toString('hex');
  let entries = {};
  let desired = new Map();
  let enabled = false;
  let skipped = 0;
  let ready;
  let queue = Promise.resolve();
  // Cache hot small resources in RAM. Large attachments continue to stream.
  const hot = new Map();
  const HOT_LIMIT = 32 * 1024 * 1024;
  const HOT_ITEM = 2 * 1024 * 1024;
  let hotBytes = 0;
  function forget(key) {
    const b=hot.get(key);
    if(b){hotBytes-=b.length;hot.delete(key);}
  }
  function remember(key,b) {
    if(b.length>HOT_ITEM)return;
    forget(key);
    while(hotBytes+b.length>HOT_LIMIT&&hot.size)forget(hot.keys().next().value);
    hot.set(key,b);hotBytes+=b.length;
  }
  function hotRead(key) {
    const b=hot.get(key);
    if(b){hot.delete(key);hot.set(key,b);}
    return b;
  }

  function init() {
    return ready ??= (async () => {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      try {
        const data = JSON.parse(await fs.readFile(index,'utf8'));
        for (const item of data.plan || []) { const v=normalize(item); if(v)desired.set(hash(v.url),v); }
        skipped = Math.max(0, Number(data.skipped)||0);
        for (const [key, value] of Object.entries(data.entries || data)) {
          if (!/^[a-f0-9]{64}$/.test(key) || hash(value.url) !== key || !['image','emoji','attachment'].includes(value.kind)) continue;
          const stat = await fs.stat(path.join(root,key)).catch(()=>null);
          if (stat?.isFile() && stat.size === value.size) entries[key] = value;
        }
      } catch (e) { if (e.code !== 'ENOENT') console.warn('Offline asset index unavailable', e.message); }
    })();
  }
  function serialized(fn) {
    const job = queue.then(async()=>{await init();return fn()});
    queue = job.catch(()=>{});
    return job;
  }
  async function persist(next) {
    await fs.writeFile(index+'.tmp', JSON.stringify({entries:next,plan:[...desired.values()],skipped}), {mode:0o600});
    await fs.rename(index+'.tmp',index);
    entries=next;
  }
  function list() {
    return Object.entries(entries).map(([key,v])=>({...v, href:prefix+secret+'/'+key}));
  }
  function status() { return {entries:list(), total:desired.size, skipped}; }
  const safeName = v => String(v || 'attachment').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180) || 'attachment';
  function normalize(item) {
    if (!item || typeof item.url !== 'string' || item.url.length>4096 || !['image','emoji','attachment'].includes(item.kind)) return null;
    try {
      const u = new URL(item.url);
      if (u.protocol !== 'https:' || u.username || u.password || u.hash) return null;
      return {url:u.href,kind:item.kind};
    } catch { return null; }
  }
  const api = {
    init,
    setEnabled(value) { enabled = value === true; },
    async read() { await init(); return status(); },
    plan({items, skipped:ignored}) {
      if (!Array.isArray(items) || items.length > 20000) throw Error('Invalid resource list');
      return serialized(async()=>{
        if (!enabled) throw Error('Offline synchronization disabled');
        const oldDesired=desired;
        const oldSkipped=skipped;
        const proposed=new Map();
        const nextSkipped=Math.max(0,Math.min(20000,Number(ignored)||0));
        for(const item of items) {const v=normalize(item);if(v)proposed.set(hash(v.url),v);}
        const same=oldSkipped===nextSkipped&&oldDesired.size===proposed.size&&[...proposed].every(([k,v])=>oldDesired.get(k)?.kind===v.kind);
        if(same)return status();
        desired=proposed;skipped=nextSkipped;
        const previous=entries;
        const next=Object.fromEntries(Object.entries(previous).filter(([k,v])=>desired.get(k)?.kind===v.kind));
        try{await persist(next);}
        catch(e){desired=oldDesired;skipped=oldSkipped;throw e;}
        for(const k of hot.keys())if(!Object.hasOwn(next,k))forget(k);
        // Only remove orphan files after publishing the new index.
        for (const name of await fs.readdir(root)) if (/^[a-f0-9]{64}(?:\.tmp)?$/.test(name) && !Object.hasOwn(next,name)) await fs.rm(path.join(root,name),{force:true});
        return status();
      });
    },
    save(item, bytes) {
      return serialized(async()=>{
        if (!enabled) throw Error('Offline synchronization disabled');
        const v=normalize(item), key=v && hash(v.url);
        if (!v || desired.get(key)?.kind!==v.kind) throw Error('Resource not in current plan');
        if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength>maxBytes(v.kind)) throw Error('Invalid resource size');
        const mime=String(item.mime||'').split(';')[0].trim().toLowerCase();
        if (v.kind!=='attachment' && !imageMime.test(mime)) throw Error('Not a supported image');
        const meta={...v,size:bytes.byteLength,mime:v.kind==='attachment'?'application/octet-stream':mime,name:safeName(item.name)};
        await fs.writeFile(path.join(root,key+'.tmp'),bytes,{mode:0o600});
        await fs.rename(path.join(root,key+'.tmp'),path.join(root,key));
        await persist({...entries,[key]:meta});
        if(v.kind!=='attachment')remember(key,Buffer.from(bytes));
        return {...meta,href:prefix+secret+'/'+key};
      });
    },
    async download(item) {
      await init();
      const v=normalize(item);
      if(!enabled || !v || desired.get(hash(v.url))?.kind!==v.kind)throw Error('Resource not in current plan');
      const result=await downloadProjectAsset(item);
      return api.save({...item,mime:result.mime,name:result.name},result.bytes);
    },
    async serve(req,res,pathname) {
      if (!pathname.startsWith(prefix)) return false;
      await init();
      const m=/^\/__offline_asset\/([a-f0-9]{48})\/([a-f0-9]{64})$/.exec(pathname);
      const item=enabled && m?.[1]===secret && entries[m[2]];
      if (!item || !['GET','HEAD'].includes(req.method)) {res.writeHead(404);res.end();return true;}
      const headers={'Content-Type':item.mime,'Content-Length':item.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'};
      if(item.kind==='attachment') headers['Content-Disposition']="attachment; filename*=UTF-8''"+encodeURIComponent(item.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
      if(item.kind!=='attachment'&&item.size<=HOT_ITEM&&req.method==='GET'){
        let b=hotRead(m[2]);
        if(!b){
          b=await fs.readFile(path.join(root,m[2])).catch(()=>null);
          if(!b||b.length!==item.size){res.writeHead(404);res.end();return true;}
          // A concurrent plan change may revoke this resource during the read.
          if(!enabled||entries[m[2]]!==item){res.writeHead(404);res.end();return true;}
          remember(m[2],b);
        }
        res.writeHead(200,headers);res.end(b);return true;
      }
      const stat=await fs.stat(path.join(root,m[2])).catch(()=>null);
      if(!stat || stat.size!==item.size){res.writeHead(404);res.end();return true;}
      res.writeHead(200,headers);
      if(req.method==='HEAD')res.end();
      else await pipeline(createReadStream(path.join(root,m[2])),res).catch(()=>{});
      return true;
    },
  };
  return api;
}
module.exports={createAssetStore,downloadProjectAsset,projectAssetUrl,MAX,MAX_ATTACHMENT};
