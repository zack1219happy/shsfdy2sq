'use client'

import { useCallback, useRef, useState } from 'react'
import FaIcon from '@/components/FaIcon'
import { replaceListQuery } from '@/lib/list-view'
import styles from '@/styles/forum.module.css'

/** The two slots share one focus/URL state, but may be rendered in separate rows. */
export function useListSearch(query: string, label: string, count: number, complete: boolean) {
  const [open, setOpen] = useState(false)
  const focus = useRef(false)
  const visible = open || query.length > 0
  const inputRef = useCallback((node: HTMLInputElement | null) => {
    if (node && focus.current) { focus.current = false; node.focus({ preventScroll: true }) }
  }, [])
  return {
    searchToggle: <button type="button" className={`${styles.searchToggle} ${visible ? styles.searchToggleActive : ''}`}
      aria-expanded={visible} title={label} aria-label={label}
      onClick={() => { focus.current = !visible; setOpen(!visible); if (visible) replaceListQuery({ q: null }) }}>
      <FaIcon name="search" />
    </button>,
    searchBar: visible && <div className={styles.searchBar}>
      <FaIcon name="search" className={styles.searchIcon} />
      <input className={styles.searchInput} type="text" placeholder="搜索标题、内容或作者…" value={query}
        onChange={e => replaceListQuery({ q: e.target.value })} ref={inputRef} />
      {query.trim() && <span className={styles.searchCount}>{complete ? '找到' : '已显示'} {count} 条结果</span>}
    </div>,
  }
}
