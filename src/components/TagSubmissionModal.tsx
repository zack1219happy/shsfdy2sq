'use client'

import { textError, integerError, invalidField } from '@/lib/form-validation'
import { showSuccessToast } from '@/lib/toast'
import Modal, { ModalActions } from '@/components/Modal'
import modalStyles from '@/styles/modal.module.css'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { useCallback, useState } from 'react'
import { useAutoSave, loadDraft } from '@/hooks/useAutoSave'
import type { TagSubmission } from '@/types/gist'
import { submitTagSubmission } from '@/lib/api/shop'
import { tagStyle } from '@/lib/tag-style'

/**
 * TagSubmissionModal — 标签投稿弹窗
 *
 * 用户输入标签文字（≤7 字，中文算 1）、价格、颜色后提交，进入待审核。
 * 颜色不做 CSS 配置器，提供外链 https://cssgradient.io/ 引导生成。
 */
export default function TagSubmissionModal({ onClose, initial, onSubmitted }: { onClose: () => void; initial?: TagSubmission; onSubmitted?: () => void }) {
  const draftKey = 'tag_submission:' + (initial?.id ?? 'new')
  const [draft] = useState(() => loadDraft<{value:string;price:string;tagColor:string}>(draftKey))
  const [value, setValue] = useState(draft?.value ?? initial?.value ?? '')
  const [price, setPrice] = useState(draft?.price ?? (initial ? String(initial.price) : ''))
  const [tagColor, setTagColor] = useState(draft?.tagColor ?? initial?.tag_color ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const { clearDraft } = useAutoSave({key:draftKey,data:{value,price,tagColor},enabled:!!(value || price || tagColor),active:!done})

  const valueError=textError(value,7,'标签文字')
  const priceError=integerError(price,1)
  const { touch, revealAll, isVisible } = useValidationVisibility()
  const showValueError = isVisible('value')
  const showPriceError = isVisible('price')
  const handleSubmit = useCallback(async () => {
    revealAll()
    if (submitting || valueError || priceError) return
    setError(null)
    const trimmed = value.trim()
    if (!trimmed) {
      setError('请输入标签文字')
      return
    }
    // 中文算 1 个字符，直接统计字符数即可（≤7）
    if (Array.from(trimmed).length > 7) {
      setError('标签最多 7 个字')
      return
    }
    const priceNum = Number(price)
    if (!priceNum || priceNum <= 0 || !Number.isInteger(priceNum)) {
      setError('请输入正整数价格')
      return
    }
    setSubmitting(true)
    try {
      const res = await submitTagSubmission(trimmed, tagColor.trim() || null, priceNum)
      if (!res.success) {
        setError(res.message)
        setSubmitting(false)
        return
      }
      const cleared = clearDraft()
      if (cleared) setDone(true)
      else showSuccessToast('投稿已提交，后续修改已保留')
      setSubmitting(false)
      onSubmitted?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败')
      setSubmitting(false)
    }
  }, [value, price, tagColor, submitting, valueError, priceError, revealAll, clearDraft, onSubmitted])

  return (
    <Modal title={initial ? '修改后重新投稿' : '投稿新标签'} onClose={onClose} busy={submitting} size="normal">
        {done ? (
          <div style={{ padding: '12px 0', textAlign: 'center' }}>
            <p style={{ fontSize: '1.1rem', margin: '0 0 8px' }}>🎉 投稿成功</p>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', margin: 0 }}>
              已进入待审核，审核通过后就能在商城购买了。
            </p>
            <button
              className={`${modalStyles.dialogBtn} ${modalStyles.dialogBtnConfirm}`}
              style={{ marginTop: 16 }}
              onClick={onClose}
            >
              完成
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* 标签文字 */}
            <div>
              <label style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>
                标签文字（最多 7 个字）
              </label>
              <input
                type="text"
                value={value}
                {...invalidField(valueError, showValueError)}
                onChange={(e) => setValue(e.target.value)}
                onFocus={() => touch('value')}
                placeholder="例如：常年睡不醒"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '8px 12px',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--border-radius)',
                  fontSize: '0.9rem',
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  outline: 'none',
                }}
              />
              <FieldError error={valueError} visible={showValueError} />
            </div>

            {/* 价格 */}
            <div>
              <label style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>
                价格（积分）
              </label>
              <input
                type="text"
                inputMode="numeric"
                {...invalidField(priceError, showPriceError)}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                onFocus={() => touch('price')}
                placeholder="例如：200"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '8px 12px',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--border-radius)',
                  fontSize: '0.9rem',
                  background: 'var(--color-bg)',
                  color: 'var(--color-text)',
                  outline: 'none',
                }}
              />
              <FieldError error={priceError} visible={showPriceError} />
            </div>

            {/* 颜色 */}
            <div>
              <label style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>
                颜色（可选）
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={tagColor}
                  onChange={(e) => setTagColor(e.target.value)}
                  placeholder="颜色值，如 #ff69b4 或渐变"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    boxSizing: 'border-box',
                    padding: '8px 12px',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--border-radius)',
                    fontSize: '0.9rem',
                    background: 'var(--color-bg)',
                    color: 'var(--color-text)',
                    outline: 'none',
                  }}
                />
                <span
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 'var(--border-radius)',
                    border: '1px solid var(--color-border)',
                    background: tagStyle(tagColor)?.background ?? tagStyle(tagColor)?.color ?? '#eee',
                    flexShrink: 0,
                  }}
                />
              </div>
              <a
                href="https://cssgradient.io/"
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'inline-block', marginTop: 6, fontSize: '0.8rem', color: 'var(--color-primary)' }}
              >
                用 cssgradient.io 生成渐变色 →
              </a>
            </div>

            {error && (
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#dc2626' }}>❌ {error}</p>
            )}

            <ModalActions>
              <button className={`${modalStyles.dialogBtn} ${modalStyles.dialogBtnCancel}`} onClick={onClose} disabled={submitting}>
                取消
              </button>
              <button className={`${modalStyles.dialogBtn} ${modalStyles.dialogBtnConfirm}`} onClick={handleSubmit} disabled={submitting}>
                {submitting ? '提交中…' : '提交审核'}
              </button>
            </ModalActions>
          </div>
        )}
    </Modal>
  )
}
