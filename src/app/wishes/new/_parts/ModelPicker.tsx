'use client'

import { useState } from 'react'
import type { ModelOption } from './constants'
import styles from '@/styles/wishes.module.css'

/** AI 模型下拉选择（桌面端展开卡片式） */
export default function ModelPicker({ value, options, onChange, loading }: {
    value: string
    options: ModelOption[]
    loading: boolean
    onChange: (v: string) => void
}) {
    const [open, setOpen] = useState(false)
    const selected = options.find((m) => m.value === value)

    return (
        <div className={styles.modelPicker}>
            <button
                type="button"
                className={styles.modelTrigger}
                disabled={!selected}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <span>
                    <span className={styles.modelTriggerEmoji}>{selected?.emoji}</span>
                    {selected?.label ?? (loading ? '正在加载模型…' : '暂无可用模型')}
                </span>
                <span className={`${styles.modelChevron} ${open ? styles.modelChevronOpen : ''}`}>▾</span>
            </button>

            {open && (
                <div className={styles.modelDropdown}>
                    {options.map((m) => (
                        <button
                            key={m.value}
                            type="button"
                            className={`${styles.modelOption} ${value === m.value ? styles.modelOptionActive : ''}`}
                            onClick={() => { onChange(m.value); setOpen(false) }}
                        >
                            <span className={styles.modelOptionHeader}>
                                <span className={styles.modelEmoji}>{m.emoji}</span>
                                <strong>{m.label}</strong>
                            </span>
                            <span className={styles.modelDesc}>{m.desc}</span>
                            {m.costNote && (
                                <span className={styles.modelCostNote}>{m.costNote}</span>
                            )}
                            {value === m.value && (
                                <span className={styles.modelCheck}>✓</span>
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}
