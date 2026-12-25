'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import FaIcon from '@/components/FaIcon'
import { replaceListQuery } from '@/lib/list-view'
import styles from '@/styles/forum.module.css'

/** The two slots share one focus/URL state, but may be rendered in separate rows. */
export function useListSearch(query: string, label: string, count: number, complete: boolean, pending = false) {
  const [open, setOpen] = useState(false)
  const focus = useRef(false)
  const input = useRef<HTMLInputElement|null>(null)
  const composing = useRef(false)
  const visible = open || query.length > 0
  const inputRef = useCallback((node: HTMLInputElement | null) => {
    input.current=node
    if (node && focus.current) { focus.current = false; node.focus({ preventScroll: true }) }
  }, [])
  useEffect(()=>{
    const node=input.current
    // The router may render an older query while the IME owns the field.
    if (!node || composing.current || (new URL(window.location.href).searchParams.get('q')??'')!==query) return
    if(node.value!==query) node.value=query
  },[query,visible])
  return {
    searchToggle: <button type="button" className={`${styles.searchToggle} ${visible ? styles.searchToggleActive : ''}`}
      aria-expanded={visible} title={label} aria-label={label}
      onClick={() => { focus.current = !visible; setOpen(!visible); if (visible) { composing.current=false; replaceListQuery({ q: null }) } }}>
      <FaIcon name="search" />
    </button>,
    searchBar: visible && <div className={styles.searchBar}>
      <FaIcon name="search" className={styles.searchIcon} />
      <input className={styles.searchInput} type="text" placeholder="搜索标题、内容或作者…" defaultValue={query}
        onCompositionStart={()=>{composing.current=true}}
        onCompositionEnd={e=>{composing.current=false;replaceListQuery({q:e.currentTarget.value})}}
        onChange={e=>{if(!composing.current && !(e.nativeEvent as InputEvent).isComposing)replaceListQuery({q:e.currentTarget.value})}} ref={inputRef} />
      {query.trim() && !pending && <span className={styles.searchCount}>{complete ? '找到' : '已显示'} {count} 条结果</span>}
    </div>,
  }
}
