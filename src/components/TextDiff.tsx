'use client'

import { useMemo } from 'react'
import { diffChars } from 'diff'
import { lineDiff, type DiffLine } from '@/lib/diff'
import styles from '@/styles/wiki-collaboration.module.css'

type Highlight = { value: string; changed: boolean }[]

/** Compare corresponding lines only when fewer than 10% of characters changed. */
function inlineHighlights(lines: DiffLine[]): Map<number, Highlight> {
  const highlights = new Map<number, Highlight>()
  for (let start = 0; start < lines.length;) {
    if (lines[start].type === 'same') { start++; continue }
    let end = start
    while (end < lines.length && lines[end].type !== 'same') end++
    const removed = Array.from({ length: end - start }, (_, i) => i + start).filter(i => lines[i].type === 'del')
    const added = Array.from({ length: end - start }, (_, i) => i + start).filter(i => lines[i].type === 'add')
    if (removed.length === added.length) removed.forEach((oldIndex, i) => {
      const newIndex = added[i]
      const oldText = lines[oldIndex].value, newText = lines[newIndex].value
      if (oldText.length + newText.length > 6000) return
      const parts = diffChars(oldText, newText)
      let changes = 0, deleted = 0, inserted = 0
      for (const part of parts) {
        if (part.removed) deleted += Array.from(part.value).length
        else if (part.added) inserted += Array.from(part.value).length
        else { changes += Math.max(deleted, inserted); deleted = 0; inserted = 0 }
      }
      changes += Math.max(deleted, inserted)
      if (changes / Math.max(Array.from(oldText).length, Array.from(newText).length, 1) >= .1) return
      highlights.set(oldIndex, parts.filter(p => !p.added).map(p => ({ value: p.value, changed: !!p.removed })))
      highlights.set(newIndex, parts.filter(p => !p.removed).map(p => ({ value: p.value, changed: !!p.added })))
    })
    start = end
  }
  return highlights
}

export default function TextDiff({ oldText, newText, lines: supplied }: { oldText?: string; newText?: string; lines?: DiffLine[] }) {
  const lines = useMemo(() => {
    if (supplied) return supplied
    const before = oldText ?? '', after = newText ?? ''
    if ((before.split('\n').length + 1) * (after.split('\n').length + 1) > 4000000) return null
    return lineDiff(before, after)
  }, [oldText, newText, supplied])
  const highlights = useMemo(() => lines ? inlineHighlights(lines) : new Map<number, Highlight>(), [lines])
  if (!lines) return <p>内容过长，无法显示差异。</p>
  return <div className={styles.diff} aria-label="文本差异">
    {lines.map((line, i) => <div key={i} className={styles.diffLine + ' ' + (line.type === 'add' ? styles.add : line.type === 'del' ? styles.del : '')}>
      <span className={styles.diffPrefix}>{line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}</span>
      <span>{highlights.has(i) ? highlights.get(i)!.map((part, j) => part.changed
        ? <mark key={j} className={line.type === 'add' ? styles.inlineAdd : styles.inlineDel}>{part.value}</mark>
        : <span key={j}>{part.value}</span>) : line.value || ' '}</span>
    </div>)}
  </div>
}
