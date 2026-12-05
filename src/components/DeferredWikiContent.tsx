'use client'

import { useEffect, useRef, useState } from 'react'
import type { WikiContentProps } from './WikiContentBody'
import type { renderMarkdownWithRegistry } from '@/lib/markdown'
import { getMarkdownFeatures, isLiteralMarkdownParagraph, MARKDOWN_MATH, MARKDOWN_CODE } from '@/lib/markdown-loading'

type Renderer = typeof renderMarkdownWithRegistry
type Body = typeof import('./WikiContentBody').default
type Loaded = { Body: Body; renderer: Renderer; features: number }

const ready = new Map<number, Loaded>()
const pending = new Map<number, Promise<Loaded>>()

function covers(available: number, required: number) {
  return (available & required) === required
}

function getLoaded(features: number) {
  return [...ready.values()].find(value => covers(value.features, features))
}

function loadRenderer(features: number): Promise<Loaded> {
  const loaded = getLoaded(features)
  if (loaded) return Promise.resolve(loaded)
  const inflight = [...pending.entries()].find(([mask]) => covers(mask, features))?.[1]
  if (inflight) return inflight

  const engine = features === 0
    ? import('@/lib/markdown-lite').then(mod => mod.renderMarkdownWithRegistry)
    : Promise.all([
        import('@/lib/markdown-core'),
        features & MARKDOWN_MATH ? import('@/lib/markdown-math') : null,
        features & MARKDOWN_CODE ? import('@/lib/markdown-highlight') : null,
      ]).then(([core, math, code]) =>
        core.createMarkdownRenderer({ ...math?.mathExtensions, ...code?.highlightExtensions }).renderMarkdownWithRegistry)

  const task = Promise.all([import('./WikiContentBody'), engine]).then(([body, renderer]) => {
    const result = { Body: body.default, renderer, features }
    ready.set(features, result)
    return result
  }).finally(() => { pending.delete(features) })
  pending.set(features, task)
  return task
}

/** 首页先渲染卡片及操作入口，正文接近视口时才加载共用渲染器。 */
export default function DeferredWikiContent({ holdWhileMerging = false, ...props }: WikiContentProps & { holdWhileMerging?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const features = getMarkdownFeatures(props.content)
  const rich = features !== 0
  const plain = props.format !== 'html' && !props.slug && !props.noSanitize && isLiteralMarkdownParagraph(props.content)
  const [near, setNear] = useState(false)
  const [mergeWaitExpired, setMergeWaitExpired] = useState(false)
  const hold = rich && holdWhileMerging && !mergeWaitExpired
  const [loaded, setLoaded] = useState<Loaded | undefined>(() => getLoaded(features))
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!hold) return
    const timer = setTimeout(() => setMergeWaitExpired(true), 700)
    return () => clearTimeout(timer)
  }, [hold])

  useEffect(() => {
    if (plain || hold) return
    const node = ref.current
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      const frame = requestAnimationFrame(() => setNear(true))
      return () => cancelAnimationFrame(frame)
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNear(true)
        observer.disconnect()
      }
    }, { rootMargin: rich ? '0px 0px' : '120px 0px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [plain, hold, rich])

  const renderer = loaded && covers(loaded.features, features) ? loaded : undefined
  useEffect(() => {
    if (plain || hold || !near || renderer) return
    let active = true
    void loadRenderer(features).then(result => {
      if (active) setLoaded(result)
    }, () => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [plain, hold, near, features, renderer, attempt])

  // Exact fast path for literal text. Rich content always uses the shared parser.
  if (plain) return <div data-markdown-state="ready"><div className={props.className}><div><p>{props.content}</p></div></div></div>

  const complete = near && renderer
  const lines = Math.max(1, Math.min(6, Math.ceil(props.content.length / 55), props.content.split('\n').length + 2))

  return <div ref={ref} data-markdown-state={complete ? 'ready' : failed ? 'error' : 'pending'} aria-busy={!complete && !failed}>
    {complete ? <renderer.Body {...props} renderMarkdownWithRegistry={renderer.renderer} /> : failed
      ? <p className="deferred-markdown-status">正文加载失败 <button type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>重试</button></p>
      : <p className="deferred-markdown-status" style={{ minHeight: `${lines * 1.4}em` }}>正文加载中…</p>}
  </div>
}
