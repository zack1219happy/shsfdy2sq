'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import FaIcon from '@/components/FaIcon'
import { faBellSlash, faLock, faArrowRight } from '@fortawesome/free-solid-svg-icons'
import WikiWatchSelect from '@/components/WikiWatchSelect'
import { WikiActivityFooter, WikiActivityHeader, WikiActivityRefresh } from '@/components/WikiActivityPanel'
import { fetchSubscriptions, type WikiSubscription, type WatchMode } from '@/lib/wiki-collaboration'
import { getSession } from '@/lib/auth'
import styles from '@/styles/wiki-activity.module.css'

const PAGE_SIZE = 50

export default function Page() {
  const [session] = useState(getSession)
  const [rows, setRows] = useState<WikiSubscription[]>([])
  const [preview, setPreview] = useState<Record<string, WatchMode>>({})
  const modeOf = (row: WikiSubscription) => preview[row.page_id] ?? row.mode
  const previewMode = (id: string, mode: WatchMode | null) => setPreview(previous => {
    const next = { ...previous }
    if (mode === null) delete next[id]
    else next[id] = mode
    return next
  })
  const [cursor, setCursor] = useState<string | null>(null)
  const [more, setMore] = useState(true)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [failedCursor, setFailedCursor] = useState<string | null>(null)
  const request = useRef({ id: 0, loading: false })

  const load = useCallback(async (after: string | null, initial = false) => {
    const tracker = request.current
    if (tracker.loading && !initial) return
    const id = ++tracker.id
    tracker.loading = true
    try {
      const batch = await fetchSubscriptions(null, after, PAGE_SIZE)
      if (id !== tracker.id) return
      setRows(previous => after ? [...new Map([...previous, ...batch].map(row => [row.page_id, row])).values()] : batch)
      setCursor(batch.at(-1)?.page_id ?? after)
      setMore(batch.length === PAGE_SIZE)
    } catch (cause) {
      if (id === tracker.id) {
        setError(cause instanceof Error ? cause.message : '加载失败')
        setFailedCursor(after)
      }
    } finally {
      if (id === tracker.id) { tracker.loading = false; setBusy(false) }
    }
  }, [])

  const startLoad = (after: string | null) => {
    if (request.current.loading) return
    setBusy(true)
    setError('')
    void load(after)
  }

  useEffect(() => {
    if (!session) return
    const tracker = request.current
    let active = true
    void Promise.resolve().then(() => { if (active) return load(null, true) })
    return () => { active = false; tracker.id++; tracker.loading = false }
  }, [session, load])

  const changeMode = (id: string, mode: WatchMode) => {
    setRows(previous => mode === 'none'
      ? previous.filter(row => row.page_id !== id)
      : previous.map(row => row.page_id === id ? { ...row, mode } : row))
  }

  return <main className={styles.page}>
    <WikiActivityHeader title="我的 Wiki 订阅" icon="bell" description="关注感兴趣的页面，按需接收 Wiki 更新通知。"
      action={session && <WikiActivityRefresh busy={busy} onClick={() => startLoad(null)} />} />
    {!session ? <div className={styles.empty}><FaIcon name={faLock} /><strong>请先登录</strong><p>登录后即可管理自己的 Wiki 订阅。</p></div> : <>
      <section className={styles.summary} aria-label="订阅概览">
        <div className={styles.summaryItem}><span>{more ? '已加载订阅' : '已订阅页面'}</span><strong>{(busy || error) && !rows.length ? '—' : rows.length}</strong></div>
        <div className={styles.summaryItem}><span><FaIcon name="bell" /> 全部更新</span><strong>{(busy || error) && !rows.length ? '—' : rows.filter(row => modeOf(row) === 'all').length}</strong></div>
        <div className={styles.summaryItem}><span><FaIcon name="star" /> 重要更新</span><strong>{(busy || error) && !rows.length ? '—' : rows.filter(row => modeOf(row) === 'important').length}</strong></div>
      </section>
      <section className={styles.section} aria-label="订阅列表">
        <div className={styles.sectionHeader}><h3>关注的页面</h3><span>点击铃铛调整通知方式</span></div>
        <div className={styles.panel}>
          {rows.length > 0 && <div className={styles.tableHeader}><span>页面</span><span>通知设置</span></div>}
          <ul className={styles.subscriptionList}>
            {rows.map(row => <li className={styles.subscriptionRow} key={row.page_id}>
              <Link className={styles.pageLink} href={row.slug === 'home' ? '/wiki' : '/wiki/page?slug=' + encodeURIComponent(row.slug)}>
                <span className={styles.documentIcon}><FaIcon name="file-lines" /></span>
                <span className={styles.pageInfo}><strong>{row.title}</strong><small>{row.slug === 'home' ? 'Wiki 首页' : row.slug.split('/').join(' / ')}</small></span>
              </Link>
              <div className={styles.modeCell}>
                <span className={styles.modeLabel}>{modeOf(row) === 'all' ? '全部更新' : modeOf(row) === 'important' ? '重要更新' : '未订阅'}</span>
                <WikiWatchSelect slug={row.slug} initialMode={row.mode} onPreview={mode => previewMode(row.page_id, mode)} onChanged={mode => changeMode(row.page_id, mode)} />
              </div>
            </li>)}
          </ul>
          <WikiActivityFooter busy={busy} error={error} more={more} count={rows.length}
            empty={more ? <><p>当前暂无已加载的订阅。</p><button className={styles.control} onClick={() => startLoad(cursor)}>加载更多</button></> : <><FaIcon name={faBellSlash} /><strong>尚未订阅任何页面</strong><p>在任意 Wiki 页面点击铃铛，即可关注它的更新。</p><Link href="/wiki/search">浏览 Wiki 页面 <FaIcon name={faArrowRight} /></Link></>}
            onMore={() => startLoad(cursor)} onRetry={() => startLoad(failedCursor)} />
        </div>
      </section>
    </>}
  </main>
}
