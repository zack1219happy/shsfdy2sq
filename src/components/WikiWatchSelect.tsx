'use client'

import { useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBell, faBellSlash, faCheck, faSpinner, faStar } from '@fortawesome/free-solid-svg-icons'
import { fetchSubscriptions, setSubscription, type WatchMode } from '@/lib/wiki-collaboration'
import { showWarningToast } from '@/lib/toast'
import styles from '@/styles/wiki-collaboration.module.css'
import editStyles from '@/styles/wiki-edit.module.css'

const options = [
  { mode: 'none', label: '未订阅', icon: faBellSlash },
  { mode: 'all', label: '全部更新', icon: faBell },
  { mode: 'important', label: '重要更新', icon: faBell },
] as const

export default function WikiWatchSelect({ slug, initialMode, onChanged }: { slug: string; initialMode?: WatchMode; onChanged?: (mode: WatchMode) => void }) {
  const [fetchedMode, setMode] = useState<WatchMode | null>(initialMode ?? null)
  const mode = initialMode ?? fetchedMode
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let alive = true
    if (initialMode !== undefined) return
    fetchSubscriptions(slug, null, 1)
      .then(rows => { if (alive) setMode(rows[0]?.mode ?? 'none') })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : '加载订阅失败') })
    return () => { alive = false }
  }, [slug, initialMode, retry])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const change = async (next: WatchMode) => {
    setOpen(false)
    trigger.current?.focus()
    if (next === mode) return
    setBusy(true)
    setError('')
    try {
      const saved = await setSubscription(slug, next)
      setMode(saved)
      onChanged?.(saved)
      showWarningToast(saved === 'none' ? '已取消订阅' : '订阅已更新')
    } catch (e) {
      const message = e instanceof Error ? e.message : '更新订阅失败'
      setError(message)
      showWarningToast(message)
    } finally { setBusy(false) }
  }

  const label = mode === null ? (error ? '订阅加载失败，点击重试' : '订阅加载中') : options.find(option => option.mode === mode)?.label
  return (
    <div ref={root} className={styles.watch} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }} onKeyDown={e => {
      if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); trigger.current?.focus() }
    }}>
      <button ref={trigger} type="button" className={`${editStyles.editBtn} ${styles.watchTrigger}`} aria-label="Wiki 页面订阅" aria-expanded={open} data-mode={mode ?? 'loading'} title={label} disabled={busy || (mode === null && !error)} onClick={() => {
        if (mode === null) { setError(''); setRetry(n => n + 1); return }
        setOpen(v => !v)
      }}>
        <FontAwesomeIcon icon={busy || (mode === null && !error) ? faSpinner : mode === 'none' ? faBellSlash : faBell} spin={busy || (mode === null && !error)} />
        {mode === 'important' && !busy && <FontAwesomeIcon icon={faStar} className={styles.watchStar} />}
      </button>
      {open && <div className={styles.watchMenu} role="group" aria-label="订阅方式">
        {options.map(option => <button key={option.mode} type="button" className={styles.watchOption} aria-pressed={mode === option.mode} onClick={() => void change(option.mode)}>
          <FontAwesomeIcon icon={option.icon} fixedWidth />
          <span>{option.label}</span>
          {mode === option.mode && <FontAwesomeIcon icon={faCheck} className={styles.watchCheck} />}
        </button>)}
      </div>}
      {error && <span role="alert" className={styles.watchError}>{error}</span>}
    </div>
  )
}
