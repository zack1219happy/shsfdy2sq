'use client'

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import FaIcon from '@/components/FaIcon'
import { faClockRotateLeft, faFilter, faArrowUpRightFromSquare, faLock } from '@fortawesome/free-solid-svg-icons'
import { UserName } from '@/components/UserName'
import { WikiActivityFooter, WikiActivityHeader, WikiActivityRefresh } from '@/components/WikiActivityPanel'
import { fetchRecentChanges, wikiHistoryHref, VERSION_LABELS, type WikiVersionSummary } from '@/lib/wiki-collaboration'
import { getSession } from '@/lib/auth'
import { isOfflinePresentation } from '@/lib/offline'
import styles from '@/styles/wiki-activity.module.css'

const PAGE_SIZE = 30
const kindIcons = { baseline: 'file-lines', create: 'plus', edit: 'pen', rollback: faClockRotateLeft } as const
const dateLabel = (date: string) => new Date(date).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })

export default function Page() {
  return <Suspense fallback={<p className={styles.status}>加载中…</p>}><ChangesRoute /></Suspense>
}

function ChangesRoute() {
  const author = useSearchParams().get('author')
  return <Changes key={author ?? ''} author={author} />
}

function Changes({ author }: { author: string | null }) {
  const [session] = useState(getSession)
  const canRead = !!session || isOfflinePresentation()
  const [kind, setKind] = useState('')
  const [rows, setRows] = useState<WikiVersionSummary[]>([])
  const [busy, setBusy] = useState(true)
  const [more, setMore] = useState(true)
  const [error, setError] = useState('')
  const [failedCursor, setFailedCursor] = useState<WikiVersionSummary | null>(null)
  const request = useRef({ id: 0, loading: false })

  const load = useCallback(async (cursor: WikiVersionSummary | null, initial = false) => {
    const tracker = request.current
    if (tracker.loading && !initial) return
    const id = ++tracker.id
    tracker.loading = true
    try {
      const batch = await fetchRecentChanges(cursor, kind || null, author, PAGE_SIZE)
      if (id !== tracker.id) return
      setRows(previous => cursor ? [...new Map([...previous, ...batch].map(row => [row.page_id + ':' + row.revision, row])).values()] : batch)
      setMore(batch.length === PAGE_SIZE)
    } catch (cause) {
      if (id === tracker.id) { setError(cause instanceof Error ? cause.message : '加载失败'); setFailedCursor(cursor) }
    } finally {
      if (id === tracker.id) { tracker.loading = false; setBusy(false) }
    }
  }, [kind, author])

  const startLoad = (cursor: WikiVersionSummary | null) => {
    if (request.current.loading) return
    setBusy(true)
    setError('')
    void load(cursor)
  }

  useEffect(() => {
    if (!canRead) return
    const tracker = request.current
    let active = true
    void Promise.resolve().then(() => { if (active) return load(null, true) })
    return () => { active = false; tracker.id++; tracker.loading = false }
  }, [canRead, load])

  const groups: { date: string; rows: WikiVersionSummary[] }[] = []
  for (const row of rows) {
    const date = dateLabel(row.published_at)
    const last = groups.at(-1)
    if (last?.date === date) last.rows.push(row)
    else groups.push({ date, rows: [row] })
  }

  return <main className={styles.page}>
    <WikiActivityHeader title={author ? 'Wiki 贡献记录' : '最近更改'} icon={faClockRotateLeft}
      description={author ? '查看该用户已经发布的 Wiki 编辑记录。' : '追踪 Wiki 的正式版本更新，了解页面如何变化。'}
      action={canRead && <WikiActivityRefresh busy={busy} onClick={() => startLoad(null)} />} />
    {!canRead ? <div className={styles.empty}><FaIcon name={faLock} /><strong>请登录后查看最近更改。</strong></div> : <>
      <div className={styles.changesToolbar}>
        <div className={styles.sectionHeading}><h3>更新记录</h3>{rows.length > 0 && <span>已加载 {rows.length} 条</span>}</div>
        <label className={styles.filter}><FaIcon name={faFilter} /><span>类型</span>
          <select aria-label="类型" value={kind} disabled={busy} onChange={event => {
            setBusy(true); setError(''); setRows([]); setKind(event.target.value)
          }}><option value="">全部</option><option value="create">新建</option><option value="edit">修改</option><option value="rollback">回退</option></select>
        </label>
      </div>
      <div className={styles.activityGroups}>
        {groups.map((group, index) => <section className={styles.activityGroup} key={group.date + ':' + index}>
          <h3 className={styles.dateHeading}><FaIcon name="calendar-days" /> {group.date}<span>{group.rows.length} 条</span></h3>
          <ol className={styles.panel + ' ' + styles.activityList}>
            {group.rows.map(row => <li className={styles.activityRow} key={row.page_id + ':' + row.revision}>
              <span className={styles.eventIcon} data-kind={row.kind}><FaIcon name={kindIcons[row.kind]} /></span>
              <div className={styles.eventMain}>
                <div className={styles.eventTitle}><Link href={wikiHistoryHref(row.slug, row.revision)}>{row.title}</Link><span className={styles.kindLabel} data-kind={row.kind}>{VERSION_LABELS[row.kind]}</span><span className={styles.revision}>#{row.revision}</span></div>
                {row.reason && <p className={styles.reason}>{row.reason}</p>}
                <div className={styles.eventMeta}><time dateTime={row.published_at}>{new Date(row.published_at).toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit', hour12: false})}</time><span>{row.author_id ? <UserName userId={row.author_id} username={row.author_username ?? '用户'} /> : '系统'}</span>{row.reviewer_id && <span>审核 <UserName userId={row.reviewer_id} username={row.reviewer_username ?? '管理员'} /></span>}</div>
              </div>
              <Link className={styles.openPage} href={row.slug === 'home' ? '/wiki' : '/wiki/page?slug=' + encodeURIComponent(row.slug)} title="查看页面"><span>页面</span><FaIcon name={faArrowUpRightFromSquare} /></Link>
            </li>)}
          </ol>
        </section>)}
      </div>
      <WikiActivityFooter busy={busy} error={error} more={more} count={rows.length} endText="已显示全部更改"
        empty={<><FaIcon name={faClockRotateLeft} /><strong>暂无新的正式更改</strong><p>{kind ? '试试切换到全部类型。' : '新的 Wiki 版本发布后会出现在这里。'}</p></>}
        onMore={() => startLoad(rows.at(-1) ?? null)} onRetry={() => startLoad(failedCursor)} />
    </>}
  </main>
}
