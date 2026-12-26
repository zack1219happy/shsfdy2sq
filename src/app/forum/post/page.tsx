'use client'

import CommunityLoading from '@/components/CommunityLoading'
import CommunityTime from '@/components/CommunityTime'
import { textError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import FaIcon from '@/components/FaIcon'
import WikiContent from '@/components/WikiContent'
import { renderMarkdown } from '@/lib/markdown'
import { getSession, getSessionIdentity } from '@/lib/auth'
import { sharedIntentQueue } from '@/lib/intent-queue'
import { showErrorToast, errorMessage, confirmAction, showInfoToast } from '@/lib/toast'
import { fetchForumPost, getUserForumVote, removeForumVote, updateForumPost, voteForumPost } from '@/lib/api/forum'
import { markNotificationsReadForPage } from '@/lib/api/notifications'
import { fetchAllUsers } from '@/lib/api/users'
import CommentSection from '@/components/CommentSection'
import VisibilityBar from '@/components/VisibilityBar'
import VisibilityModal from '@/components/VisibilityModal'
import { PostDetailShell, VoteBar } from '@/components/PostDetail'
import { useReturnToPrevious } from '@/components/NavigationHistory'
import { useOptimisticVote } from '@/hooks/useOptimisticVote'
import type { ForumPost, UserInfo } from '@/types/gist'
import { UserName } from '@/components/UserName'
import { loadPinyinInitialsFromDB } from '@/lib/people'
import { useAutoSave, loadDraft } from '@/hooks/useAutoSave'
import styles from '@/styles/forum.module.css'
import {postMeta,editPostVersion,type PostMeta} from '@/lib/api/bounty'
import {fetchMyPoints} from '@/lib/api/points'
import {BountyStatus,RulesFields,PostHistory,defaultRules,rulesErrors,type Rules} from '@/components/ForumBounty'
import pd from '@/styles/post-detail.module.css'

const MarkdownEditor = dynamic(
    () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
    { ssr: false },
)

export default function ForumPostPage() {
    const target = useSearchParams().get('id') || ''
    return <ForumPostPageInner key={target} />
}

function ForumPostPageInner() {
    const searchParams = useSearchParams()
    const goBack = useReturnToPrevious('/forum')
    const postId = searchParams.get('id') || ''

    const [meta,setMeta]=useState<PostMeta|null>(null),[rules,setRules]=useState<Rules>(defaultRules),[balance,setBalance]=useState<number|null>(null),[editVersion,setEditVersion]=useState<number|null>(null)
    const [post, setPost] = useState<ForumPost | null>(null)
    const [loadedPostId, setLoadedPostId] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [editError, setEditError] = useState<string | null>(null)
    const loading = loadedPostId !== postId
    const [session, setSession] = useState<{ userId: string; username: string } | null>(null)
    const [myVote, setMyVote] = useState<'up' | 'down' | null>(null)
    const [editing, setEditing] = useState(false)
    const { touch: touchEdit, revealAll: revealEditErrors, isVisible: isEditErrorVisible } = useValidationVisibility(editing)
    const showTitleError = isEditErrorVisible('title')
    const showContentError = isEditErrorVisible('content')
    const [editTitle, setEditTitle] = useState('')
    const [editContent, setEditContent] = useState('')
    const [editExcludedIds, setEditExcludedIds] = useState<string[]>([])
    const [editAgentVisible, setEditAgentVisible] = useState(true)
    const [submitting, setSubmitting] = useState(false)
    const [allUsers, setAllUsers] = useState<UserInfo[]>([])
    const [usersLoading, setUsersLoading] = useState(true)
    const [showVisibilityModal, setShowVisibilityModal] = useState(false)

    const readPost = useCallback(async () => {
        const owner=getSession()
        const identity=getSessionIdentity(owner)
        const queue=sharedIntentQueue<'up'|'down'|null>('forum-vote',owner?.userId,identity)
        const [item,vote,metadata]=await queue.readConsistent(postId,()=>Promise.all([
            fetchForumPost(postId),owner?getUserForumVote(postId):Promise.resolve(null),postMeta(postId),
        ]),()=>getSessionIdentity()===identity)
        if(getSessionIdentity()!==identity)throw new Error('会话已变更')
        return {item,vote,owner,metadata}
    },[postId])

    /** 全量加载（首次 / 出错时用） */
    const load = useCallback(() => {
        if (!postId) return
        let active=true
        readPost().then(({item:p,vote:v,owner:s,metadata}) => {
            if(!active)return
            setError(null)
            if (!p) { setError('帖子不存在'); return }
            setPost(p)
            setMeta(metadata)
            setSession(s)
            setMyVote(v as "up" | "down" | null)
            void markNotificationsReadForPage(`forum/${postId}`)
                .then(() => window.dispatchEvent(new CustomEvent('new-notification')))
                .catch(() => {})
            fetchAllUsers().then(rows=>{if(active)setAllUsers(rows)}).catch(() => {}).finally(() => {if(active)setUsersLoading(false)})
        }).catch((e:unknown)=>{if(active)setError(e instanceof Error?e.message:'加载失败')})
          .finally(()=>{if(active)setLoadedPostId(postId)})
        return ()=>{active=false}
    }, [postId,readPost])

    /** 局部刷新：读取与同一投票队列同步。 */
    const refreshPostOnly = useCallback(async () => {
        if (!postId) return
        try {
            const {item:p,vote:v,metadata}=await readPost()
            if (p) { setPost(p); setMeta(metadata); setMyVote(v as "up" | "down" | null) }
        } catch(e) { showErrorToast(errorMessage(e,'刷新帖子失败')) }
    }, [postId,readPost])

    // 赞/踩乐观更新
    const { handleVote, displayedVote, displayedCounts } = useOptimisticVote<ForumPost>({
        scope: "forum-vote",
        item: post,
        setItem: setPost,
        myVote,
        setMyVote,
        getId: (p) => p.id,
        readCounts: (p) => ({ up: p.upvotes ?? 0, down: p.downvotes ?? 0 }),
        writeCounts: (p, c) => ({ ...p, upvotes: c.up, downvotes: c.down }),
        vote: voteForumPost,
        removeVote: removeForumVote,
        readServer: async () => {
            const [item, vote] = await Promise.all([fetchForumPost(postId), getUserForumVote(postId, true)])
            return item ? { item, vote: vote as 'up' | 'down' | null } : null
        },
    })

    useEffect(() => load(), [load])

    // 客户端初始化：加载拼音首字母
    useEffect(() => { loadPinyinInitialsFromDB() }, [])

    // 编辑模式自动保存草稿
    const editHasContent = !!post && (editTitle !== post.title || editContent !== post.content || JSON.stringify(editExcludedIds) !== JSON.stringify(post.excluded_visibility ?? []) || editAgentVisible !== (post.agent_visible ?? true)||!!meta?.bounty&&(rules.each!==String(meta.bounty.each)||rules.slots!==String(meta.bounty.slots)))
    const { clearDraft: clearEditDraft } = useAutoSave({
        key: `forum_edit_${postId}`,
        data: { title: editTitle, content: editContent, excludedUserIds: editExcludedIds, agentVisible: editAgentVisible,rules,editVersion },
        enabled: editing && editHasContent,
        active: editing,
    })

    const startEdit = () => {
        if (!post) return
        const draft = loadDraft<{title:string;content:string;excludedUserIds:string[];agentVisible?:boolean;rules?:Rules;editVersion?:number}>(`forum_edit_${postId}`)
        setEditVersion(draft?.editVersion??meta?.version??null)
        if(meta?.bounty){setRules(draft?.rules??{each:String(meta.bounty.each),slots:String(meta.bounty.slots)});const identity=getSessionIdentity();void fetchMyPoints().then(p=>{if(getSessionIdentity()===identity)setBalance(p)}).catch(()=>{})}
        setEditTitle(draft?.title ?? post.title)
        setEditContent(draft?.content ?? post.content)
        setEditExcludedIds(draft?.excludedUserIds ?? post.excluded_visibility ?? [])
        setEditAgentVisible(draft?.agentVisible ?? post.agent_visible ?? true)
        setEditError(null)
        setEditing(true)
    }

    const cancelEdit = () => {
        setEditError(null)
        setEditing(false)
        setEditTitle('')
        setEditContent('')
        setEditExcludedIds([])
    }

    const titleError = textError(editTitle,100,'标题')
    const submitEdit = async () => {
        if (!post || submitting) return
        revealEditErrors()
        if (titleError || !editContent.trim()) return
        const ruleError=meta?.bounty?rulesErrors(rules,balance,meta.bounty):null
        if(ruleError&&(ruleError.each||ruleError.slots||ruleError.balance||ruleError.debit===null))return
        setSubmitting(true)
        setEditError(null)
        try {
            const identity=getSessionIdentity()
            if(ruleError?.debit&&ruleError.debit>0&&!await confirmAction({title:'追加悬赏？',message:'将追加托管 '+ruleError.debit+' 积分。',confirmLabel:'确认追加'}))return
            if(identity!==getSessionIdentity())throw Error('账号已切换')
            if(editVersion!==null)await editPostVersion(post.id,editTitle.trim(),editContent.trim(),editExcludedIds,editAgentVisible,editVersion,meta?.bounty?Number(rules.each):null,meta?.bounty?Number(rules.slots):null)
            else await updateForumPost(post.id, editTitle.trim(), editContent.trim(), editExcludedIds, editAgentVisible)
            if(!clearEditDraft()){showInfoToast('已保存，后续改动已保留为草稿');void refreshPostOnly();return}
            setEditing(false)
            refreshPostOnly()
        } catch (e: unknown) { setEditError(e instanceof Error ? e.message : '保存失败，请重试') }
        finally { setSubmitting(false) }
    }

    const isAuthor = session && post && session.userId === post.author_id
    const editExcludedUsers = allUsers.filter((u) => editExcludedIds.includes(u.id))

    if (!postId) return <div className={styles.page}><p>缺少帖子 ID</p></div>
    if (loading) return <div className={styles.page}><CommunityLoading /></div>
    if (error) return <div className={styles.page}><p className={styles.error}>❌ {error}</p></div>
    if (!post) return <div className={styles.page}><p className={styles.error}>❌ 帖子不存在</p></div>

    return (
        <>
            <PostDetailShell
                title={editing ? (
                    <div className="validated-field"><input
                        className={styles.titleInput}
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        {...invalidField(titleError, showTitleError)}
                        onFocus={() => touchEdit('title')}
                    /><FieldError error={titleError} visible={showTitleError} /></div>
                ) : (
                    <h1 className={pd.detailTitle} dangerouslySetInnerHTML={{ __html: renderMarkdown(post.title) }} />
                )}
                actions={<>
                    {isAuthor && !editing && (
                        <button className={pd.backBtnIcon} onClick={startEdit} title="编辑帖子">
                            <FaIcon name="pen" />
                        </button>
                    )}
                    <button
                        className={pd.backBtnIcon}
                        onClick={editing ? cancelEdit : goBack}
                        title='返回'
                    >
                        <FaIcon name="chevron-left" />
                    </button>
                </>}
                meta={<>
                    <UserName username={post.author_username} userId={post.author_id} className={pd.detailAuthor} />
                    <span>发布于 <CommunityTime value={post.created_at}/></span>
                    {post.updated_at !== post.created_at && (
                        <span>编辑于 <CommunityTime value={post.updated_at}/></span>
                    )}
                    {editing && <span style={{ color: 'var(--color-primary)' }}>编辑中</span>}
                </>}
            >
                {editing ? (
                    <div className={styles.newPostForm}>
                        {editError && <p role="alert" className={styles.error}>{editError}</p>}
                        {meta?.bounty&&<RulesFields value={rules} onChange={setRules} balance={balance} bounty={meta.bounty} validation={{touch:touchEdit,isVisible:isEditErrorVisible}}/>}
                        <VisibilityBar
                            excludedUsers={editExcludedUsers}
                            onOpenModal={() => setShowVisibilityModal(true)}
                            onRemoveExclude={(userId) =>
                                setEditExcludedIds((prev) => prev.filter((id) => id !== userId))
                            }
                            agentVisible={editAgentVisible}
                            onAgentVisibleChange={setEditAgentVisible}
                        />
                        <div className={styles.editorWrapper} style={{ minHeight: '300px' }} data-field-invalid={showContentError && !editContent.trim()} onFocusCapture={() => touchEdit('content')} onClick={() => touchEdit('content')}>
                            <MarkdownEditor value={editContent} onChange={setEditContent} className={styles.editorNoBorder} />
                        </div>
                        <FieldError error={editContent.trim() ? '' : '请输入正文'} visible={showContentError} />
                        <div className={styles.formActions}>
                            <button className={`${styles.btn} ${styles.btnPrimary}`} onClick={submitEdit} disabled={submitting}>
                                {submitting ? '保存中&hellip;' : '保存'}
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className={pd.detail}>
                        <BountyStatus bounty={meta?.bounty??null}/>
                        {meta?.bounty&&<PostHistory id={postId} author={post.author_id} version={meta.version}/>}
                        <div className={pd.detailBody}>
                            <WikiContent content={post.content} className="wiki-body" contextUserId={post.author_id} />
                        </div>

                        <VoteBar
                            up={displayedCounts.up}
                            down={displayedCounts.down}
                            myVote={displayedVote}
                            onVote={handleVote}
                        />

                        <CommentSection source="forum" targetId={postId} title="评论" bountyMeta={meta} bountyOwner={post.author_id} onBountyRefresh={refreshPostOnly} />
                    </div>
                )}
            </PostDetailShell>

            {showVisibilityModal && (
                <VisibilityModal
                    allUsers={allUsers}
                    usersLoading={usersLoading}
                    excludedUserIds={editExcludedIds}
                    onToggle={(userId) =>
                        setEditExcludedIds((prev) =>
                            prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
                        )
                    }
                    onClose={() => setShowVisibilityModal(false)}
                />
            )}
        </>
    )
}
