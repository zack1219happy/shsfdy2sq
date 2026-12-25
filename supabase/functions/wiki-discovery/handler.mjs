// Runtime-only cache of the common Wiki corpus. The caller's session is
// checked by the database on EVERY request before any result is returned.
import { findWikiBacklinks, searchWikiPages, prepareWikiDiscovery } from './generated/wiki-discovery.mjs';
export const PROTOCOL = 1;
const empty = {hashes:Object.create(null),docs:new Map(),pages:[],registry:null,registryHash:null,prepared:undefined};
export function createHandler({readDelta,allowedOrigin='*'}) {
  let cache=empty;
  const headers={'Access-Control-Allow-Origin':allowedOrigin,'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
  return async req=>{
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(req.method!=='POST')return reply({error:'method not allowed'},405);
    const auth=req.headers.get('authorization');
    if(!auth?.startsWith('Bearer '))return reply({error:'authentication required'},401);
    let body;
    try{const raw=await req.text();if(raw.length>16384)return reply({error:'request too large'},413);body=JSON.parse(raw)}catch{return reply({error:'invalid request'},400)}
    if(!body||body.version!==PROTOCOL||!['backlinks','search'].includes(body.operation)||typeof body.value!=='string'||body.value.length>4096)return reply({error:'unsupported query'},400);
    try {
      const before=cache;
      const delta=await readDelta(auth,before.hashes,before.registryHash);
      const resultFor = ({pages,registry}) => {
        const results=body.operation==='backlinks'?findWikiBacklinks(body.value,pages,registry):searchWikiPages(body.value,pages,registry);
        return reply({version:PROTOCOL,results,pageCount:pages.length});
      };
      if(delta===true) {
        if(!before.registryHash||!before.registry)throw Error('missing authorized discovery snapshot');
        return resultFor(before);
      }
      let hashes=delta?.hashes;
      let registryHash=null;
      let rawRegistry=delta?.registry;
      let useSavedRegistry=false;
      if(delta?.format===2) {
        if(!delta.hashPatch||typeof delta.hashPatch!=='object'||Array.isArray(delta.hashPatch)||
           !Array.isArray(delta.removed)||!delta.removed.every(slug=>typeof slug==='string')||
           typeof delta.registryHash!=='string'||!/^[a-f0-9]{64}$/.test(delta.registryHash))throw Error('invalid patch');
        hashes=Object.assign(Object.create(null),before.hashes);
        for(const slug of delta.removed)delete hashes[slug];
        Object.assign(hashes,delta.hashPatch);
        registryHash=delta.registryHash;
        useSavedRegistry=!Object.hasOwn(delta,'registry')&&registryHash===before.registryHash&&!!before.registry;
      }
      if(!hashes||typeof hashes!=='object'||Array.isArray(hashes)||!Array.isArray(delta?.documents)||
         (!useSavedRegistry&&(!rawRegistry||!Array.isArray(rawRegistry.students)||!Array.isArray(rawRegistry.teachers))))throw Error('invalid discovery delta');
      const changed=new Map(delta.documents.map(d=>[d.slug,d]));
      const docs=new Map();
      for(const [slug,hash] of Object.entries(hashes)){
        if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))throw Error('invalid hash');
        const doc=changed.get(slug)??(before.hashes[slug]===hash?before.docs.get(slug):undefined);
        if(!doc||doc.slug!==slug||typeof doc.title!=='string'||typeof doc.content!=='string')throw Error('incomplete delta');
        docs.set(slug,doc);
      }
      const sameDocs=docs.size===before.docs.size&&[...docs].every(([slug,doc])=>before.docs.get(slug)===doc);
      const normalizedRegistry=useSavedRegistry?before.registry:{...rawRegistry,oldToNewSlug:rawRegistry.oldToNewSlug??Object.fromEntries(rawRegistry.students.filter(s=>s.oldSlug&&s.newSlug).map(s=>[s.oldSlug,s.newSlug]))};
      const registry=before.registry&&JSON.stringify(before.registry)===JSON.stringify(normalizedRegistry)?before.registry:normalizedRegistry;
      const pages=sameDocs?before.pages:[...docs.values()].sort((a,b)=>a.slug.localeCompare(b.slug));
      const prepared=prepareWikiDiscovery(pages,registry,before.prepared);
      // Publish a complete snapshot; an in-flight older response cannot overwrite
      // the snapshot already installed by a concurrent request.
      const complete={hashes:Object.assign(Object.create(null),hashes),docs,pages,registry,registryHash,prepared};
      if(cache===before)cache=complete;
      return resultFor(complete);
    }catch(error){
      const status=error?.status===401||error?.status===403?error.status:503;
      return reply({error:status===503?'discovery temporarily unavailable':'session unavailable'},status);
    }
  }
}
