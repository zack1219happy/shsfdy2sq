'use client'
import { formatDateTime } from '@/lib/datetime'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { getOfflineState, hasCurrentSnapshot, subscribeOffline, loadOffline, offlineBridge, isOfflineConnection, isOfflinePresentation, setOfflineEnabled, syncOffline, OFFLINE_AUTOSYNC_INTERVAL_MS } from '@/lib/offline'
import { formatBytes } from '@/lib/api/files'
import FaIcon from '@/components/FaIcon'
import { faBookOpen, faComments, faFileAlt, faUsers, faStar, faComment, faImage, faLaughBeam, faPaperclip, faCheckCircle, faDatabase, faSyncAlt, faExclamationCircle, faInfoCircle, faHdd } from '@fortawesome/free-solid-svg-icons'
import styles from '@/styles/offline.module.css'

const contentTypes = [
  ['wiki',faBookOpen,'Wiki 页面'],['posts',faComments,'讨论帖子'],
  ['articles',faFileAlt,'广场文章'],['benben',faComment,'犇犇'],['agreements',faFileAlt,'公告与协议'],['users',faUsers,'用户资料'],
  ['wishes',faStar,'许愿'],['comments',faComment,'公开评论'],
] as const
const resourceTypes = [
  ['image',faImage,'正文图片'],['emoji',faLaughBeam,'表情包'],['attachment',faPaperclip,'附件'],
] as const

