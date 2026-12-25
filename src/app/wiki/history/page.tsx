'use client'
import CommunityLoading from '@/components/CommunityLoading'
import { formatDateTime } from '@/lib/datetime'
import { Suspense, useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { faClockRotateLeft, faArrowLeft, faCodeCompare, faFileLines, faCircleInfo, faCheck } from '@fortawesome/free-solid-svg-icons'
import FaIcon from '@/components/FaIcon'
import WikiContent from '@/components/WikiContent'
import AttributeBox from '@/components/AttributeBox'
import { UserName } from '@/components/UserName'
import { WikiActivityHeader, WikiActivityFooter } from '@/components/WikiActivityPanel'
import { renderAttributesFromFrontmatter } from '@/lib/markdown'
import { fetchVersions, fetchVersion, rollbackVersion, VERSION_LABELS, wikiHistoryHref, wikiVersionLabel, type WikiVersion, type WikiVersionSummary } from '@/lib/wiki-collaboration'
import { usePersonRegistry } from '@/lib/person-registry-source'
import { canonicalPersonSlug } from '@/lib/person-paths'
import { getSession } from '@/lib/auth'
import { isOfflineConnection, isOfflinePresentation } from '@/lib/offline'
import { isAdminRole } from '@/lib/permissions'
import { lineDiff } from '@/lib/diff'
import TextDiff from '@/components/TextDiff'
import { confirmAction, showSuccessToast } from '@/lib/toast'
import activity from '@/styles/wiki-activity.module.css'
import styles from '@/styles/wiki-history.module.css'
import shared from '@/styles/wiki-collaboration.module.css'

export default function Page(){return <Suspense fallback={<CommunityLoading />}><HistoryRoute/></Suspense>}
function HistoryRoute(){
  const q=useSearchParams()
  const registry=usePersonRegistry()
  const slug=registry.oldToNewSlug[q.get('slug')||'']??canonicalPersonSlug(q.get('slug')||'')
  return <History key={slug+'|'+q.get('version')} slug={slug} initial={q.get('version')||''}/>
}

function History({slug,initial}:{slug:string;initial:string}){
  const [session]=useState(getSession)
  const canRead=!!session||isOfflinePresentation()
  const canWrite=!!session&&!isOfflineConnection()
  const [rows,setRows]=useState<WikiVersionSummary[]>([])
  const [more,setMore]=useState(true)
  const [busy,setBusy]=useState(true)
  const [listError,setListError]=useState('')
  const [error,setError]=useState('')
  const [selected,setSelected]=useState<WikiVersion|null>(null)
  const [compare,setCompare]=useState<WikiVersion|null>(null)
  const [pending,setPending]=useState<number|null>(null)
  const [from,setFrom]=useState('')
  const [to,setTo]=useState(initial)
  const [reason,setReason]=useState('')
  const [restoreOpen,setRestoreOpen]=useState(false)
  const [writing,setWriting]=useState(false)
  const request=useRef({list:0,detail:0})
  const cache=useRef(new Map<number,WikiVersion>())
  const readVersion=useCallback(async(revision:number)=>{
    const cached=cache.current.get(revision)
    if(cached)return cached
    const item=await fetchVersion(slug,revision)
    if(!item)throw new Error('没有找到对应的版本记录')
    cache.current.set(revision,item)
    return item
  },[slug])
  const load=useCallback(async(cursor:number|null,first=false)=>{
    const id=++request.current.list
    if(!first){setBusy(true);setListError('')}
    try{
      const batch=await fetchVersions(slug,cursor,30)
      if(id!==request.current.list)return
      setRows(prev=>cursor===null?batch:[...new Map([...prev,...batch].map(row=>[row.revision,row])).values()])
      setMore(batch.length===30)
      if(first && batch.length && !initial){
        const ticket=++request.current.detail
        const revision=batch[0].revision
        setPending(revision);setTo(String(revision));setFrom(batch[1]?String(batch[1].revision):'')
        try{const item=await readVersion(revision);if(ticket===request.current.detail)setSelected(item)}
        catch(e){if(ticket===request.current.detail)setError(e instanceof Error?e.message:'加载失败')}
        finally{if(ticket===request.current.detail)setPending(null)}
      }
    }catch(e){if(id===request.current.list)setListError(e instanceof Error?e.message:'加载失败')}
    finally{if(id===request.current.list)setBusy(false)}
  },[slug,initial,readVersion])
  useEffect(()=>{
    if(!slug||!canRead)return
    let active=true
    const tracker=request.current
    void Promise.resolve().then(async()=>{
      if(!active)return
      void load(null,true)
      if(/^-?\d+$/.test(initial)){
        const ticket=++request.current.detail
        setPending(Number(initial))
        try{const item=await readVersion(Number(initial));if(active&&ticket===request.current.detail)setSelected(item)}
        catch(e){if(active&&ticket===request.current.detail)setError(e instanceof Error?e.message:'加载失败')}
        finally{if(active&&ticket===request.current.detail)setPending(null)}
      }
    })
    return ()=>{active=false;tracker.list++;tracker.detail++}
  },[slug,initial,canRead,load,readVersion])
  async function inspect(revision:number){
    if(writing)return
    const ticket=++request.current.detail
    setPending(revision);setError('')
    try{
      const item=await readVersion(revision)
      if(ticket!==request.current.detail)return
      setSelected(item);setCompare(null);setTo(String(revision));setReason('');setRestoreOpen(false)
      const index=rows.findIndex(row=>row.revision===revision)
      setFrom(index>=0&&rows[index+1]?String(rows[index+1].revision):'')
    }catch(e){if(ticket===request.current.detail)setError(e instanceof Error?e.message:'加载失败')}
    finally{if(ticket===request.current.detail)setPending(null)}
  }
  async function compareVersions(){
    if(writing)return
    if(!from||!to||from===to){setError('请选择两个不同的版本');return}
    const ticket=++request.current.detail
    setPending(Number(to));setError('')
    try{
      const [a,b]=await Promise.all([readVersion(Number(from)),readVersion(Number(to))])
      if(ticket!==request.current.detail)return
      setCompare(a);setSelected(b);setRestoreOpen(false);setReason('')
    }catch(e){if(ticket===request.current.detail)setError(e instanceof Error?e.message:'比较失败')}
    finally{if(ticket===request.current.detail)setPending(null)}
  }
  const diff=useMemo(()=>{
    if(!compare||!selected)return null
    const a=compare.content,b=selected.content
    if((a.split('\n').length+1)*(b.split('\n').length+1)>4000000)return null
    return lineDiff(a,b)
  },[compare,selected])
  const choices=useMemo(()=>[...new Map([...rows,...(selected?[selected]:[]),...(compare?[compare]:[])].map(row=>[row.revision,row])).values()].sort((a,b)=>b.revision-a.revision),[rows,selected,compare])
  const detailSummary=rows.find(row=>row.revision===selected?.revision)
  async function restore(direct:boolean){
    if(!selected||selected.revision<=0||writing||!canWrite||pending!==null)return
    setError('')
    if(!reason.trim()||reason.length>1000){setError('请输入 1–1000 字回退原因');return}
    if(direct && !await confirmAction({title:'恢复为此版本？',message:'将创建新版本，历史版本仍会保留。',confirmLabel:'恢复'}))return
    setWriting(true)
    try{await rollbackVersion(slug,selected.revision,reason.trim(),direct);setReason('');setRestoreOpen(false);showSuccessToast(direct?'已回退，历史版本仍保留':'已提交回退申请');if(direct)await load(null)}
    catch(e){setError(e instanceof Error?e.message:'回退失败')}finally{setWriting(false)}
  }
  const date=formatDateTime
  return <main className={styles.page}>
    <WikiActivityHeader title="版本历史" icon={faClockRotateLeft} description={rows[0]?.title??'查看、比较页面的历史版本。'}
      action={<Link className={activity.control} href={slug==='home'?'/wiki':'/wiki/page?slug='+encodeURIComponent(slug)}><FaIcon name={faArrowLeft}/> 返回页面</Link>}/>
    {!canRead?<p>请登录后查看历史版本。</p>:!slug?<p>缺少页面标识。</p>:<>
      <div className={styles.workspace}>
        <section className={styles.timeline} aria-label="版本列表">
          <div className={styles.panelHeader}><h3>历史记录</h3><span>{rows.length} 条{more?'+':''}</span></div>
          <div className={styles.list}>
            {rows.map((row,i)=><div className={styles.record} key={row.revision} data-selected={(pending??selected?.revision)===row.revision}>
              <Link className={styles.versionLink} aria-label={wikiVersionLabel(row.revision)+' · '+row.title} aria-current={(pending??selected?.revision)===row.revision?'true':undefined} href={wikiHistoryHref(slug,row.revision)}
                onClick={e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();void inspect(row.revision)}}>
                <span className={styles.dot}/><span className={styles.recordText}>
                  <span className={styles.recordTitle}>{wikiVersionLabel(row.revision)}<span className={styles.recordKind}>{row.revision<0?'旧审核记录':i===0?'当前版本':VERSION_LABELS[row.kind]}</span></span>
                  <span className={styles.recordDate}>{date(row.published_at)}</span>
                </span>
                <span className={styles.recordCheck}>{(pending??selected?.revision)===row.revision&&<FaIcon name={faCheck}/>}</span>
                <span className={styles.srOnly}> · {row.title}</span>
              </Link>
              <div className={styles.recordMeta}>{row.author_id?<UserName userId={row.author_id} username={row.author_username??'用户'}/>:row.revision>0&&row.kind==='baseline'?'历史作者未核实':'系统'}</div>
            </div>)}
            <WikiActivityFooter busy={busy} error={listError} more={more} count={rows.length}
              empty={<p>暂无历史记录</p>} onMore={()=>void load(rows.at(-1)?.revision??null)} onRetry={()=>void load(rows.at(-1)?.revision??null)}/>
          </div>
        </section>
        <section className={styles.detail} aria-label="版本详情" aria-busy={pending!==null}>
          <div className={styles.panelHeader}><h3>版本详情</h3>{pending!==null&&<span role="status"><FaIcon name="spinner" spin/> 加载中…</span>}</div>
          <div className={styles.compareBar}>
            <label>从<select aria-label="比较起始版本" value={from} onChange={e=>setFrom(e.target.value)}><option value="">选择版本</option>{choices.map(row=><option key={row.revision} value={row.revision}>{wikiVersionLabel(row.revision)}</option>)}</select></label>
            <label>到<select aria-label="比较目标版本" value={to} onChange={e=>setTo(e.target.value)}><option value="">选择版本</option>{choices.map(row=><option key={row.revision} value={row.revision}>{wikiVersionLabel(row.revision)}</option>)}</select></label>
            <button type="button" className={activity.control} disabled={writing||!from||!to||from===to} onClick={()=>void compareVersions()}><FaIcon name={faCodeCompare}/> 比较版本</button>
          </div>
          {error&&<p role="alert" className={styles.error}>{error}</p>}
          {selected?<div className={styles.detailBody}>
            <div className={styles.detailIntro} key={selected.revision}>
              <h3>{selected.revision<0?wikiVersionLabel(selected.revision):'版本 '+wikiVersionLabel(selected.revision)} · {selected.title}</h3>
              <div className={styles.meta}>{date(selected.published_at)}{detailSummary?.author_id&&<> · <UserName userId={detailSummary.author_id} username={detailSummary.author_username??'用户'}/></>}{detailSummary?.reviewer_id&&<> · 审核 <UserName userId={detailSummary.reviewer_id} username={detailSummary.reviewer_username??'管理员'}/></>}</div>
              {selected.revision<0?<p className={styles.notice}><FaIcon name={faCircleInfo}/> {selected.reason||'历史补录：来自旧审核通过的记录，实际发布版本号及完整状态无法核实。仅供参考。'}</p>:selected.kind==='baseline'?<p className={styles.notice}><FaIcon name={faCircleInfo}/> 正式版本记录启用时保存的页面快照。</p>:selected.reason&&<p className={styles.reason}>{selected.reason}</p>}
              {selected.restored_from!==null&&<p className={styles.meta}>恢复自 {wikiVersionLabel(selected.restored_from)}</p>}
            </div>
            {compare?<div className={styles.comparison}>
              <div className={styles.compareHeading}><h3>{wikiVersionLabel(compare.revision)} → {wikiVersionLabel(selected.revision)} 差异</h3><button type="button" className={activity.control} onClick={()=>setCompare(null)}>查看正文</button></div>
              {compare.title!==selected.title&&<p className={styles.meta}>标题：{compare.title} → {selected.title}</p>}
              <details><summary>属性差异</summary><pre className={shared.metadata}>{JSON.stringify(compare.frontmatter,null,2)}{'\n→\n'}{JSON.stringify(selected.frontmatter,null,2)}</pre></details>
              {diff?<><div className={styles.diffStats}><span>新增 {diff.filter(line=>line.type==='add').length} 行</span><span>删除 {diff.filter(line=>line.type==='del').length} 行</span></div><TextDiff lines={diff}/></>:<p>正文过长，请分别查看两个版本。</p>}
            </div>:<div className={styles.document}><AttributeBox attributes={renderAttributesFromFrontmatter(selected.frontmatter)}/><WikiContent content={selected.content} className="wiki-body" slug={slug}/></div>}
            {canWrite&&selected.revision>0&&selected.revision!==rows[0]?.revision&&<div className={styles.restore}>
              <button type="button" className={activity.control} aria-expanded={restoreOpen} disabled={writing||pending!==null} onClick={()=>setRestoreOpen(open=>!open)}><FaIcon name={faClockRotateLeft}/> 恢复此版本</button>
              {restoreOpen&&<div className={styles.restoreForm}><p className={styles.meta}>恢复会创建新版本，不会删除已有历史。</p><textarea aria-label="回退原因" placeholder="回退原因" value={reason} onChange={e=>setReason(e.target.value)} rows={3}/><div className={styles.restoreActions}><button className={activity.control} disabled={writing} onClick={()=>void restore(false)}>提交回退申请</button>{isAdminRole(session?.role)&&<button className={activity.control} disabled={writing} onClick={()=>void restore(true)}>直接回退</button>}</div></div>}
            </div>}
          </div>:<div className={styles.placeholder}><FaIcon name={faFileLines}/><p>{pending!==null||busy?'正在读取版本…':'选择一条记录查看正文'}</p></div>}
        </section>
      </div>
      <p className={styles.footnote}>历史补录来自旧审核记录，不等同于正式发布快照；可以阅读和比较，但不能直接回退。</p>
    </>}
  </main>
}
