'use client'

import CommunityTime from '@/components/CommunityTime'
import menuStyles from '@/styles/context-menu.module.css'
import { UserName } from '@/components/UserName'
import WikiContent from '@/components/WikiContent'
import type { DmMessage } from '@/lib/api/dm'
import styles from '@/styles/dm.module.css'

/** 消息时间：今天显示 HH:MM，否则 M/D HH:MM */


/** 单条私信气泡（含右键菜单入口与发送失败标记） */
export default function MessageBubble({ msg, failed, pending, deliveryError, onRetry, onRemove, showMenu }: {
    msg: DmMessage
    failed: boolean
    pending?: boolean
    deliveryError?: string
    onRetry?: () => void
    onRemove?: () => void
    showMenu?: boolean
}) {
    return (
        <div
            className={`${styles.message} ${msg.is_mine ? styles.messageMine : styles.messageOther}`}
            data-message-id={msg.id}
        >
            <span className={styles.messageAuthor}>
                <UserName username={msg.sender_username} userId={msg.sender_id} />
            </span>
            <div
                className={`${styles.bubble} ${msg.is_mine ? styles.bubbleMine : styles.bubbleOther} ${msg.recalled_at ? styles.bubbleRecalled : ''} ${failed ? styles.bubbleFailed : ''}`}
            >
                {msg.recalled_at ? (
                    <span className={styles.recalledText}>消息已撤回</span>
                ) : (
                    <WikiContent content={msg.content} contextUserId={msg.sender_id} className={styles.bubbleContent} />
                )}
            </div>
            <span className={styles.messageTime} title={deliveryError}>
                <CommunityTime value={msg.created_at} mode="message"/>
                {msg.is_mine && msg.recalled_at && ' (已撤回)'}
                {pending && ' · 发送中…'}
                {showMenu && !msg.recalled_at && <button type="button" data-menu-trigger="" aria-label="消息快捷操作" aria-haspopup="menu" className={menuStyles.trigger + " " + styles.messageMenuTrigger}>···</button>}
                {failed && <> · 发送失败 {onRetry && <button type="button" className={styles.deliveryAction} onClick={onRetry}>重试</button>}{onRemove && <button type="button" className={styles.deliveryAction} onClick={onRemove}>移除</button>}</>}
            </span>
        </div>
    )
}
