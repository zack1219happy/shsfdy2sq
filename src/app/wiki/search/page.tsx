'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import FaIcon from '@/components/FaIcon'
import { searchWiki } from '@/lib/wiki-discovery-client'
import type { WikiSearchResult } from '@/lib/wiki-discovery'
import styles from '@/styles/wiki-search.module.css'

export default function WikiSearchPage() {
  const [query,setQuery] = useState('')
  const [draft,setDraft]=useState('')
  const composing=useRef(false)
  const [attempt,setAttempt] = useState(0)
  const [response,setResponse] = useState<{query:string;results:WikiSearchResult[];pageCount:number;error?:string}|null>(null)
  const pending = response?.query !== query
  const results = !pending ? response?.results ?? [] : []
  const error = !pending ? response?.error : undefined

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      searchWiki(query,controller.signal).then(data=>{
        if(!controller.signal.aborted)setResponse({query,...data})
      },cause=>{
        if(!controller.signal.aborted)setResponse({query,results:[],pageCount:0,error:cause instanceof Error?cause.message:'搜索失败'})
      })
    }, query.trim() ? 180 : 0)
    return ()=>{clearTimeout(timer);controller.abort()}
  }, [query,attempt])

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <h2><FaIcon name="search" /> Wiki 搜索</h2>
          <p>搜索页面、正文、人物，以及页面之间的引用关系。</p>
        </div>
        <span className={styles.pageCount}>{response ? response.pageCount + ' 个页面' : '正在建立索引…'}</span>
      </header>

      <label className={styles.searchBox}>
        <FaIcon name="search" />
        <input
          type="search"
          value={draft}
          onCompositionStart={()=>{composing.current=true}}
          onCompositionEnd={event=>{composing.current=false;setDraft(event.currentTarget.value);setQuery(event.currentTarget.value)}}
          onChange={event=>{setDraft(event.currentTarget.value);if(!composing.current && !(event.nativeEvent as InputEvent).isComposing)setQuery(event.currentTarget.value)}}
          placeholder="输入页面名称、正文、姓名缩写或拼音…"
          autoFocus
          aria-label="搜索 Wiki"
        />
        {draft && (
          <button type="button" onClick={() => {composing.current=false;setDraft('');setQuery('')}} aria-label="清空搜索">
            ×
          </button>
        )}
      </label>

      <div className={styles.hint}>
        支持姓名缩写、中文姓名、拼音、旧页面路径，以及 [stu:xxx]、[usr:xxx]、[tch:xxx]、[per:xxx] 等引用写法。
      </div>

      {pending && (!response && !query.trim()
        ? <CommunityLoading label="正在搜索…" variant="compact" />
        : <p className={styles.status} role="status">正在搜索…</p>)}
      {error && <p className={styles.error} role="alert">加载失败：{error} <button type="button" onClick={()=>{setResponse(null);setAttempt(n=>n+1)}}>重试</button></p>}
      {!pending && !error && query.trim() && (
        <div className={styles.resultMeta}>找到 {results.length} 个相关页面</div>
      )}
      {!pending && !error && query.trim() && results.length === 0 && (
        <p className={styles.empty}>没有找到相关页面。试试姓名缩写、中文姓名或拼音。</p>
      )}
      {!pending && !error && !query.trim() && (
        <p className={styles.empty}>输入关键词，开始探索 Wiki。</p>
      )}

      <div className={styles.results}>
        {results.map((result) => (
          <Link
            key={result.slug}
            href={result.slug === 'home' ? '/wiki' : '/wiki/page?slug=' + encodeURIComponent(result.slug)}
            className={styles.result}
          >
            <div className={styles.resultHeading}>
              <h3>{result.title}</h3>
              <span>{result.slug}</span>
            </div>
            {result.snippet && <p>{result.snippet}</p>}
          </Link>
        ))}
      </div>
    </main>
  )
}
