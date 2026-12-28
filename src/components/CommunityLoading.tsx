'use client'

import { useEffect, useRef } from 'react'
import { BASE_PATH } from '@/lib/constants'
import styles from '@/styles/community-loading.module.css'
import { makeBucketSimulation } from '@/lib/community-loading-physics'

type Simulation = NonNullable<ReturnType<typeof makeBucketSimulation>>
type Variant = 'page' | 'compact' | 'static'
type Lease = { priority: number; start: () => void; stop: () => void }

// At most one physics scene runs in a document. A page-level initial state has
// priority over a compact panel; every other instance uses the same still art.
const visibleLeases = new Set<Lease>()
let activeLease: Lease | null = null
function reconcileLeases() {
  let next: Lease | null = null
  for (const candidate of visibleLeases) {
    if (!next || candidate.priority > next.priority ||
      (candidate.priority === next.priority && candidate === activeLease)) next = candidate
  }
  if (next === activeLease) return
  activeLease?.stop()
  activeLease = next
  activeLease?.start()
}

let spritePromise: Promise<HTMLImageElement> | null = null
function loadSprite() {
  if (!spritePromise) {
    spritePromise = new Promise<HTMLImageElement>((resolve, reject) => {
      const sprite = new Image()
      const finish = (error?: Error) => {
        window.clearTimeout(timer)
        sprite.onload = sprite.onerror = null
        if (error) reject(error)
        else resolve(sprite)
      }
      const timer = window.setTimeout(() => finish(new Error('加载动画素材超时')), 2500)
      sprite.onload = () => finish()
      sprite.onerror = () => finish(new Error('无法载入加载动画素材'))
      // Single canonical SVG in public/; inlined in the desktop/web build.
      // The local URL fallback is for environments that do not run Next config.
      sprite.src = process.env.NEXT_PUBLIC_COMMUNITY_BUCKET_SPRITE || `${BASE_PATH}/community-loading-bucket.svg`
    }).catch(cause => {
      spritePromise = null
      throw cause
    })
  }
  return spritePromise
}

/**
 * The surrounding request controls mount/unmount. The water is indeterminate
 * physics, never a progress indicator. Static artwork is also the SSR,
 * reduced-motion, hidden/offscreen, and concurrent-instance fallback.
 */
export default function CommunityLoading({
  label = '加载中…',
  variant = 'page',
}: {
  label?: string
  variant?: Variant
}) {
  const sceneRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const scene = sceneRef.current
    const canvas = canvasRef.current
    if (!scene || !canvas || variant === 'static') return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let intersecting = typeof IntersectionObserver === 'undefined'
    let frame = 0, previous = 0, run = 0, retry = 0, failures = 0
    let running = false, disposed = false
    let simulation: Simulation | null = null

    const resize = () => {
      if (!running || !simulation) return
      const width = scene.clientWidth
      if (width < 1) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.round(width * dpr))
      const h = Math.max(1, Math.round(width * 204 / 360 * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      simulation.draw()
    }
    // A failed image decode, transient canvas allocation, or frame error
    // must not strand the active lease on a static illustration forever.
    const recover = (ticket: number) => {
      if (!running || disposed || ticket !== run) return
      cancelAnimationFrame(frame)
      window.clearTimeout(retry)
      frame = 0
      previous = 0
      simulation = null
      scene.dataset.animated = 'false'
      const delay = Math.min(5000, 250 * 2 ** Math.min(failures++, 5))
      retry = window.setTimeout(() => { retry = 0; void initialize(ticket) }, delay)
    }
    const advance = (now: number) => {
      if (!running || disposed || !simulation) return
      try {
        simulation.advance(previous ? (now-previous)/1000 : 0)
        previous = now
        failures = 0
        frame = requestAnimationFrame(advance)
      } catch { recover(run) }
    }
    const initialize = async (ticket: number) => {
      try {
        const sprite = await loadSprite()
        if (disposed || !running || ticket !== run) return
        simulation ??= makeBucketSimulation(canvas,sprite)
        if (!simulation) { recover(ticket); return }
        resize()
        scene.dataset.animated = 'true'
        previous = 0
        frame = requestAnimationFrame(advance)
      } catch { recover(ticket) }
    }

    const lease: Lease = {
      priority: variant === 'page' ? 2 : 1,
      start: () => {
        if (disposed || motion.matches || document.hidden) return
        running = true
        failures = 0
        const ticket = ++run
        void initialize(ticket)
      },
      stop: () => {
        running = false
        run++
        cancelAnimationFrame(frame)
        window.clearTimeout(retry)
        frame = retry = 0
        previous = 0
        scene.dataset.animated = 'false'
      },
    }

    const updateEligibility = () => {
      if (disposed) return
      const eligible = intersecting && !document.hidden && !motion.matches && scene.clientWidth >= 112
      if (eligible) visibleLeases.add(lease)
      else visibleLeases.delete(lease)
      reconcileLeases()
    }
    const onResize = () => { updateEligibility(); try { resize() } catch { recover(run) } }
    const onContextLost = (event: Event) => { event.preventDefault(); recover(run) }
    const onContextRestored = () => {
      simulation = null
      if (!running || disposed) return
      window.clearTimeout(retry)
      cancelAnimationFrame(frame)
      frame = retry = 0
      void initialize(++run)
    }
    canvas.addEventListener('contextlost', onContextLost)
    canvas.addEventListener('contextrestored', onContextRestored)
    const intersection = typeof IntersectionObserver === 'undefined' ? null :
      new IntersectionObserver(entries => {
        intersecting = entries.some(e => e.isIntersecting && e.intersectionRatio >= .1)
        updateEligibility()
      },{ threshold:[0,.1] })
    intersection?.observe(scene)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    observer?.observe(scene)
    window.addEventListener('resize',onResize)
    document.addEventListener('visibilitychange',updateEligibility)
    if (typeof motion.addEventListener === 'function') motion.addEventListener('change',updateEligibility)
    else motion.addListener(updateEligibility)
    updateEligibility()

    return () => {
      disposed = true
      visibleLeases.delete(lease)
      reconcileLeases()
      lease.stop()
      intersection?.disconnect()
      observer?.disconnect()
      canvas.removeEventListener('contextlost', onContextLost)
      canvas.removeEventListener('contextrestored', onContextRestored)
      window.removeEventListener('resize',onResize)
      document.removeEventListener('visibilitychange',updateEligibility)
      if (typeof motion.removeEventListener === 'function') motion.removeEventListener('change',updateEligibility)
      else motion.removeListener(updateEligibility)
    }
  },[variant])

  return (
    <div className={`${styles.loading} ${styles[variant]}`} role="status" aria-live="polite" data-community-loading={variant}>
      <div ref={sceneRef} className={styles.scene} aria-hidden="true">
        {variant !== 'static' && <canvas ref={canvasRef} className={styles.canvas} width={360} height={204} />}
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny same-origin static illustration */}
        <img className={styles.still} src={`${BASE_PATH}/community-loading.svg`} alt="" width={360} height={204} />
      </div>
      <span>{label}</span>
    </div>
  )
}
