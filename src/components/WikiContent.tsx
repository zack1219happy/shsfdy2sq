'use client'

import { useEffect, useState } from 'react'
import type { WikiContentProps } from './WikiContentBody'
import { getMarkdownFeatures } from '@/lib/markdown-loading'
import { getLoaded, loadRenderer, covers, type Loaded } from './DeferredWikiContent'

/** Eager reading surfaces share the feature-specific renderer with the home feed.
 * Preserve the original body DOM, author context, sanitization and sandbox behavior.
 */
export default function WikiContent(props: WikiContentProps) {
  const features = getMarkdownFeatures(props.content)
  const [loaded, setLoaded] = useState<Loaded | undefined>(() => getLoaded(features))
  const [failure, setFailure] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const renderer = loaded && covers(loaded.features, features) ? loaded : getLoaded(features)
  useEffect(() => {
    if (renderer) return
    let active = true
    void loadRenderer(features).then(value => {
      if (active) setLoaded(value)
    }, () => { if (active) setFailure(features) })
    return () => { active = false }
  }, [features, renderer, attempt])
  if (renderer) return <renderer.Body {...props} renderMarkdownWithRegistry={renderer.renderer} />
  return failure === features
    ? <p role="alert">正文加载失败 <button type="button" onClick={() => {setFailure(null);setAttempt(n=>n+1)}}>重试</button></p>
    : <p role="status" className="deferred-markdown-status">正文加载中…</p>
}
