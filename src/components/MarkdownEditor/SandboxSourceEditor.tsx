'use client'

import { useRef, useState } from 'react'
import FaIcon from '@/components/FaIcon'
import type { SandboxSourceBlock } from '@/lib/sandbox-source'
import styles from '@/styles/markdown-editor.module.css'
import { ModalActions } from '@/components/Modal'
import modalStyles from '@/styles/modal.module.css'

interface Props {
  blocks: SandboxSourceBlock[]
  initialIndex: number
  onApply: (changes: { block: SandboxSourceBlock; code: string }[]) => void
  onCancel: () => void
}

export default function SandboxSourceEditor({ blocks, initialIndex, onApply, onCancel }: Props) {
  const [index, setIndex] = useState(initialIndex)
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const block = blocks[index]
  const code = drafts[index] ?? block.source
  const update = (value: string) => setDrafts(previous => ({ ...previous, [index]: value }))

  return (
    <div className={styles.sandboxSourceForm}>
      <div className={styles.sandboxSourceToolbar}>
        {blocks.length > 1 ? (
          <select aria-label="选择 Sandbox" className={styles.select} value={index} disabled={reading} onChange={e => { setIndex(Number(e.target.value)); setError('') }}>
            {blocks.map((item, i) => <option key={item.from} value={i}>Sandbox {i + 1} · 第 {item.line} 行</option>)}
          </select>
        ) : (
          <span className={styles.label}>Sandbox · 第 {block.line} 行</span>
        )}
        <input ref={fileRef} type="file" accept=".html,.htm,text/html" hidden disabled={reading} onChange={async e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setReading(true)
          setError('')
          try { update(await file.text()) }
          catch { setError('读取文件失败，原源码未修改') }
          finally { setReading(false) }
        }} />
        <button type="button" className={`${modalStyles.dialogBtn} ${modalStyles.dialogBtnCancel} ${styles.sandboxImportBtn}`} disabled={reading} onClick={() => fileRef.current?.click()}>
          <FaIcon name="file-import" /> {reading ? '导入中…' : '导入 HTML'}
        </button>
      </div>
      <textarea aria-label="源码" className={`${styles.textarea} ${styles.sandboxSourceCode}`} value={code} onChange={e => update(e.target.value)} spellCheck={false} wrap="off" />
      {error && <p role="alert" className={styles.sandboxSourceError}>{error}</p>}
      <ModalActions>
        <button type="button" className={`${modalStyles.dialogBtn} ${modalStyles.dialogBtnCancel}`} onClick={onCancel}>取消</button>
        <button type="button" className={`${modalStyles.dialogBtn} ${modalStyles.dialogBtnConfirm}`} disabled={reading} onClick={() => onApply(blocks.flatMap((item, i) => drafts[i] !== undefined && drafts[i] !== item.source ? [{ block: item, code: drafts[i] }] : []))}>应用</button>
      </ModalActions>
    </div>
  )
}
