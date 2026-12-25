import { createHandler } from './handler.mjs';
const url=Deno.env.get('SUPABASE_URL');
const key=Deno.env.get('SUPABASE_ANON_KEY');
if(!url||!key)throw Error('Supabase environment unavailable');
let missingUntil=0;
const request=(name,authorization,body)=>fetch(url+'/rest/v1/rpc/'+name,{
  method:'POST',
  headers:{authorization,apikey:key,'content-type':'application/json'},
  body:JSON.stringify(body),
  signal:AbortSignal.timeout(12000),
});
Deno.serve(createHandler({readDelta:async(authorization,hashes,registryHash)=>{
  // Never use service_role; database revocation is checked even for a no-op.
  if(Date.now()>=missingUntil){
    const response=await request('get_wiki_discovery_delta_v2',authorization,{p_known:hashes,p_registry_hash:registryHash});
    if(response.ok)return response.json();
    const error=await response.json().catch(()=>null);
    if(error?.code!=='PGRST202')throw Object.assign(Error('discovery read failed'),{status:response.status});
    missingUntil=Date.now()+60_000;
  }
  const response=await request('get_wiki_discovery_delta',authorization,{p_known:hashes});
  if(!response.ok)throw Object.assign(Error('discovery read failed'),{status:response.status});
  return response.json();
}}));
