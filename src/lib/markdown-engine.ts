'use client'
import type { createMarkdownRenderer } from './markdown-core'
import { MARKDOWN_MATH, MARKDOWN_CODE } from './markdown-loading'
export type MarkdownEngine = ReturnType<typeof createMarkdownRenderer>
const ready = new Map<number, MarkdownEngine>()
const pending = new Map<number, Promise<MarkdownEngine>>()
export function getMarkdownEngine(features: number) {
  for (const [mask, engine] of ready) if ((mask & features) === features) return engine
}
export function loadMarkdownEngine(features: number): Promise<MarkdownEngine> {
  const existing = getMarkdownEngine(features)
  if (existing) return Promise.resolve(existing)
  const inflight = [...pending].find(([mask]) => (mask & features) === features)?.[1]
  if (inflight) return inflight
  const task = Promise.all([
    import('./markdown-core'),
    features & MARKDOWN_MATH ? import('./markdown-math') : null,
    features & MARKDOWN_CODE ? import('./markdown-highlight') : null,
  ]).then(([core, math, code]) => {
    const engine = core.createMarkdownRenderer({ ...math?.mathExtensions, ...code?.highlightExtensions })
    ready.set(features, engine)
    return engine
  }).finally(() => pending.delete(features))
  pending.set(features, task)
  return task
}
