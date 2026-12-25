'use client'

import { useState } from 'react'
import Modal from '@/components/Modal'
import styles from '@/styles/modal.module.css'

interface Props {
  onChoice: (mode: 'safe' | 'js', dismiss: boolean) => void
}

/** Closing the safety prompt never authorizes execution. */
export default function JSSafetyDialog({ onChoice }: Props) {
  const [dismiss, setDismiss] = useState(false)
  return <Modal title="安全提醒" size="normal" onClose={() => onChoice('safe', false)} dismissOnBackdrop={false}
    initialFocus="[data-safe-choice]"
    footer={<>
      <button data-safe-choice type="button" className={styles.dialogBtn + ' ' + styles.dialogBtnCancel} onClick={() => onChoice('safe', dismiss)}>🔒 在安全模式下浏览</button>
      <button type="button" className={styles.dialogBtn + ' ' + styles.dialogBtnConfirm} onClick={() => onChoice('js', dismiss)}>运行交互内容</button>
    </>}>
    <p style={{ fontSize: '.9rem', lineHeight: 1.7, color: 'var(--color-text-secondary)' }}>
      此文章启用了 JavaScript 功能，可能包含动态内容。交互脚本在独立沙箱中运行，不能直接访问社区账户或主页面，仅可调用受控的文章接口。安全模式只展示源码，不执行脚本。
    </p>
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16, fontSize: '.85rem', cursor: 'pointer' }}>
      <input type="checkbox" checked={dismiss} onChange={e => setDismiss(e.target.checked)} />
      不再对此文章弹出此提示
    </label>
  </Modal>
}
