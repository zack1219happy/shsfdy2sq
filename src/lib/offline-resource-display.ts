'use client'
import { cachedResource, loadOffline, offlineBridge, subscribeOffline, isOfflineConnection } from './offline'

/** Keep original remote URLs in markup; only replace the displayed image when offline
 * or after a failed remote load. Never replace data URLs or local app assets. */
export function installOfflineResourceDisplay() {
  if(!offlineBridge())return ()=>{}
  const originals=new WeakMap<HTMLImageElement,{remote:string;local:string;failed:boolean}>()
  function updateImage(img:HTMLImageElement,failed=false) {
    const prior=originals.get(img)
    const current=img.getAttribute('src')||''
    const remote=prior && current===prior.local ? prior.remote : current
    if(!remote)return
    const entry=cachedResource(remote)
    const useLocal=!!entry && (isOfflineConnection() || failed || (prior?.remote===remote && prior.failed))
    if(useLocal && entry) {
      const local=entry.href
      originals.set(img,{remote,local,failed:failed||!!(prior?.remote===remote && prior.failed)})
      if(current!==local)img.setAttribute('src',local)
    } else if(prior && current===prior.local) {
      originals.delete(img)
      img.setAttribute('src',prior.remote)
    } else if(prior) originals.delete(img)
  }
  function visit(root:Node) {
    if(root instanceof HTMLImageElement)updateImage(root)
    if(root instanceof Element || root instanceof Document)root.querySelectorAll<HTMLImageElement>('img[src]').forEach(img=>updateImage(img))
  }
  const all=()=>visit(document)
  const observer=new MutationObserver(records=>{
    for(const record of records) {
      if(record.type==='attributes' && record.target instanceof HTMLImageElement)updateImage(record.target)
      else for(const node of record.addedNodes)visit(node)
    }
  })
  const failed=(event:Event)=>{
    if(event.target instanceof HTMLImageElement) {
      const img=event.target
      if(!img.getAttribute('src')?.startsWith('/__offline_asset/'))updateImage(img,true)
    }
  }
  const online=()=>{
    document.querySelectorAll<HTMLImageElement>('img[src]').forEach(img=>{
      const prior=originals.get(img)
      if(prior)prior.failed=false
      updateImage(img)
    })
  }
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src']})
  document.addEventListener('error',failed,true)
  window.addEventListener('offline',all)
  window.addEventListener('online',online)
  let raf=0
  const unsubscribe=subscribeOffline(()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;all()})})
  void loadOffline().then(all)
  return ()=>{observer.disconnect();unsubscribe();if(raf)cancelAnimationFrame(raf);document.removeEventListener('error',failed,true);window.removeEventListener('offline',all);window.removeEventListener('online',online)}
}

export function downloadCachedAttachment(url:string):boolean {
  if(!isOfflineConnection())return false
  const entry=cachedResource(url,'attachment')
  if(!entry)return false
  const a=document.createElement('a')
  a.href=entry.href
  a.download=entry.name||'attachment'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return true
}
