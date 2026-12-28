'use client'
import { browserClientKind, communityClientHeaders } from './client-version'
import { SUPABASE_URL } from './constants'
import { getSessionIdentity } from './auth'
import { supabase } from './supabase'
import { PRIVATE_DATA_CLEARED } from './private-client-data'

const prefix='/storage/v1/object/public/images/'
const signedPrefix='/storage/v1/object/sign/images/'
export function communityImagePath(value:string):string|null {
  try {
    const u=new URL(value)
    if(u.origin!==new URL(SUPABASE_URL).origin || u.username || u.password)return null
    const p=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length):u.pathname.startsWith(signedPrefix)?u.pathname.slice(signedPrefix.length):''
    if(!p)return null
    const path=decodeURIComponent(p)
    return path.length<=500 && /^[A-Za-z0-9_./-]+$/.test(path) && !/(^|\/)\.\.?(\/|$)/.test(path)?path:null
  } catch {return null}
}
export function communityImageUrl(path:string){return SUPABASE_URL+prefix+path}
type Entry={url:string|null;at:number}
type Pending={scope:string;path:string;resolve:(url:string|null)=>void}
const cache=new Map<string,Entry>()
let generation=0
let queue:Pending[]=[]
let scheduled=false
const key=(scope:string,path:string)=>JSON.stringify([scope,path])
function clear(){generation++;cache.clear();for(const p of queue)p.resolve(null);queue=[]}
if(typeof window!=='undefined')window.addEventListener(PRIVATE_DATA_CLEARED,clear)
async function flush(){
  scheduled=false
  const items=queue;queue=[]
  const gen=generation
  const scope=getSessionIdentity()
  const valid=items.filter(p=>p.scope===scope)
  for(const p of items)if(p.scope!==scope)p.resolve(null)
  const paths=[...new Set(valid.map(p=>p.path))]
  for(let n=0;n<paths.length;n+=100){
    const chunk=paths.slice(n,n+100)
    const result=new Map<string,string>()
    try {
      if(scope){
        const {data,error}=await supabase.storage.from('images').createSignedUrls(chunk,600)
        if(!error)for(const row of data??[])if(row.path&&row.signedUrl&&!row.error)result.set(row.path,row.signedUrl)
      }
      const missing=chunk.filter(p=>!result.has(p))
      if(missing.length){
        const r=await fetch(SUPABASE_URL+'/functions/v1/image-gateway',{method:'POST',headers:{...communityClientHeaders(browserClientKind()),'Content-Type':'application/json',apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!},body:JSON.stringify({paths:missing}),signal:AbortSignal.timeout(45000)})
        if(r.ok){const data=await r.json() as {images?:{path:string;signedUrl:string}[]};for(const row of data.images??[])if(missing.includes(row.path)&&communityImagePath(row.signedUrl)===row.path)result.set(row.path,row.signedUrl)}
      }
    }catch{/* A failed read is never treated as a permission grant. */}
    const stillCurrent=gen===generation&&getSessionIdentity()===scope
    for(const path of chunk){
      const url=stillCurrent?result.get(path)??null:null
      if(stillCurrent){cache.set(key(scope,path),{url,at:Date.now()});while(cache.size>800)cache.delete(cache.keys().next().value!)}
      for(const item of valid)if(item.path===path)item.resolve(url)
    }
  }
}
export function resolveCommunityImage(value:string,refresh=false):Promise<string|null> {
  const path=communityImagePath(value)
  if(!path)return Promise.resolve(value)
  const scope=getSessionIdentity(), k=key(scope,path), hit=cache.get(k)
  if(!refresh&&hit&&Date.now()-hit.at<(hit.url?540000:20000))return Promise.resolve(hit.url)
  return new Promise(resolve=>{queue.push({scope,path,resolve});if(!scheduled){scheduled=true;queueMicrotask(()=>{void flush()})}})
}
export async function resolveCommunityImagesInText(text:string):Promise<string>{
  const matches=[...text.matchAll(/https:\/\/[^\s<>"')\]]+/g)].map(m=>m[0])
  const urls=[...new Set(matches.filter(x=>communityImagePath(x)))]
  const pairs=await Promise.all(urls.map(async url=>[url,await resolveCommunityImage(url)] as const))
  let value=text
  for(const [url,resolved] of pairs)if(resolved)value=value.split(url).join(resolved)
  return value
}
