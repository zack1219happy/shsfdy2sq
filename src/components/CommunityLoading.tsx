'use client'

import { useEffect, useRef } from 'react'
import { BASE_PATH } from '@/lib/constants'
import styles from '@/styles/community-loading.module.css'

type Physics = typeof import('@/lib/community-loading-physics')
type Simulation = NonNullable<ReturnType<Physics['makeBucketSimulation']>>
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

let physicsPromise: Promise<Physics> | null = null
let spritePromise: Promise<HTMLImageElement> | null = null
function loadPhysics() {
  if (!physicsPromise) {
    physicsPromise = import('@/lib/community-loading-physics').catch(cause => {
      physicsPromise = null
      throw cause
    })
  }
  return physicsPromise
}
function loadSprite() {
  if (!spritePromise) {
    spritePromise = new Promise<HTMLImageElement>((resolve,reject) => {
      const sprite = new Image()
      sprite.onload = () => resolve(sprite)
      sprite.onerror = () => reject(new Error('无法载入加载动画素材'))
      sprite.src = `${BASE_PATH}/community-loading-bucket.svg`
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
    let frame = 0, previous = 0, run = 0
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
    const advance = (now: number) => {
      if (!running || disposed || !simulation) return
      simulation.advance(previous ? (now-previous)/1000 : 0)
      previous = now
      frame = requestAnimationFrame(advance)
    }

    const lease: Lease = {
      priority: variant === 'page' ? 2 : 1,
      start: () => {
        if (disposed || motion.matches || document.hidden) return
        running = true
        const ticket = ++run
        // Defer the physics JS and sprite until a visible loader actually needs
        // them. On load failure the still illustration remains usable.
        void Promise.all([loadPhysics(),loadSprite()]).then(([physics,sprite]) => {
          if (disposed || !running || ticket !== run) return
          simulation ??= physics.makeBucketSimulation(canvas,sprite)
          if (!simulation) return
          resize()
          scene.dataset.animated = 'true'
          previous = 0
          frame = requestAnimationFrame(advance)
        }).catch(() => {
          if (ticket === run) scene.dataset.animated = 'false'
        })
      },
      stop: () => {
        running = false
        run++
        cancelAnimationFrame(frame)
        frame = 0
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
    const onResize = () => { updateEligibility(); resize() }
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
