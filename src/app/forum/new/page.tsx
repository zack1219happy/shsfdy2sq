'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import FaIcon from '@/components/FaIcon'
import { getSession, getSessionIdentity } from '@/lib/auth'
import { checkForumDuplicate, createForumPost } from '@/lib/api/forum'
import { fetchAllUsers } from '@/lib/api/users'
import { loadPinyinInitialsFromDB } from '@/lib/people'
import VisibilityBar from '@/components/VisibilityBar'
import VisibilityModal from '@/components/VisibilityModal'
import NewPostFormShell from '@/components/NewPostFormShell'
import { useNewPostForm } from '@/hooks/useNewPostForm'
import type { UserInfo } from '@/types/gist'
import {createUploadId} from '@/lib/upload-id'
import {useSearchParams} from 'next/navigation'
import {RulesFields,defaultRules,rulesErrors,type Rules} from '@/components/ForumBounty'
import {createBounty} from '@/lib/api/bounty'
import {fetchMyPoints} from '@/lib/api/points'
import {confirmAction} from '@/lib/toast'
import {useValidationVisibility} from '@/hooks/useValidationVisibility'
import Styles from '@/styles/forum.module.css'

export default function NewPostPage() { const bounty=useSearchParams().get('bounty')==='1';return <NewPostInner key={String(bounty)} bounty={bounty}/> }
function NewPostInner({bounty}:{bounty:boolean}) {
    const [rules,setRules]=useState<Rules>(defaultRules),[balance,setBalance]=useState<number|null>(null),[requestId,setRequestId]=useState(createUploadId)
    const validation=useValidationVisibility()
    useEffect(()=>{if(!bounty)return;const identity=getSessionIdentity();let live=true;void fetchMyPoints().then(p=>{if(live&&getSessionIdentity()===identity)setBalance(p)}).catch(()=>{});return()=>{live=false}},[bounty])
    const [allUsers, setAllUsers] = useState<UserInfo[]>([])
    const [usersLoading, setUsersLoading] = useState(true)
    const [excludedUserIds, setExcludedUserIds] = useState<string[]>([])
    const [agentVisible, setAgentVisible] = useState(true)
    const [showVisibilityModal, setShowVisibilityModal] = useState(false)
    const session = getSession()

    // 加载用户列表 + 拼音首字母
    useEffect(() => {
        loadPinyinInitialsFromDB()
        fetchAllUsers()
            .then((users) => setAllUsers(users))
            .catch(() => {})
            .finally(() => setUsersLoading(false))
    }, [])

    const form = useNewPostForm({
        draftKey: bounty?'forum_new_bounty':'forum_new',
        extraDraft: { excludedUserIds, agentVisible,...(bounty?{rules,requestId}:{}) },
        onRestoreExtra: (draft) => {
            if(bounty&&draft.rules&&typeof draft.rules==='object'){const old=draft.rules as Partial<Rules>;if(typeof old.each==='string'&&typeof old.slots==='string')setRules({each:old.each,slots:old.slots})}
            if(bounty&&typeof draft.requestId==='string')setRequestId(draft.requestId)
            if (Array.isArray(draft.excludedUserIds)) setExcludedUserIds(draft.excludedUserIds as string[])
            if ('agentVisible' in draft) setAgentVisible((draft.agentVisible as boolean) ?? true)
        },
        validate:()=>{if(!bounty)return null;validation.revealAll();const e=rulesErrors(rules,balance);return e.each||e.slots||e.balance||null},
        checkDuplicate: (title, content) => checkForumDuplicate(title, content),
        publish: (title, content) =>
            bounty?(async()=>{const e=rulesErrors(rules,balance);if(e.each||e.slots||e.balance||e.debit===null)return null;const owner=getSessionIdentity();if(!await confirmAction({title:'发布悬赏？',message:'将托管 '+e.debit+' 积分。',confirmLabel:'确认发布'}))return null;if(owner!==getSessionIdentity())throw Error('账号已切换');const key=requestId;return '/forum/post?id='+await createBounty(title,content,excludedUserIds,agentVisible,Number(rules.each),Number(rules.slots),key)})():createForumPost(title, content, excludedUserIds, agentVisible).then((id) => '/forum/post?id=' + id),
        errorFallback: '发帖失败',
    })

    /** 在模态框中切换某个用户是否被排除 */
    const toggleExclude = useCallback((userId: string) => {
        setExcludedUserIds((prev) =>
            prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
        )
    }, [])

    /** 从 excludedUserIds 反查 UserInfo */
    const excludedUsers = useMemo(
        () => allUsers.filter((u) => excludedUserIds.includes(u.id)),
        [allUsers, excludedUserIds],
    )

    if (!session) {
        return (
            <div className={Styles.page}>
                <p className={Styles.error}>请先登录后再发帖</p>
            </div>
        )
    }

    return (
        <>
            <NewPostFormShell
                heading={<><FaIcon name="pen" /> {bounty?"发悬赏":"发新帖"}</>}
                backHref="/forum"
                noun="帖子"
                titlePlaceholder="帖子标题"
                title={form.title}
                onTitleChange={form.setTitle}
                content={form.content}
                onContentChange={form.setContent}
                controls={<>
                    {bounty&&<RulesFields value={rules} onChange={setRules} balance={balance} validation={validation}/>}
                    <VisibilityBar
                        excludedUsers={excludedUsers}
                        onOpenModal={() => setShowVisibilityModal(true)}
                        onRemoveExclude={(userId) =>
                            setExcludedUserIds((prev) => prev.filter((id) => id !== userId))
                        }
                        agentVisible={agentVisible}
                        onAgentVisibleChange={setAgentVisible}
                    />
                </>}
                error={form.error}
                submitting={form.submitting}
                onSubmit={form.submit}
                onValidateAttempt={bounty?validation.revealAll:undefined}
                dupWarning={form.dupWarning}
                onDismissDup={form.dismissDup}
                onForceSubmit={form.forceSubmit}
                submitLabel={bounty?"发布悬赏":"发布帖子"}
            />

            {showVisibilityModal && (
                <VisibilityModal
                    allUsers={allUsers}
                    usersLoading={usersLoading}
                    excludedUserIds={excludedUserIds}
                    onToggle={toggleExclude}
                    onClose={() => setShowVisibilityModal(false)}
                />
            )}
        </>
    )
}
