'use client'

import dynamic from 'next/dynamic'
import { useRef } from 'react'
import styles from '@/styles/dm.module.css'

const MarkdownEditor = dynamic(
    () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
    { ssr: false },
)

/** 私信输入区：Ctrl+Enter 发送提示 + 编辑器 + 发送按钮（新对话/聊天共用） */
export default function DmComposer({ value, onChange, onSubmit, sending }: {
    value: string
    onChange: (v: string) => void
    onSubmit: () => void
    sending?: boolean
}) {
    const editorRoot = useRef<HTMLDivElement>(null)
    const send = () => {
        if (sending || !value.trim()) return
        onSubmit()
        // Keyboard submit retains the same view. Mouse submit returns focus to it.
        editorRoot.current?.querySelector<HTMLElement>('.cm-content')?.focus({ preventScroll: true })
    }
    return (
        <div className={styles.inputArea}>
            <div className={styles.editorWrap} ref={editorRoot}>
                <span className={styles.editorHint}>Ctrl+Enter 发送</span>
                <MarkdownEditor
                    value={value}
                    onChange={onChange}
                    config={{ preview: false, fullScreen: false, scrollSync: false }}
                    className={styles.editorInner}
                    previewClassName={styles.editorPreviewContent}
                    onSubmit={send}
                />
            </div>
            <div className={styles.inputActions}>
                <button
                    className={styles.sendBtn}
                    onClick={send}
                    disabled={sending || !value.trim()}
                >
                    {sending ? '发送中…' : '发送'}
                </button>
            </div>
        </div>
    )
}
