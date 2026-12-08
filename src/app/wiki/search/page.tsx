'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import FaIcon from '@/components/FaIcon'
import { fetchWikiPageIndex } from '@/lib/wiki-index'
import { searchWikiPages } from '@/lib/wiki-discovery'
import { usePersonRegistry } from '@/lib/person-registry-source'
import type { WikiPageDocument } from '@/lib/wiki-api'
import styles from '@/styles/wiki-search.module.css'

export default function WikiSearchPage() {
  const registry = usePersonRegistry()
  const [pages, setPages] = useState<WikiPageDocument[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchWikiPageIndex()
      .then((data) => { if (!cancelled) setPages(data) })
      .catch((cause: Error) => {
        if (!cancelled) {
          setError(cause.message || '加载 Wiki 索引失败')
          setPages([])
        }
      })
    return () => { cancelled = true }
  }, [])

  const results = useMemo(
    () => pages ? searchWikiPages(query, pages, registry) : [],
    [query, pages, registry],
  )

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <h2><FaIcon name="search" /> Wiki 搜索</h2>
          <p>搜索页面、正文、人物，以及页面之间的引用关系。</p>
        </div>
        <span className={styles.pageCount}>{pages ? pages.length + ' 个页面' : '正在建立索引…'}</span>
      </header>

      <label className={styles.searchBox}>
        <FaIcon name="search" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="输入页面名称、正文、姓名缩写或拼音…"
          autoFocus
          aria-label="搜索 Wiki"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="清空搜索">
            ×
          </button>
        )}
      </label>

      <div className={styles.hint}>
        支持姓名缩写、中文姓名、拼音、旧页面路径，以及 [stu:xxx]、[usr:xxx]、[tch:xxx]、[per:xxx] 等引用写法。
      </div>

      {pages === null && !error && <p className={styles.status}>正在加载 Wiki 内容…</p>}
      {error && <p className={styles.error}>加载失败：{error}</p>}
      {pages !== null && !error && query.trim() && (
        <div className={styles.resultMeta}>找到 {results.length} 个相关页面</div>
      )}
      {pages !== null && !error && query.trim() && results.length === 0 && (
        <p className={styles.empty}>没有找到相关页面。试试姓名缩写、中文姓名或拼音。</p>
      )}
      {pages !== null && !error && !query.trim() && (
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
