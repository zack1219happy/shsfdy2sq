'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { copyText } from '@/lib/clipboard'
import { errorMessage, showErrorToast, showSuccessToast } from '@/lib/toast'
import { getSessionIdentity } from '@/lib/auth'
import { useMenuSource } from '@/components/ContextMenu'
import { useTextDraft } from '@/hooks/useAutoSave'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { UserName } from '@/components/UserName'
import { type DmMessage, getConversations, getMessages, markConversationRead, recallMessage } from '@/lib/api/dm'
import { useCodeCopy } from '@/lib/useCodeCopy'
import MessageBubble from './MessageBubble'
import { useEmojiContextMenu } from '@/lib/emoji/use-emoji-context-menu'
import DmComposer from './DmComposer'
import { dmReadRevision, getDmPeer, ingestDmMessages, ingestDmRecall, rememberDmPeer, useDmOutbox } from './useDmOutbox'
import { useDmChannel } from './useDmChannel'
import styles from '@/styles/dm.module.css'

const RECALL_WINDOW_MS = 2 * 60 * 1000
const PAGE_SIZE = 50

/** 现有对话视图（?conv=xxx）：加载 + 实时 + 心跳 + 乐观发送 + 撤回 */
export default function DmChatView({
    conversationId,
    currentUserId,
}: {
    conversationId: string
    currentUserId: string
}) {
    const [sessionIdentity]=useState(getSessionIdentity)
    const [loading, setLoading] = useState(true)
    const [hasMore, setHasMore] = useState(false)
    const [loadingMore, setLoadingMore] = useState(false)
    const [loadError, setLoadError] = useState<string | null>(null)
    const restoreScroll = useRef<{ height: number; top: number } | null>(null)
    const conversationVersion = useRef(0)
    // Pagination follows server pages, never optimistic/late-arriving messages.
    const historyCursor = useRef<{created_at:string;id:string}|null>(null)
    const { text: input, setText: setInput, clearDraft } = useTextDraft(`dm:${conversationId}`, true)
    const [otherUser, setOtherUser] = useState(() => getDmPeer(currentUserId,conversationId))
    const otherUserNameRef = useRef(otherUser?.username??'')
    const recipientRef = useRef<string|null>(otherUser?.id??null)
    const bufferedMessages = useRef<DmMessage[]>([])
    const bufferedRecalls = useRef<{id:string;at:string}[]>([])
    const outbox = useDmOutbox(currentUserId, otherUser?.id)
    const { messages, displayed, ingest, recall } = outbox
    const listRef = useRef<HTMLDivElement | null>(null)
    // 右键表情：加入我的表情 / 添加整包 / 管理员解禁
    useEmojiContextMenu(listRef)

    // 加载消息与会话信息
    useEffect(() => {
        if (!conversationId) return

        let active = true
        const versionRef = conversationVersion
        versionRef.current++
        const peer=getDmPeer(currentUserId,conversationId)
        otherUserNameRef.current=peer?.username??''
        recipientRef.current=peer?.id??null

        const loadConversation = async () => {
            setLoading(true)
            setLoadingMore(false)
            setHasMore(false)
            historyCursor.current=null
            setLoadError(null)
            try {
                const readStartedAt = dmReadRevision()
                const [data, convs] = await Promise.all([getMessages(conversationId), getConversations()])
                if (!active || getSessionIdentity()!==sessionIdentity) return

                historyCursor.current=data.at(-1)??null
                setHasMore(data.length === PAGE_SIZE)
                setLoadError(null)

                const conv = convs.find((c) => c.conversation_id === conversationId)
                if (conv) {
                    recipientRef.current=conv.other_user_id
                    ingestDmMessages(currentUserId,conv.other_user_id,data,readStartedAt)
                    if(bufferedMessages.current.length) ingestDmMessages(currentUserId,conv.other_user_id,bufferedMessages.current)
                    for(const event of bufferedRecalls.current) ingestDmRecall(currentUserId,conv.other_user_id,event.id,event.at)
                    bufferedMessages.current=[]
                    bufferedRecalls.current=[]
                    const peer={id:conv.other_user_id,username:conv.other_username,name:conv.other_name}
                    rememberDmPeer(currentUserId,conversationId,peer)
                    setOtherUser(peer)
                    otherUserNameRef.current = conv.other_username || ''
                }
            } catch {
                if (active) setLoadError('加载私信失败，请重新打开会话')
            } finally {
                if (active) setLoading(false)
            }
        }

        loadConversation()
        return () => {
            active = false
            versionRef.current++
        }
    }, [conversationId, currentUserId,sessionIdentity])

    // 实时通道 + 已读 + 心跳
    const handleInsert = useCallback((msg: { id: string; sender_id: string; content: string; created_at: string; recalled_at: string | null; client_request_id?: string | null }) => {
        if(getSessionIdentity()!==sessionIdentity)return
        const row={...msg,sender_username:msg.sender_id===currentUserId?'':otherUserNameRef.current,is_mine:msg.sender_id===currentUserId}
        if(recipientRef.current) ingestDmMessages(currentUserId,recipientRef.current,[row])
        else bufferedMessages.current.push(row)
        window.dispatchEvent(new CustomEvent('dm-new-message'))
        if(msg.sender_id!==currentUserId) markConversationRead(conversationId).catch(()=>{})
    }, [currentUserId, conversationId,sessionIdentity])

    const handleUpdate = useCallback((msg: { id: string; recalled_at: string | null }) => {
        if (getSessionIdentity()===sessionIdentity && msg.recalled_at) {
            if(recipientRef.current) ingestDmRecall(currentUserId,recipientRef.current,msg.id,msg.recalled_at)
            else bufferedRecalls.current.push({id:msg.id,at:msg.recalled_at})
            window.dispatchEvent(new CustomEvent('dm-new-message'))
        }
    }, [currentUserId,sessionIdentity])

    useDmChannel(conversationId, currentUserId, { onInsert: handleInsert, onUpdate: handleUpdate })

    // 代码块复制按钮
    useCodeCopy(listRef)

    // 加载旧消息时保持阅读位置；新消息则滚到底部
    useLayoutEffect(() => {
        if (listRef.current) {
            if (restoreScroll.current) {
                listRef.current.scrollTop = restoreScroll.current.top + listRef.current.scrollHeight - restoreScroll.current.height
                restoreScroll.current = null
            } else {
                listRef.current.scrollTop = listRef.current.scrollHeight
            }
        }
    }, [messages, outbox.entries])

    const loadOlder = async () => {
        const oldest = historyCursor.current
        if (!oldest || loadingMore) return
        const version = conversationVersion.current
        setLoadingMore(true)
        setLoadError(null)
        try {
            const data = await getMessages(conversationId, PAGE_SIZE, oldest)
            if (version !== conversationVersion.current) return
            if (listRef.current && data.length) restoreScroll.current = { height: listRef.current.scrollHeight, top: listRef.current.scrollTop }
            if (data.length) { historyCursor.current=data.at(-1)!; ingest(data) }
            setHasMore(data.length === PAGE_SIZE)
        } catch {
            if (version === conversationVersion.current) setLoadError('加载更早消息失败，请重试')
        } finally {
            if (version === conversationVersion.current) setLoadingMore(false)
        }
    }

    // Sending is an append operation, not a toggle. Preserve every submitted message.
    const handleSend = (text: string): boolean => {
        if (!outbox.enqueue(text)) return false
        clearDraft()
        setInput('')
        return true
    }

    // 撤回
    const handleRecall = async (messageId: string) => {
        try {
            await recallMessage(messageId)
            recall(messageId, new Date().toISOString())
            window.dispatchEvent(new CustomEvent('dm-new-message'))
        } catch (e: unknown) {
            showErrorToast(errorMessage(e, '撤回失败'))
        }
    }

    useMenuSource(listRef, target => {
        if (target.closest('a,button,input,textarea,select') && !target.closest('[data-menu-trigger]')) return null
        const id = target.closest('[data-message-id]')?.getAttribute('data-message-id')
        const msg = displayed.find(entry => entry.message.id === id)?.message
        if (!msg || msg.recalled_at) return null
        const canRecall = msg.is_mine && !msg.id.startsWith('temp-') && Date.now() - Date.parse(msg.created_at) < RECALL_WINDOW_MS
        return [
            { label: '复制原文', action: async () => {
                try { await copyText(msg.content); showSuccessToast('已复制') }
                catch { showErrorToast('复制失败，请重试') }
            }},
            ...(canRecall ? [{ label: '撤回', action: () => handleRecall(msg.id) }] : []),
        ]
    })

    return (
        <div className={styles.chatView}>
            {/* 头部 */}
            <div className={styles.chatHeader}>
                <span className={styles.chatHeaderName}>
                    {otherUser ? <UserName username={otherUser.username} userId={otherUser.id} /> : '加载中…'}
                </span>
            </div>

            {/* 消息列表 */}
            <div ref={listRef} className={styles.messageList}>
                {loading && displayed.length===0 ? (
                    <CommunityLoading variant="compact" />
                ) : (
                    <>
                        {hasMore && <button type="button" className={styles.loadMore} disabled={loadingMore} onClick={() => void loadOlder()}>{loadingMore ? '加载中…' : '加载更早的消息'}</button>}
                        {loadError && <p className={styles.sendError}>{loadError}</p>}
                        {displayed.length === 0 ? (
                            <p className={styles.status}>开始聊天吧 👋</p>
                        ) : (
                            displayed.map(entry => (
                                <MessageBubble key={entry.key} msg={entry.message} failed={entry.delivery === 'failed'}
                                    pending={entry.delivery === 'pending'} deliveryError={entry.error} onRetry={() => outbox.retry(entry.key)}
                                    onRemove={() => outbox.remove(entry.key)} />
                            ))
                        )}
                    </>
                )}
            </div>

            {/* 输入区 */}
            <DmComposer value={input} onChange={setInput} onSubmit={handleSend} />


        </div>
    )
}
