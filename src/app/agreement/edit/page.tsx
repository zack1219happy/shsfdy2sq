'use client'

import { textError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { isAdminRole } from '@/lib/permissions'
import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import FaIcon from '@/components/FaIcon'
import { getSession, tryRestoreSessionFromAuth } from '@/lib/auth'
import { fetchAgreementPage, updateAgreementPage } from '@/lib/agreement-api'
import { showWarningToast } from '@/lib/toast'
import styles from '@/styles/wiki-edit.module.css'
import forumStyles from '@/styles/forum.module.css'

const MarkdownEditor = dynamic(
  () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
  { ssr: false },
)

export default function AgreementEditPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const slug = searchParams.get('slug') || ''

  const [session, setSession] = useState(getSession())
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { touch, revealAll, isVisible } = useValidationVisibility()
  const showTitleError = isVisible('title')
  const showContentError = isVisible('content')

  const isAdmin = session && isAdminRole(session.role)

  useEffect(() => {
    tryRestoreSessionFromAuth().then(() => {
      const s = getSession()
      setSession(s)
      if (!s || !isAdminRole(s.role)) {
        setError('无权限')
        setLoading(false)
      }
    })
  }, [])

  useEffect(() => {
    if (!slug || !isAdmin) return
    ;(async () => {
      try {
        const page = await fetchAgreementPage(slug)
        if (page) {
          setTitle(page.title)
          setContent(page.content)
        } else {
          setError('页面不存在')
        }
      } catch (e) {
        setError((e as { message?: string })?.message || '加载失败')
      } finally {
        setLoading(false)
      }
    })()
  }, [slug, isAdmin])

  const handleSave = useCallback(async () => {
    revealAll()
    if (!slug || textError(title,100,'标题') || !content.trim() || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await updateAgreementPage(slug, title.trim(), content.trim())
      showWarningToast('已保存 ✅')
      router.push(`/agreement/${slug}`)
    } catch (e) {
      setError((e as { message?: string })?.message || '保存失败')
    } finally {
      setSubmitting(false)
    }
  }, [slug, title, content, submitting, router, revealAll])

  if (!session) {
    return (
      <div className={styles.editPage}>
        <p className={styles.editLoading}>请先登录</p>
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className={styles.editPage}>
        <p className={styles.editLoading}>仅管理员可编辑</p>
      </div>
    )
  }

  if (!slug) {
    return (
      <div className={styles.editPage}>
        <p className={styles.editLoading}>缺少页面标识</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className={styles.editPage}>
        <p className={styles.editLoading}>加载中…</p>
      </div>
    )
  }

  return (
    <div className={styles.editPage}>
      <div className={styles.editHeader}>
        <h2>
          <FaIcon name="pen" /> 编辑页面
        </h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={`${forumStyles.btn} ${forumStyles.btnOutline}`}
            onClick={() => router.push(`/agreement/${slug}`)}
          >
            ← 返回
          </button>
          <button
            className={`${forumStyles.btn} ${forumStyles.btnPrimary}`}
            onClick={handleSave}
            disabled={submitting}
          >
            {submitting ? '保存中…' : '保存'}
          </button>
        </div>
        <FieldError error={content.trim() ? '' : '请输入正文'} visible={showContentError} />
      </div>

      {error && <div className={styles.editError}>❌ {error}</div>}

      <div className={forumStyles.newPostForm}>
        <input
          className={forumStyles.titleInput}
          type="text"
          placeholder="页面标题"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          {...invalidField(textError(title,100,'标题'), showTitleError)}
          onFocus={() => touch('title')}
        />
        <FieldError error={textError(title,100,'标题')} visible={showTitleError} />
        <div className={forumStyles.editorWrapper} data-field-invalid={showContentError && !content.trim()} onFocusCapture={() => touch('content')} onClick={() => touch('content')}>
          <MarkdownEditor value={content} onChange={setContent} className={forumStyles.editorNoBorder} contextUserId={null} />
        </div>
      </div>
    </div>
  )
}
