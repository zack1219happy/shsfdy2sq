'use client'
import { SUPABASE_URL, EXPIRING_FILE_THRESHOLD } from './constants'
import type { Snapshot } from './offline'

export type ResourceKind = 'image' | 'emoji' | 'attachment'
export type ResourceSpec = { url:string; kind:ResourceKind; name?:string }
export type ResourceEntry = ResourceSpec & { href:string; size:number; mime:string }
export type ResourceStatus = { entries:ResourceEntry[]; total:number; skipped:number }
export const emptyResources = (): ResourceStatus => ({ entries:[],total:0,skipped:0 })
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const filePath = /^\/functions\/v1\/file-gateway\/download\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i

export function canonicalResourceUrl(value:string):string|null {
  try {
    const u=new URL(value)
    if(u.protocol!=='https:' || u.username || u.password || u.href.length>4096) return null
    // No background fetches to loopback, private-looking hosts or literal IPs.
    if(!u.hostname.includes('.') || /^(?:\d|\[)/.test(u.hostname) || /\.(?:localhost|local|internal|test|lan|home|invalid)$/i.test(u.hostname)) return null
    u.hash=''
    return u.href
  } catch {return null}
}
export function isProjectResource(item:ResourceSpec):boolean {
  try {
    const u=new URL(item.url)
    return u.origin===new URL(SUPABASE_URL).origin &&
      (item.kind==='attachment' ? !!attachmentToken(item.url) : u.pathname.startsWith('/storage/v1/object/public/images/'))
  } catch{return false}
}
export function attachmentToken(value:string):string|null {
  try { const u=new URL(value);return u.origin===new URL(SUPABASE_URL).origin ? filePath.exec(u.pathname)?.[1]??null:null } catch{return null}
}

export async function collectResources(snapshot:Snapshot):Promise<ResourceSpec[]> {
  // Only the desktop sync path needs a full Markdown scan.
  const { default: MarkdownIt } = await import('markdown-it')
  const markdown = new MarkdownIt({html:true,linkify:true})
  const result=new Map<string,ResourceSpec>()
  function add(raw:unknown,kind:ResourceKind,name?:string) {
    if(typeof raw!=='string')return
    const url=canonicalResourceUrl(raw)
    if(!url)return
    const existing=result.get(url)
    if(!existing || kind==='attachment' || (kind==='emoji' && existing.kind==='image')) result.set(url,{url,kind,name})
  }
  // A template is inert: Markdown/HTML is inspected, not inserted into the live page.
  const template=document.createElement('template')
  function scanHtml(html:string) {
    template.innerHTML=html
    for(const img of template.content.querySelectorAll('img[src]')) add(img.getAttribute('src'),'image')
    for(const a of template.content.querySelectorAll('a[href]')) {
      const url=a.getAttribute('href')
      if(url && attachmentToken(url))add(url,'attachment',a.textContent?.trim())
    }
  }
  for(const section of ['profiles','posts','articles','wiki','wishes','comments','benben','agreements'] as const) {
    for(const row of snapshot[section]??[]) {
      for(const field of ['content','motto','bio','description']) {
        if(typeof row[field]!=='string' || !row[field])continue
        scanHtml(markdown.render(row[field]))
        // Markdown fences normally render as escaped source. Inspect sandbox
        // markup separately, without executing JS or discovering arbitrary URLs.
        if(section==='articles' && row.has_js===true && field==='content'){
          const tokens=markdown.parse(row[field],{})
          for(const token of tokens)if(token.type==='fence'&&token.info.trim().toLowerCase()==='sandbox')scanHtml(token.content)
        }
      }
    }
  }
  for(const row of snapshot.emojiLibraries??[]) {
    const lib=row.library
    for(const item of [...(lib?.emojis??[]),...(lib?.packs??[]).flatMap((p:{emojis?:unknown[]})=>p.emojis??[])]) {
      if(!item.banned)add(item.url,'emoji',item.name)
    }
  }
  return [...result.values()]
}

export async function downloadResource(item:ResourceSpec):Promise<{bytes:Uint8Array;mime:string;name:string}> {
  const {communityImagePath,resolveCommunityImage}=await import('./protected-images')
  const url=communityImagePath(item.url)?await resolveCommunityImage(item.url):item.url
  if(!url)throw new Error('HTTP 403')
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(item.kind==='attachment'?180000:45000)})
  if(!response.ok)throw new Error('HTTP '+response.status)
  const mime=(response.headers.get('content-type')??'').split(';')[0].trim().toLowerCase()
  if(item.kind!=='attachment' && !/^image\/(png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(mime))throw new Error('不是受支持的图片')
  const maxBytes=item.kind==='attachment'?EXPIRING_FILE_THRESHOLD:MAX_IMAGE_BYTES
  const sizeError='文件超过 '+(maxBytes/1048576)+' MiB'
  const declared=Number(response.headers.get('content-length')??0)
  if(declared>maxBytes)throw new Error(sizeError)
  if(!response.body)throw new Error('响应无内容')
  const reader=response.body.getReader()
  const chunks:Uint8Array[]=[]
  let size=0
  try {
    while(true) {
      const {done,value}=await reader.read()
      if(done)break
      size+=value.length
      if(size>maxBytes)throw new Error(sizeError)
      chunks.push(value)
    }
  } catch(e) {await reader.cancel().catch(()=>{});throw e}
  if(!size)throw new Error('空文件')
  const bytes=new Uint8Array(size)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  let name=item.name||'attachment'
  const disposition=response.headers.get('content-disposition')
  const encoded=disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  if(encoded) {try{name=decodeURIComponent(encoded)}catch{/* use link label */}}
  else {name=disposition?.match(/filename="([^"]+)"/i)?.[1]||name}
  return {bytes,mime,name}
}
