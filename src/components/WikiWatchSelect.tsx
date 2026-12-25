'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBell, faBellSlash, faCheck, faSpinner, faStar } from '@fortawesome/free-solid-svg-icons'
import { fetchSubscriptions, setSubscription, type WatchMode } from '@/lib/wiki-collaboration'
import { errorMessage, showErrorToast } from '@/lib/toast'
import { sharedIntentQueue } from '@/lib/intent-queue'
import { getSession, getSessionIdentity } from '@/lib/auth'
import styles from '@/styles/wiki-collaboration.module.css'
import editStyles from '@/styles/wiki-edit.module.css'

const options = [
  { mode: 'none', label: '未订阅', icon: faBellSlash },
  { mode: 'all', label: '全部更新', icon: faBell },
  { mode: 'important', label: '重要更新', icon: faBell },
] as const

export default function WikiWatchSelect({ slug, initialMode, onChanged, onPreview }: { slug: string; initialMode?: WatchMode; onChanged?: (mode: WatchMode) => void; onPreview?: (mode: WatchMode | null) => void }) {
  const [fetchedMode, setMode] = useState<WatchMode | null>(initialMode ?? null)
  const [optimisticMode, setOptimisticMode] = useState<WatchMode | null>(null)
  const mode = optimisticMode ?? initialMode ?? fetchedMode
  const queue = sharedIntentQueue<WatchMode>('wiki-watch', getSession()?.userId,getSessionIdentity())
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const callbacks = useRef({onChanged,onPreview})
  const mutationVersion=useRef(0)
  useLayoutEffect(() => { callbacks.current = {onChanged,onPreview} }, [onChanged,onPreview])
  useEffect(() => queue.observe(slug, (desired, confirmed, pending) => {
    mutationVersion.current++
    setOptimisticMode(pending ? desired : null)
    callbacks.current.onPreview?.(pending ? desired : null)
    if (!pending) { setMode(confirmed); callbacks.current.onChanged?.(confirmed) }
  }), [queue,slug])


  useEffect(() => {
    let alive = true
    if (initialMode !== undefined || queue.pending(slug)) return
    const version=mutationVersion.current
    fetchSubscriptions(slug, null, 1)
      .then(rows => { if (alive && version===mutationVersion.current) setMode(rows[0]?.mode ?? 'none') })
      .catch(e => { if (alive && version===mutationVersion.current) setError(e instanceof Error ? e.message : '加载订阅失败') })
    return () => { alive = false }
  }, [slug, initialMode, retry, queue])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const change = (next: WatchMode) => {
    setOpen(false)
    trigger.current?.focus()
    const session = getSession()
    const owner = session?.userId
    if (mode === null || !owner) return
    setError('')
    queue.change(slug, mode, () => next, {
      canContinue: () => getSession()?.userId === owner && getSessionIdentity() === getSessionIdentity(session),
      commit: async (_from, desired) => setSubscription(slug, desired),
      read: async () => (await fetchSubscriptions(slug, null, 1))[0]?.mode ?? 'none',
      publish: () => {},
      onError: e => showErrorToast(errorMessage(e, '更新订阅失败')),
    })
  }

  const label = mode === null ? (error ? '订阅加载失败，点击重试' : '订阅加载中') : options.find(option => option.mode === mode)?.label
  return (
    <div ref={root} className={styles.watch} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }} onKeyDown={e => {
      if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); trigger.current?.focus() }
    }}>
      <button ref={trigger} type="button" className={`${editStyles.editBtn} ${styles.watchTrigger}`} aria-label="Wiki 页面订阅" aria-expanded={open} data-mode={mode ?? 'loading'} title={label} disabled={mode === null && !error} onClick={() => {
        if (mode === null) { setError(''); setRetry(n => n + 1); return }
        setOpen(v => !v)
      }}>
        <FontAwesomeIcon icon={mode === null && !error ? faSpinner : mode === 'none' ? faBellSlash : faBell} spin={mode === null && !error} />
        {mode === 'important' && <FontAwesomeIcon icon={faStar} className={styles.watchStar} />}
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
