'use client'

import type { ReactNode } from 'react'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { faArrowsRotate } from '@fortawesome/free-solid-svg-icons'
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

export function WikiActivityFooter({ busy, error, more, count, endText, empty, onMore, onRetry }: {
  busy: boolean; error: string; more: boolean; count: number; endText: string; empty: ReactNode; onMore: () => void; onRetry: () => void
}) {
  if (error) return <div className={styles.status}><p className={search.error} role="alert">{error}</p><button className={styles.control} onClick={onRetry}>重试</button></div>
  if (busy) return <div className={styles.status} role="status"><FaIcon name="spinner" spin /> 加载中…</div>
  if (!count) return <div className={styles.empty}>{empty}</div>
  return <div className={styles.footer}>
    {more ? <button type="button" className={styles.control} onClick={onMore}>加载更多 <FaIcon name="chevron-down" /></button> : <span role="status">{endText}</span>}
  </div>
}