const subscribeDesktop = () => () => {}
const serverState = getOfflineState()
function subscribeConnection(fn: () => void) {
  window.addEventListener('online', fn)
  window.addEventListener('offline', fn)
  return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn) }
}
export default function OfflinePage() {
  const state = useSyncExternalStore(subscribeOffline, getOfflineState, () => serverState)
  const desktop = useSyncExternalStore(subscribeDesktop, () => !!offlineBridge(), () => false)
  const online = useSyncExternalStore(subscribeConnection, () => !isOfflineConnection(), () => true)
  useEffect(() => { void loadOffline() }, [])
  const snapshot=state.snapshot
  const resourceBytes=state.resources.entries.reduce((n,r)=>n+r.size,0)
  const textBytes=useMemo(()=>snapshot?new TextEncoder().encode(JSON.stringify(snapshot)).length:0,[snapshot])
  const wikiImages=snapshot?.wikiAssets?.reduce((n,r)=>n+(r.assets?.length??0),0)??0
  const wikiBytes=snapshot?.wikiAssets?.reduce((n,r)=>n+(r.assets??[]).reduce((sum:number,a:{size?:number})=>sum+Number(a.size??0),0),0)??0
  const missing=Math.max(0,state.resources.total-state.resources.entries.length)
  const progress=state.resources.total?Math.min(100,Math.round(state.processed/state.resources.total*100)):100
  const resourcesUpgraded=hasCurrentSnapshot(snapshot)
  const status=!state.loaded?'读取本地数据':!state.enabled?'尚未启用':state.syncing?'正在同步':!snapshot?'等待首次同步':!resourcesUpgraded?'需要同步新版内容':missing?'部分资源待同步':'离线内容已就绪'
  const ready=state.enabled&&!!snapshot&&!state.syncing&&!missing&&resourcesUpgraded
  const lastSync=snapshot?formatDateTime(snapshot.syncedAt):'尚未同步'
  return <main className={styles.page}>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>用户 / 本地数据</p><h1>离线同步</h1><p className={styles.subtitle}>将社区带到没有网络的地方。</p></div>
      <span className={styles.connection}><span className={online?styles.onlineDot:styles.offlineDot}/>{online?'网络已连接':'当前离线'}</span>
    </header>
    {!desktop?<section className={styles.panel}><h2>仅桌面端支持</h2><p className={styles.muted}>请使用二旦社区桌面客户端开启离线同步。</p></section>:<>
      <section className={styles.hero}>
        <div className={styles.heroTop}>
          <div className={styles.heroIcon}><FaIcon name={ready?faCheckCircle:faDatabase}/></div>
          <div className={styles.heroText}><span className={styles.eyebrow}>本地社区副本</span><h2 aria-live="polite">{status}</h2><p>{snapshot?(state.enabled?'已保存全员公开内容，断网也能阅读。':'已保留本地副本，重新开启即可使用。'):'开启后，首次同步将建立你的本地社区副本。'}</p></div>
          <label className={styles.toggle} title="启用离线同步"><input type="checkbox" aria-label="启用离线同步" checked={state.enabled} disabled={!state.loaded||state.syncing||isOfflinePresentation()} onChange={async e=>{const on=e.target.checked;await setOfflineEnabled(on);if(on)void syncOffline()}}/><span/></label>
        </div>
        {state.syncing&&<div className={styles.progressBlock} role="status">
          <div><span>{state.stage==='text'?'正在获取社区内容…':'正在同步图片、表情与附件…'}</span><strong>{state.stage==='resources'?state.processed+' / '+state.resources.total:'准备中'}</strong></div>
          <div className={styles.track}><div className={state.stage==='text'?styles.indeterminate:styles.fill} style={state.stage==='resources'?{width:progress+'%'}:undefined}/></div>
        </div>}
        <div className={styles.heroBottom}>
          <div><span className={styles.caption}>上次内容同步</span><strong>{lastSync}</strong></div>
          <button className={styles.primary} disabled={!state.loaded||!state.enabled||state.syncing||!online} onClick={()=>void syncOffline()}><FaIcon name={faSyncAlt} spin={state.syncing}/>{state.syncing?'同步中':'立即同步'}</button>
        </div>
      </section>
      {state.enabled&&snapshot&&!isOfflinePresentation()&&<section className={styles.panel}>
        <div className={styles.sectionHead}><div><h2>离线展示</h2><p className={styles.muted}>不使用登录凭证，仅浏览已下载内容。可提前在联网电脑上测试 U 盘展示效果。</p></div><button type="button" className={styles.primary} disabled={state.syncing} onClick={()=>{sessionStorage.setItem('community-force-presentation-once','1');window.location.reload()}}>进入离线展示</button></div>
      </section>}
      {state.error&&<div className={styles.warning} role="alert"><FaIcon name={faExclamationCircle}/><div><strong>同步未完成</strong><p>{state.error}。此前保存的内容仍可使用。</p></div></div>}
      {!state.syncing&&missing>0&&state.enabled&&<div className={styles.warning} role="status"><FaIcon name={faInfoCircle}/><div><strong>{missing} 个资源尚未下载</strong><p>可能因网络、外链限制或文件不可用而失败，下一次同步会重试。</p></div></div>}
      {state.resourceErrors.length>0&&<details className={styles.failureDetails}><summary>查看最近的资源下载失败（{state.failures} 项）</summary><ul>{state.resourceErrors.map((r,i)=><li key={i}><span>{r.label}</span><span>{r.message}</span></li>)}</ul></details>}
      <section className={styles.panel}>
        <div className={styles.sectionHead}><div><h2>社区内容</h2><p className={styles.muted}>所有已同步的公开数据{snapshot?.collections ? ` · ${snapshot.collections.length} 个集锦` : ''}</p></div><span className={styles.meta}>{formatBytes(Math.max(0,textBytes-Math.ceil(wikiBytes*4/3)))}</span></div>
        <div className={styles.grid}>{contentTypes.map(([key,icon,label])=><div className={styles.metric} key={key}><div className={styles.metricIcon}><FaIcon name={icon}/></div><div><strong>{snapshot?.[key]?.length.toLocaleString()??'—'}</strong><span>{label}</span></div></div>)}</div>
      </section>
      <section className={styles.panel}>
        <div className={styles.sectionHead}><div><h2>资源文件</h2><p className={styles.muted}>图片和表情随正文离线显示，长期附件可下载。</p></div><span className={styles.meta}>{formatBytes(resourceBytes+wikiBytes)}</span></div>
        <div className={styles.resourceList}>{resourceTypes.map(([kind,icon,label])=>{
          const rows=state.resources.entries.filter(r=>r.kind===kind)
          const count=rows.length+(kind==='image'?wikiImages:0)
          const bytes=rows.reduce((n,r)=>n+r.size,0)+(kind==='image'?wikiBytes:0)
          return <div className={styles.resourceRow} key={kind}><div className={styles.metricIcon}><FaIcon name={icon}/></div><span className={styles.resourceName}>{label}</span><span className={styles.resourceCount}>{count} 项</span><strong>{formatBytes(bytes)}</strong></div>
        })}</div>
        {state.resources.skipped>0&&<p className={styles.note}>另有 {state.resources.skipped} 个临时、过期或不可用的附件未保存。</p>}
      </section>
      <section className={styles.storage}><div className={styles.storageIcon}><FaIcon name={faHdd}/></div><div><span className={styles.caption}>本地内容占用（估算）</span><strong>{formatBytes(textBytes+resourceBytes)}</strong></div><div className={styles.storageNote}>每 {OFFLINE_AUTOSYNC_INTERVAL_MS / 60000} 分钟自动检查更新<br/>退出登录不删除离线副本</div></section>
    </>}
  </main>
}
