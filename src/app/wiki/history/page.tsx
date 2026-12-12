'use client'
import { Suspense, useEffect, useState, useCallback, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import WikiContent from '@/components/WikiContent'
import AttributeBox from '@/components/AttributeBox'
import { UserName } from '@/components/UserName'
import { renderAttributesFromFrontmatter } from '@/lib/markdown'
import { fetchVersions, fetchVersion, rollbackVersion, VERSION_LABELS, wikiHistoryHref, type WikiVersion, type WikiVersionSummary } from '@/lib/wiki-collaboration'
import { canonicalPersonSlug } from '@/lib/person-paths'
import { getSession } from '@/lib/auth'
import { isOfflineConnection, isOfflinePresentation } from '@/lib/offline'
import { isAdminRole } from '@/lib/permissions'
import { lineDiff } from '@/lib/diff'
import { showWarningToast } from '@/lib/toast'
import styles from '@/styles/wiki-collaboration.module.css'
import forum from '@/styles/forum.module.css'
export default function Page(){return <Suspense fallback={<p>加载中…</p>}><HistoryRoute/></Suspense>}
function HistoryRoute(){
  const q=useSearchParams()
  const slug=canonicalPersonSlug(q.get('slug')||'')
  return <History key={slug+'|'+q.get('version')} slug={slug} initial={q.get('version')||''}/>
}
function History({slug,initial}:{slug:string;initial:string}){
  const [session]=useState(getSession)
  const canRead=!!session||isOfflinePresentation()
  const canWrite=!!session&&!isOfflineConnection()
  const [rows,setRows]=useState<WikiVersionSummary[]>([])
  const [more,setMore]=useState(true)
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const [selected,setSelected]=useState<WikiVersion|null>(null)
  const [compare,setCompare]=useState<WikiVersion|null>(null)
  const [from,setFrom]=useState('')
  const [to,setTo]=useState(initial)
  const [reason,setReason]=useState('')
  const [writing,setWriting]=useState(false)
  const load=useCallback(async (cursor:number|null)=>{
    setBusy(true);setError('')
    try{const batch=await fetchVersions(slug,cursor,30);setRows(prev=>cursor===null?batch:[...prev,...batch]);setMore(batch.length===30)}
    catch(e){setError(e instanceof Error?e.message:'加载失败')}
    finally{setBusy(false)}
  },[slug])
  useEffect(()=>{
    if(!slug||!canRead)return
    let alive=true
    fetchVersions(slug,null,30).then(batch=>{if(alive){setRows(batch);setMore(batch.length===30)}}).catch(e=>{if(alive)setError(e.message)}).finally(()=>{if(alive)setBusy(false)})
    if(/^\d+$/.test(initial))fetchVersion(slug,Number(initial)).then(item=>{if(alive){if(item)setSelected(item);else setError('该版本没有可核实的记录')}}).catch(e=>{if(alive)setError(e.message)})
    return ()=>{alive=false}
  },[slug,initial,canRead])
  async function inspect(revision:number){
    setBusy(true);setError('')
    try{const item=await fetchVersion(slug,revision);if(!item)throw new Error('该版本没有可核实的历史记录');setSelected(item);setCompare(null);setTo(String(revision))}
    catch(e){setError(e instanceof Error?e.message:'加载失败')}finally{setBusy(false)}
  }
  async function compareVersions(){
    setBusy(true);setError('')
    try{
      if(!/^\d+$/.test(from)||!/^\d+$/.test(to))throw new Error('请输入有效版本号')
      const [a,b]=await Promise.all([fetchVersion(slug,Number(from)),fetchVersion(slug,Number(to))])
      if(!a||!b)throw new Error('其中一个版本不存在或没有可核实快照')
      setCompare(a);setSelected(b)
    }catch(e){setError(e instanceof Error?e.message:'比较失败')}finally{setBusy(false)}
  }
  const diff=useMemo(()=>{
    if(!compare||!selected)return null
    const a=compare.content,b=selected.content
    if((a.split('\n').length+1)*(b.split('\n').length+1)>4000000)return null
    return lineDiff(a,b)
  },[compare,selected])
  async function restore(direct:boolean){
    if(!selected||writing||!canWrite)return
    setError('')
    if(!reason.trim()||reason.length>1000){setError('请输入 1–1000 字回退原因');return}
    if(!window.confirm(direct?'确定恢复为此版本？将创建新版本。':'确定提交回退申请？'))return
    setWriting(true)
    try{await rollbackVersion(slug,selected.revision,reason.trim(),direct);setReason('');showWarningToast(direct?'已回退，历史版本仍保留':'已提交回退申请');if(direct)await load(null)}
    catch(e){setError(e instanceof Error?e.message:'回退失败')}finally{setWriting(false)}
  }
  return <div className={styles.page}>
    <div className={styles.header}><h2>版本历史</h2><div className={styles.actions}><Link href={'/wiki/page?slug='+encodeURIComponent(slug)}>返回页面</Link></div></div>
    {!canRead?<p>请登录后查看历史版本。</p>:!slug?<p>缺少页面标识。</p>:<>
      <p className={styles.meta}>历史基线是启用正式版本记录时的真实页面快照。更早的审核申请不等同于正式版本。</p>
      <div className={styles.actions}><label>从 <input size={6} inputMode="numeric" value={from} onChange={e=>setFrom(e.target.value)} aria-label="比较起始版本"/></label><label>到 <input size={6} inputMode="numeric" value={to} onChange={e=>setTo(e.target.value)} aria-label="比较目标版本"/></label><button className={forum.btn} disabled={busy} onClick={()=>void compareVersions()}>比较版本</button></div>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.list}>{rows.map((row,i)=><div className={styles.row} key={row.revision}><div className={styles.rowMain}><Link href={wikiHistoryHref(slug,row.revision)} onClick={e=>{e.preventDefault();void inspect(row.revision)}}>#{row.revision} · {row.title}</Link><span className={styles.meta}> · {VERSION_LABELS[row.kind]}{i===0?' · 当前':''}</span><div className={styles.meta}>{new Date(row.published_at).toLocaleString('zh-CN')} · {row.author_id?<UserName userId={row.author_id} username={row.author_username??'用户'}/>: '历史作者未核实'}{row.reviewer_id&&<> · 审核 <UserName userId={row.reviewer_id} username={row.reviewer_username??'管理员'}/></>}{row.restored_from!==null&&<> · 恢复 #{row.restored_from}</>}{row.reason&&<> · {row.reason}</>}</div></div><button className={forum.btn} disabled={busy} onClick={()=>void inspect(row.revision)}>查看</button></div>)}</div>
      {busy?<p>加载中…</p>:more?<button className={forum.btn} onClick={()=>void load(rows.at(-1)?.revision??null)}>{rows.length?'加载更多':'重新加载'}</button>:<p className={styles.meta}>{rows.length?'已显示全部可核实版本':'暂无版本记录'}</p>}
      {selected&&<section className={styles.preview}><h3>版本 #{selected.revision} · {selected.title}</h3><AttributeBox attributes={renderAttributesFromFrontmatter(selected.frontmatter)}/><WikiContent content={selected.content} className="wiki-body" slug={slug}/>
        {compare&&<><h3>#{compare.revision} → #{selected.revision} 差异</h3><p>标题：{compare.title} → {selected.title}</p><details><summary>属性差异</summary><pre className={styles.metadata}>{JSON.stringify(compare.frontmatter,null,2)}{'\n→\n'}{JSON.stringify(selected.frontmatter,null,2)}</pre></details>{diff?<div className={styles.diff}>{diff.map((line,i)=><div key={i} className={styles.diffLine+' '+(line.type==='add'?styles.add:line.type==='del'?styles.del:'')}>{line.type==='add'?'+':line.type==='del'?'−':' '}{line.value}</div>)}</div>:<p>正文过长，请分别查看两个版本，避免浏览器卡顿。</p>}</>}
        {canWrite&&selected.revision!==rows[0]?.revision&&<><h3>恢复此版本</h3><textarea aria-label="回退原因" placeholder="回退原因" value={reason} onChange={e=>setReason(e.target.value)} rows={3} style={{width:'100%'}}/><div className={styles.actions}><button className={forum.btn} disabled={writing} onClick={()=>void restore(false)}>提交回退申请</button>{isAdminRole(session?.role)&&<button className={forum.btn} disabled={writing} onClick={()=>void restore(true)}>直接回退</button>}</div></>}
      </section>}
    </>}
  </div>
}
