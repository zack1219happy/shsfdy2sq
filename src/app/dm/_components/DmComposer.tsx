'use client'

import dynamic from 'next/dynamic'
import { useCallback, useRef } from 'react'
import styles from '@/styles/dm.module.css'

const MarkdownEditor = dynamic(
    () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
    { ssr: false },
)

/** 私信输入区：Ctrl+Enter 发送提示 + 编辑器 + 发送按钮（新对话/聊天共用） */
export default function DmComposer({ value, onChange, onSubmit, sending }: {
    value: string
    onChange: (v: string) => void
    onSubmit: (text: string) => boolean
    sending?: boolean
}) {
    const submitRef = useRef<{ submit: () => void }>(null)
    const accept = useCallback((text: string) => {
        if (sending || !text.trim()) return false
        return onSubmit(text)
    }, [sending, onSubmit])
    const send = () => submitRef.current?.submit()
    return (
        <div className={styles.inputArea}>
            <div className={styles.editorWrap}>
                <span className={styles.editorHint}>Ctrl+Enter 发送</span>
                <MarkdownEditor
                    value={value}
                    onChange={onChange}
                    config={{ preview: false, fullScreen: false, scrollSync: false }}
                    className={styles.editorInner}
                    previewClassName={styles.editorPreviewContent}
                    onSubmit={accept}
                    submitRef={submitRef}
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
