'use client'

import { useTextDraft } from '@/hooks/useAutoSave'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { UserName } from '@/components/UserName'
import { getConversations } from '@/lib/api/dm'
import { fetchAllUsers } from '@/lib/api/users'
import type { UserInfo } from '@/types/gist'
import DmComposer from './DmComposer'
import MessageBubble from './MessageBubble'
import { rememberDmPeer, useDmOutbox } from './useDmOutbox'
import { getSession } from '@/lib/auth'
import styles from '@/styles/dm.module.css'

/** 新建对话视图（?user=xxx）：发第一条消息后跳转到会话 */
export default function NewChatView({ otherUserId }: { otherUserId: string }) {
    const router = useRouter()
    const [otherUser, setOtherUser] = useState<UserInfo | null>(null)
    const { text: input, setText: setInput, clearDraft } = useTextDraft(`dm-new:${otherUserId}`, true)
    const owner = getSession()?.userId || ''
    const outbox = useDmOutbox(owner, otherUserId)

    useEffect(() => {
        fetchAllUsers().then((users) => {
            const u = users.find((u) => u.id === otherUserId)
            if (u) setOtherUser(u)
        })
    }, [otherUserId])

    const handleSend = (text: string): boolean => {
        if (!outbox.enqueue(text)) return false
        clearDraft()
        setInput('')
        return true
    }

    // Switch to the real conversation only when doing so cannot discard another draft.
    const settled = outbox.messages.length > 0 && outbox.entries.length === 0
    useEffect(() => {
        if (!settled || input) return
        let active = true
        getConversations().then(convs => {
            const conv = convs.find(c => c.other_user_id === otherUserId)
            if (active && conv) {
                rememberDmPeer(owner,conv.conversation_id,{id:conv.other_user_id,username:conv.other_username,name:conv.other_name})
                const query = '?conv=' + encodeURIComponent(conv.conversation_id)
                router.replace('/dm' + query)
            }
        }).catch(() => { /* already sent; stay in this view */ })
        return () => { active = false }
    }, [settled, input, otherUserId, router, owner])

    return (
        <div className={styles.chatView}>
            <div className={styles.chatHeader}>
                <span className={styles.chatHeaderName}>
                    {otherUser ? <UserName username={otherUser.username} userId={otherUser.id} /> : '加载中…'}
                </span>
            </div>

            <div className={styles.messageList}>
                {outbox.displayed.length ? outbox.displayed.map(entry => (
                    <MessageBubble key={entry.key} msg={entry.message} pending={entry.delivery === 'pending'}
                        failed={entry.delivery === 'failed'} deliveryError={entry.error} onRetry={() => outbox.retry(entry.key)} onRemove={() => outbox.remove(entry.key)} />
                )) : <p className={styles.status}>发送第一条消息给对方 👋</p>}
            </div>

            <DmComposer value={input} onChange={setInput} onSubmit={handleSend} />
        </div>
    )
}
