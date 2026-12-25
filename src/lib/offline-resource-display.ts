'use client'
import { communityImagePath, communityImageUrl, resolveCommunityImage } from './protected-images'
import { getSessionIdentity } from './auth'
import { PRIVATE_DATA_CLEARED } from './private-client-data'
import { cachedResource, loadOffline, offlineBridge, subscribeOffline, isOfflineConnection } from './offline'

/** Keep original remote URLs in markup; only replace the displayed image when offline
 * or after a failed remote load. Never replace data URLs or local app assets. */
export function installOfflineResourceDisplay() {
  const desktop=!!offlineBridge()
  const originals=new WeakMap<HTMLImageElement,{remote:string;output:string;owner:string;failed:boolean;pending:boolean;at:number}>()
  function updateImage(img:HTMLImageElement,failed=false) {
    let prior=originals.get(img)
    const current=img.getAttribute('src')||''
    const remote=prior && current===prior.output ? prior.remote : current
    if(!remote)return
    const path=communityImagePath(remote)
    const canonical=path?communityImageUrl(path):remote
    const owner=getSessionIdentity()
    if(prior && prior.remote!==remote){originals.delete(img);prior=undefined}
    const entry=desktop?cachedResource(canonical):undefined
    const useLocal=!!entry && (isOfflineConnection() || (failed&&!path) || (!path&&prior?.failed))
    if(useLocal&&entry){
      const local=entry.href
      originals.set(img,{remote:canonical,output:local,owner,failed,pending:false,at:Date.now()})
      if(current!==local)img.setAttribute('src',local)
      return
    }
    if(!path){
      if(prior&&current===prior.output){originals.delete(img);img.setAttribute('src',prior.remote)}
      return
    }
    if(isOfflineConnection())return
    if(prior&&prior.owner===owner&&prior.pending)return
    if(prior&&prior.owner===owner&&current===prior.output&&(!failed||Date.now()-prior.at<1500))return
    // Never carry an old account's signed URL into the next account.
    if(prior&&prior.owner!==owner&&current!==canonical)img.setAttribute('src',canonical)
    const state={remote:canonical,output:canonical,owner,failed,pending:true,at:Date.now()}
    originals.set(img,state)
    img.dataset.communityImageSource=canonical
    void resolveCommunityImage(canonical,failed&&!!prior).then(url=>{
      if(!img.isConnected||originals.get(img)!==state||getSessionIdentity()!==owner)return
      const now=img.getAttribute('src')||''
      if(now!==canonical&&now!==current)return
      state.pending=false;state.at=Date.now()
      if(url){state.output=url;if(now!==url)img.setAttribute('src',url)}
      else if(entry){state.output=entry.href;if(now!==entry.href)img.setAttribute('src',entry.href)}
    })
  }
  function visit(root:Node) {
    if(root instanceof HTMLImageElement)updateImage(root)
    if(root instanceof Element || root instanceof Document)root.querySelectorAll<HTMLImageElement>('img[src]').forEach(img=>updateImage(img))
  }
  const all=()=>visit(document)
  const observer=new MutationObserver(records=>{
    for(const record of records){
      if(record.type==='attributes'&&record.target instanceof HTMLImageElement)updateImage(record.target)
      else for(const node of record.addedNodes)visit(node)
    }
  })
  const failed=(event:Event)=>{if(event.target instanceof HTMLImageElement&&!event.target.getAttribute('src')?.startsWith('/__offline_asset/'))updateImage(event.target,true)}
  const online=()=>{
    document.querySelectorAll<HTMLImageElement>('img[src]').forEach(img=>{
      const prior=originals.get(img)
      if(prior){
        originals.delete(img)
        if(img.getAttribute('src')===prior.output)img.setAttribute('src',prior.remote)
      }
      updateImage(img)
    })
  }
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src']})
  document.addEventListener('error',failed,true)
  window.addEventListener('offline',all)
  window.addEventListener('online',online)
  window.addEventListener('user-session-changed',online)
  window.addEventListener(PRIVATE_DATA_CLEARED,online)
  let raf=0
  const unsubscribe=desktop?subscribeOffline(()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;all()})}):()=>{}
  if(desktop)void loadOffline().then(all)
  all()
  return ()=>{observer.disconnect();unsubscribe();if(raf)cancelAnimationFrame(raf);document.removeEventListener('error',failed,true);window.removeEventListener('offline',all);window.removeEventListener('online',online);window.removeEventListener('user-session-changed',online);window.removeEventListener(PRIVATE_DATA_CLEARED,online)}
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
