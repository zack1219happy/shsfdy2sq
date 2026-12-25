/* ============================================
   MarkdownEditor — 对话框
   ============================================ */

'use client'

import { useState } from 'react'
import Modal from '@/components/Modal'
import DialogForm from './DialogForm'
import type { DialogRequest } from './types'
import { t } from './config'
import modalStyles from '@/styles/modal.module.css'

interface DialogProps {
  request: DialogRequest
  onFinish: (data: Record<string, string>) => void
  onClose: () => void
}

/**
 * 通用插入对话框
 *
 * - 支持 form / tab / component 三种类型（仅 form 完整实现）
 * - 遮罩/Escape 关闭
 * - 锁定 body 滚动
 */
export default function Dialog({ request, onFinish, onClose }: DialogProps) {
  const [formData, setFormData] = useState<Record<string, string>>({})

  const handleFinish = () => onFinish(formData)

  return <Modal title={request.title} onClose={onClose} size={request.size === 'wide' ? 'wide' : 'normal'}
    footer={request.type !== 'component' && <>
      <button className={modalStyles.dialogBtn + ' ' + modalStyles.dialogBtnCancel} onClick={onClose} type="button">{t('cancel')}</button>
      <button className={modalStyles.dialogBtn + ' ' + modalStyles.dialogBtnConfirm} onClick={handleFinish} type="button">{t('confirm')}</button>
    </>}>
    {request.type === 'form' && request.fields && <DialogForm fields={request.fields} onData={setFormData} />}
    {request.type === 'tab' && <p style={{ color: 'var(--color-text-muted)', padding: 20, textAlign: 'center' }}>Tab dialog type not yet implemented</p>}
    {request.type === 'component' && request.render && request.render({ onFinish, onClose })}
  </Modal>
}
