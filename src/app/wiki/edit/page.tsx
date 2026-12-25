'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useSubmissionOwner } from '@/hooks/useSubmissionOwner'
import { useAutoSave, loadDraft } from '@/hooks/useAutoSave'

import { textError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import FaIcon from '@/components/FaIcon'
import WikiIconPicker from '@/components/WikiIconPicker'
import { proposedWikiIcon, proposedWikiAliasText, wikiAliasError, wikiMetadataPatch } from '@/lib/wiki-frontmatter'
import WikiAliasesEditor from '@/components/WikiAliasesEditor'
import { getSession } from '@/lib/auth'
import { fetchWikiPage, fetchUserPendingRevision, submitWikiRevision } from '@/lib/wiki-api'
import { showSuccessToast, showWarningToast } from '@/lib/toast'
import styles from '@/styles/wiki-edit.module.css'
import forumStyles from '@/styles/forum.module.css'

const MarkdownEditor = dynamic(
  () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
  { ssr: false },
)

export default function WikiEditPage() {
  const target = useSearchParams().get('slug') || ''
  return <WikiEditPageInner key={target} />
}

function WikiEditPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const slug = searchParams.get('slug') || ''

  const [session] = useState(getSession())
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [initialIcon, setInitialIcon] = useState('')
  const [iconEdit, setIconEdit] = useState<string | undefined>(undefined)
  const [initialAliases,setInitialAliases] = useState('')
  const [initialRedirects,setInitialRedirects] = useState('')
  const [aliases,setAliases] = useState('')
  const [redirects,setRedirects] = useState('')
  const [loading, setLoading] = useState(true)
  const [pendingRestore,setPendingRestore] = useState<number|null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [base, setBase] = useState<{title:string;content:string;aliases:string;redirects:string;revision:string}|null>(null)
  const draftKey = `wiki_edit_${slug}`
  const { clearDraft } = useAutoSave({key:draftKey,data:{title,content,iconEdit,aliases,redirects,revision:base?.revision},
    active:!!session && !loading && !!base && pendingRestore===null,
    enabled:!!base && (title!==base.title || content!==base.content || iconEdit!==undefined || aliases!==base.aliases || redirects!==base.redirects)})

  const { touch, revealAll, isVisible } = useValidationVisibility()
  const showTitleError = isVisible('title')
  const showContentError = isVisible('content')

  useEffect(() => {
    if (!slug) return
    let active = true
    ;(async () => {
      try {
        // 尝试从 DB 加载，fallback 到静态内容
        const [dbPage, pending] = await Promise.all([
          fetchWikiPage(slug),
          fetchUserPendingRevision(slug),
        ])
        if (!active) return
        if (dbPage) {
          setInitialIcon(proposedWikiIcon(dbPage.frontmatter, pending?.frontmatter))
          setIconEdit(undefined)
          const a = proposedWikiAliasText(dbPage.frontmatter,pending?.frontmatter,'aliases')
          const r = proposedWikiAliasText(dbPage.frontmatter,pending?.frontmatter,'redirects')
          setInitialAliases(a);setAliases(a);setInitialRedirects(r);setRedirects(r)
          const revision = String(dbPage.revision)+':'+(pending?.id ?? '')+':'+(pending?.created_at ?? '')
          setBase({title:pending?.title ?? dbPage.title,content:pending?.content ?? dbPage.content,aliases:a,redirects:r,revision})
        }
        if (pending && dbPage) {
          setPendingRestore(pending.restore_version??null)
          // 有 pending，用 pending 的内容继续编辑
          setTitle(pending.title)
          setContent(pending.content)
        } else if (dbPage) {
          setTitle(dbPage.title)
          setContent(dbPage.content)
        } else {
          setError('页面不存在')
        }
        if(dbPage && pending?.restore_version == null){
          const draft = loadDraft<{title:string;content:string;iconEdit?:string;aliases:string;redirects:string;revision:string}>(draftKey)
          if(draft){
            const revision = String(dbPage.revision)+':'+(pending?.id ?? '')+':'+(pending?.created_at ?? '')
            if(draft.revision !== revision) showWarningToast('Wiki 已有更新，已恢复本地草稿，请核对历史版本后再提交')
            setTitle(draft.title);setContent(draft.content);setIconEdit(draft.iconEdit);setAliases(draft.aliases);setRedirects(draft.redirects)
          }
        }
      } catch (e) {
        if(active)setError((e as { message?: string })?.message || '加载失败')
      } finally {
        if(active)setLoading(false)
      }
    })()
    return ()=>{active=false}
  }, [slug,draftKey])

  const captureOwner=useSubmissionOwner()
  const handleSubmit = useCallback(async () => {
    revealAll()
    if (!slug || textError(title,100,'标题') || !content.trim() || submitting) return
    const aliasError = wikiAliasError(aliases,redirects)
    if(aliasError){setError(aliasError);return}
    const ownsView=captureOwner()
    setSubmitting(true)
    setError(null)
    try {
      await submitWikiRevision(slug, title.trim(), content.trim(), wikiMetadataPatch(iconEdit, aliases === initialAliases ? undefined : aliases, redirects === initialRedirects ? undefined : redirects))
      clearDraft()
      showSuccessToast('编辑已提交审核')
      if(ownsView()) router.push(`/wiki/page?slug=${slug}`)
    } catch (e) {
      setError((e as { message?: string })?.message || '提交失败')
    } finally {
      setSubmitting(false)
    }
  }, [captureOwner, slug, title, content, iconEdit, aliases, redirects, initialAliases, initialRedirects, submitting, router, revealAll, clearDraft])

  if (!session) {
    return (
      <div className={styles.editPage}>
        <p className={styles.editLoading}>请先登录</p>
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
        <CommunityLoading />
      </div>
    )
  }

  if(pendingRestore!==null) return <div className={styles.editPage}><p>已有待审核的回退申请（恢复版本 #{pendingRestore}）。请先等待审核或撤回该申请，再继续编辑。</p><button className={forumStyles.btn} onClick={()=>router.push('/wiki/history?slug='+encodeURIComponent(slug)+'&version='+pendingRestore)}>查看回退版本</button></div>

  return (
    <div className={styles.editPage}>
      <div className={styles.editHeader}>
        <h2>
          <FaIcon name="pen" /> 编辑页面
        </h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={`${forumStyles.btn} ${forumStyles.btnOutline}`}
            onClick={() => router.push(`/wiki/page?slug=${slug}`)}
          >
            ← 返回
          </button>
          <button
            className={`${forumStyles.btn} ${forumStyles.btnPrimary}`}
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? '提交中…' : '提交审核'}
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
        <WikiAliasesEditor aliases={aliases} redirects={redirects} onAliases={setAliases} onRedirects={setRedirects} />
        <WikiIconPicker value={iconEdit ?? initialIcon} onChange={value => setIconEdit(value === initialIcon ? undefined : value)} />
        <div className={forumStyles.editorWrapper} data-field-invalid={showContentError && !content.trim()} onFocusCapture={() => touch('content')} onClick={() => touch('content')}>
          <MarkdownEditor value={content} onChange={setContent} className={forumStyles.editorNoBorder} contextUserId={null} />
        </div>
      </div>
    </div>
  )
}
