'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { BASE_PATH } from '@/lib/constants'
import styles from '@/styles/remember-scroll.module.css'

/** 恢复同一标签页内的阅读位置，并在用户向上滚动时提供快捷返回。 */
export default function RememberScroll({ pageKey, ready = true }: { pageKey: string; ready?: boolean }) {
  const [showTop, setShowTop] = useState(false)
  const path = usePathname()

  useEffect(() => {
    const expected = pageKey.split(':')[0] === 'home' ? '/' : `/${pageKey.split(':')[0]}`
    if (!ready || (path.replace(/\/$/, '') || '/') !== expected) return
    const key = `scroll:${pageKey}`
    let target = 0
    try { target = Number(sessionStorage.getItem(key)) || 0 } catch { /* storage unavailable */ }
    if (location.hash || new URLSearchParams(location.search).has('benben')) target = 0
    let restoring = target > 0
    let lastY = window.scrollY
    let lastLoad = 0
    let reachedAt = 0
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      if (restoring || location.pathname.replace(/\/$/, '') !== (BASE_PATH + expected).replace(/\/$/, '')) return
      try { sessionStorage.setItem(key, String(window.scrollY)) } catch { /* storage unavailable */ }
    }
    const restore = () => {
      if (!restoring) return
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      window.scrollTo({ top: Math.min(target, max), behavior: 'instant' })
      if (max >= target) {
        if (!reachedAt) reachedAt = Date.now()
        if (Date.now() - reachedAt >= 900) { restoring = false; lastY = window.scrollY }
        return
      }
      reachedAt = 0
      const more = document.querySelector<HTMLButtonElement>('[data-scroll-load-more]:not(:disabled)')
      if (more && Date.now() - lastLoad > 400) { lastLoad = Date.now(); more.click() }
    }
    const cancel = () => { if (restoring) { restoring = false; lastY = window.scrollY } }
    const onWheel = (event: WheelEvent) => {
      cancel()
      if (event.deltaY < 0 && window.scrollY > window.innerHeight) {
        setShowTop(true)
        clearTimeout(hideTimer)
        hideTimer = setTimeout(() => setShowTop(false), 5500)
      }
    }
    // A user click (including a navigation link) is an explicit interruption.
    // Save the actual position even if the restoration settling window is active.
    const onClick = (event: MouseEvent) => { if (event.isTrusted) cancel(); save() }
    const onScroll = () => {
      if (restoring) return
      const y = window.scrollY
      if (y <= window.innerHeight) {
        setShowTop(false)
        clearTimeout(hideTimer)
      } else if (y < lastY - 2) {
        setShowTop(true)
        clearTimeout(hideTimer)
        hideTimer = setTimeout(() => setShowTop(false), 5500)
      }
      lastY = y
      save()
    }
    const observer = new ResizeObserver(restore)
    observer.observe(document.body)
    const interval = window.setInterval(restore, 300)
    const timeout = window.setTimeout(() => { restoring = false }, 10000)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('touchstart', cancel, { passive: true })
    window.addEventListener('keydown', cancel)
    window.addEventListener('click', onClick, true)
    window.addEventListener('pagehide', save)
    restore()
    return () => {
      observer.disconnect()
      clearInterval(interval)
      clearTimeout(timeout)
      clearTimeout(hideTimer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchstart', cancel)
      window.removeEventListener('keydown', cancel)
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('pagehide', save)
    }
  }, [pageKey, ready, path])

  return showTop ? <button type="button" className={styles.top} aria-label="回到顶部" onClick={() => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>↑</button> : null
}
