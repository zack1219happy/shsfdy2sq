'use client'

import { useEffect, useRef, useState } from 'react'
import { getSession } from '@/lib/auth'
import { buildSandboxDocument, SANDBOX_MAX_HEIGHT, SANDBOX_MIN_HEIGHT, SANDBOX_STORAGE_LIMIT } from '@/lib/sandbox-document'
import { resolveCommunityImagesInText } from '@/lib/protected-images'
import { callSandboxApi, SandboxApiError } from '@/lib/sandbox-api'
import { cachedResource, loadOffline, isOfflineConnection } from '@/lib/offline'
import FaIcon from '@/components/FaIcon'
import { faDownload } from '@fortawesome/free-solid-svg-icons'
import { codeActionsHtml, downloadCode } from '@/lib/code-block'
import styles from '@/styles/sandbox.module.css'

interface Props {
  content: string
  noSanitize: boolean
  scope?: string
}

function readStorage(key: string): [string,string][] {
  try {
    const raw = localStorage.getItem(key) || '[]'
    if(raw.length>SANDBOX_STORAGE_LIMIT)return []
    const data:unknown=JSON.parse(raw)
    return Array.isArray(data)&&data.every(x=>Array.isArray(x)&&x.length===2&&x.every(v=>typeof v==='string')) ? data : []
  } catch {return []}
}

function resolveSandboxImages(content: string) {
  if(!isOfflineConnection())return content
  // Only replace literal image sources, never rewrite arbitrary JS strings.
  return content.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])(https:\/\/[^"']+)\2/gi,(match,pre,quote,url)=>{
    const entry=cachedResource(url)
    return entry ? pre+quote+location.origin+entry.href+quote : match
  })
}

export default function SandboxBox({ content, noSanitize, scope }: Props) {
  const root=useRef<HTMLDivElement>(null)
  const host=useRef<HTMLDivElement>(null)
  const iframeRef=useRef<HTMLIFrameElement|null>(null)
  const [fullscreen,setFullscreen]=useState(false)

  useEffect(()=>{
    const changed=()=>setFullscreen(document.fullscreenElement===root.current)
    document.addEventListener('fullscreenchange',changed)
    return()=>document.removeEventListener('fullscreenchange',changed)
  },[])

  useEffect(()=>{
    // Safe mode MUST NOT create a hidden execution context.
    if(!noSanitize||!host.current)return
    const token=crypto.randomUUID()
    const userId=getSession()?.userId
    const articleId=scope?.split(':')[0]
    const key=scope?'community_sandbox_v2:'+ (getSession()?.userId??'guest')+':'+scope:null
    const iframe=document.createElement('iframe')
    iframe.title='文章交互内容'
    iframe.setAttribute('sandbox','allow-scripts')
    iframe.setAttribute('referrerpolicy','no-referrer')
    iframe.style.cssText='width:100%;height:300px;border:none;display:block'
    let active=true, inFlight=0
    const receive=(e:MessageEvent)=>{
      if(e.source!==iframe.contentWindow||e.origin!=='null'||e.data?.channel!=='community-sandbox'||e.data.token!==token)return
      if(e.data.type==='height' && typeof e.data.data==='number' && Number.isFinite(e.data.data)){
        const height=Math.max(SANDBOX_MIN_HEIGHT,Math.min(SANDBOX_MAX_HEIGHT,Math.ceil(e.data.data)))
        if(iframe.style.height!==height+'px')iframe.style.height=height+'px'
      }else if(e.data.type==='api'){
        const {id,method,args}=e.data.data??{}
        if(!Number.isSafeInteger(id))return
        const respond=(result:Record<string,unknown>)=>{if(active)iframe.contentWindow?.postMessage({channel:'community-sandbox',token,type:'api-result',id,...result},'*')}
        if(!articleId||!userId){respond({ok:false,code:'UNAUTHORIZED',message:'此沙箱没有社区 API 权限'});return}
        if(inFlight>=8){respond({ok:false,code:'BUSY',message:'请求过多'});return}
        inFlight++
        void callSandboxApi(articleId,method,args,userId).then(data=>respond({ok:true,data})).catch(e=>respond({ok:false,code:e instanceof SandboxApiError?e.code:'RPC_ERROR',message:e instanceof Error?e.message:'接口调用失败'})).finally(()=>inFlight--)
      }else if(key&&e.data.type==='storage'){
        const data:unknown=e.data.data
        if(!Array.isArray(data)||data.length>4096||!data.every(x=>Array.isArray(x)&&x.length===2&&x.every(v=>typeof v==='string')))return
        const serialized=JSON.stringify(data)
        if(serialized.length<=SANDBOX_STORAGE_LIMIT){try{localStorage.setItem(key,serialized)}catch{}}
      }
    }
    window.addEventListener('message',receive)
    void loadOffline().then(async()=>{
      if(!active||!host.current)return
      const displayed=resolveSandboxImages(content)
      const authorized=isOfflineConnection()?displayed:await resolveCommunityImagesInText(displayed)
      if(!active||!host.current)return
      iframe.srcdoc=buildSandboxDocument(authorized,token,key?readStorage(key):[],location.origin)
      host.current.appendChild(iframe)
      iframeRef.current=iframe
    })
    return()=>{
      active=false
      window.removeEventListener('message',receive)
      iframe.remove()
      iframeRef.current=null
    }
  },[content,noSanitize,scope])

  async function toggleFullscreen(){
    try{
      if(document.fullscreenElement===root.current)await document.exitFullscreen()
      else await root.current?.requestFullscreen()
    }catch{/* Fullscreen may be unavailable in preview environments. */}
  }

  return <div ref={root} className={styles.box}>
    {noSanitize ? <>
      <div className={styles.toolbar}>
        <span><FaIcon name="code"/> 交互内容</span>
        <div className="code-block-actions"><button type="button" onClick={()=>downloadCode(content,'sandbox')} title="下载代码" aria-label="下载代码"><FaIcon name={faDownload}/></button>
        <button type="button" onClick={toggleFullscreen} title={fullscreen?'退出全屏':'全屏'} aria-label={fullscreen?'退出全屏':'全屏'}><FaIcon name={fullscreen?'compress':'expand'}/></button></div>
      </div>
      <div ref={host} className={styles.frame}/>
    </> : <div className="code-block-wrapper" data-code-lang="sandbox">
      <div className="code-block-header"><span className="code-lang">sandbox</span><div className="code-block-action-container" dangerouslySetInnerHTML={{__html:codeActionsHtml}}/></div>
      <pre className="hljs"><code className="language-sandbox">{content}</code></pre>
    </div>}
  </div>
}
