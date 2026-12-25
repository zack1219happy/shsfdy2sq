'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { formatLongDay, formatClock } from '@/lib/datetime'
import type { ReactNode } from 'react'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { faArrowsRotate, faClockRotateLeft } from '@fortawesome/free-solid-svg-icons'
import Link from 'next/link'
import { VERSION_LABELS } from '@/lib/wiki-collaboration'
import FaIcon from '@/components/FaIcon'
import styles from '@/styles/wiki-activity.module.css'
import search from '@/styles/wiki-search.module.css'

export function WikiActivityHeader({ title, icon, description, action }: { title: string; icon: string | IconDefinition; description: string; action?: ReactNode }) {
  return <header className={styles.heading}>
    <div className={styles.headingMain}>
      <span className={styles.headingIcon}><FaIcon name={icon} /></span>
      <div><h2>{title}</h2><p>{description}</p></div>
    </div>
    {action}
  </header>
}

export function WikiActivityRefresh({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return <button type="button" className={styles.control + ' ' + styles.refresh} aria-label="刷新" disabled={busy} onClick={onClick}>
    <FaIcon name={faArrowsRotate} spin={busy} /><span>刷新</span>
  </button>
}

export function WikiActivityFooter({ busy, error, more, count, empty, onMore, onRetry }: {
  busy: boolean; error: string; more: boolean; count: number; empty: ReactNode; onMore: () => void; onRetry: () => void
}) {
  if (error) return <div className={styles.status}><p className={search.error} role="alert">{error}</p><button className={styles.control} onClick={onRetry}>重试</button></div>
  if (busy) return count === 0
    ? <CommunityLoading variant="compact" />
    : <div className={styles.status} role="status"><FaIcon name="spinner" spin /> 加载中…</div>
  if (!count) return <div className={styles.empty}>{empty}</div>
  if (!more) return null
  return <div className={styles.footer}>
    <button type="button" className={styles.control} onClick={onMore}>加载更多 <FaIcon name="chevron-down" /></button>
  </div>
}

type ActivityKind = keyof typeof VERSION_LABELS
const kindIcons = { baseline: 'file-lines', create: 'plus', edit: 'pen', rollback: faClockRotateLeft } as const

/** Lists of timestamped Wiki activity share grouping, typography, and row structure. */
export function WikiActivityGroups<T>({ rows, dateOf, keyOf, renderRow }: {
  rows: readonly T[]
  dateOf: (row: T) => string
  keyOf: (row: T) => string
  renderRow: (row: T) => ReactNode
}) {
  const groups: { date: string; rows: T[] }[] = []
  for (const row of rows) {
    const date = formatLongDay(dateOf(row))
    const last = groups.at(-1)
    if (last?.date === date) last.rows.push(row)
    else groups.push({ date, rows: [row] })
  }
  return <div className={styles.activityGroups}>
    {groups.map((group, index) => <section className={styles.activityGroup} key={group.date + ':' + index}>
      <h3 className={styles.dateHeading}><FaIcon name="calendar-days" /> {group.date}<span>{group.rows.length} 条</span></h3>
      <ol className={styles.panel + ' ' + styles.activityList}>
        {group.rows.map(row => <li className={styles.activityRow} key={keyOf(row)}>{renderRow(row)}</li>)}
      </ol>
    </section>)}
  </div>
}

export function WikiActivityEvent({ kind, title, href, detail, reason, date, meta, action }: {
  kind: ActivityKind
  title: string
  href: string
  detail?: ReactNode
  reason?: string | null
  date: string
  meta?: ReactNode
  action?: ReactNode
}) {
  return <>
    <span className={styles.eventIcon} data-kind={kind}><FaIcon name={kindIcons[kind]} /></span>
    <div className={styles.eventMain}>
      <div className={styles.eventTitle}><Link href={href}>{title}</Link><span className={styles.kindLabel} data-kind={kind}>{VERSION_LABELS[kind]}</span>{detail}</div>
      {reason && <p className={styles.reason}>{reason}</p>}
      <div className={styles.eventMeta}><time dateTime={date}>{formatClock(date)}</time>{meta}</div>
    </div>
    {action}
  </>
}
