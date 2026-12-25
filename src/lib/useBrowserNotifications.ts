'use client'

import { useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { BASE_PATH } from '@/lib/constants'
import { fetchNotificationById, type Notification as NotificationRow } from '@/lib/api/notifications'
import { getSessionIdentity } from '@/lib/auth'
import { setInboxRealtimeStatus } from '@/lib/inbox-realtime'
import { formatNotificationSummary, getNotificationTarget, getModerationNotificationHref, isModerationNotificationType } from '@/lib/notification-text'

/**
 * 通知类型 → 通知标题映射
 */
type DesktopBridge = { isElectron: boolean; showNotification?: (payload: { title: string; body: string; href: string }) => Promise<boolean> }
export function desktopBridge() {
  return typeof window === 'undefined' ? undefined : (window as Window & { electronAPI?: DesktopBridge }).electronAPI
}
function notificationHref(n: NotificationRow): string {
  if (isModerationNotificationType(n.type)) return getModerationNotificationHref(n.type, n.page, BASE_PATH, Date.now()) || `${BASE_PATH}/notice`
  const target = getNotificationTarget(n.page)
  const key = encodeURIComponent(target?.key || n.page || '')
  const comment = n.comment_id ? `&comment=${encodeURIComponent(n.comment_id)}` : ''
  const routes = { forum: `/forum/post?id=${key}`, plaza: `/plaza/post?slug=${key}`, wish: `/wishes/post?id=${key}`, user: `/user/mypage?user=${key}`, wiki: `/wiki/page?slug=${key}`, dm: `/dm?conv=${key}`, agreement: `/agreement/${key}`, emoji: '/user/emoji' }
  if (n.type === 'tag_review_result') return `${BASE_PATH}/user/shop`
  if (n.page?.startsWith('benben/')) return `${BASE_PATH}/?benben=${encodeURIComponent(n.page.slice(7))}`
  return `${BASE_PATH}${target ? routes[target.kind] + (['forum','plaza','wish','user','wiki'].includes(target.kind) ? comment : '') : '/notice'}`
}
const TITLES: Record<string, string> = {
  comment_reply: '💬 评论回复',
  page_owner: '📄 页面评论',
  forum_reply: '💭 论坛回复',
  forum_post_update: '📝 论坛动态',
  forum_own_post: '📌 你的帖子',
  dm: '✉️ 新私信',
  wish_reply: '📋 工单回复',
  wish_status_update: '📋 工单动态',
}

function titleForType(type: string): string {
  return TITLES[type] || '🔔 新通知'
}

/**
 * 通过 Supabase Realtime 订阅通知和私信，页面在后台时弹出系统通知。
 *
 * 前提（需在 Supabase Dashboard 执行）:
 *   1. ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
 *   2. 已存在 SELECT RLS policy (auth.uid() = user_id)
 */
export function useBrowserNotifications(userId: string | null) {
  const identity=getSessionIdentity()
  useEffect(() => {
    if (!userId || !identity) return
    let active=true
    const current=()=>active && getSessionIdentity()===identity
    const canShow=()=>current() && (Boolean(desktopBridge()?.showNotification) || (document.hidden && typeof Notification!=='undefined' && Notification.permission==='granted'))
    const signal=(kind:'dm'|'notice')=>{if(current()) window.dispatchEvent(new CustomEvent(kind==='dm'?'new-dm':'new-notification'))}

    /* ── 普通通知（评论回复、论坛动态等） ── */
    const notifChannel = supabase
      .channel('notif-browser')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const n = payload.new as {
            id: string
            type: string
            excerpt: string | null
          }
          signal('notice')
          if (!canShow()) return
          void fetchNotificationById(n.id)
            .then((item) => {
              if (!canShow()) return
              const current=item
              showNotif(
                titleForType(n.type),
                current ? formatNotificationSummary(current) : (n.excerpt || '您有一条新通知'),
                current ? notificationHref(current) : `${BASE_PATH}/notice`,
              )
            })
            .catch(() => {if(canShow()) showNotif(titleForType(n.type), n.excerpt || '您有一条新通知')})
        },
      )
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'notifications',filter:`user_id=eq.${userId}`},()=>signal('notice'))
      .subscribe(status=>{if(current()) setInboxRealtimeStatus(identity,'notice',status==='SUBSCRIBED')})

    /* ── 私信（private_messages 表，由 RLS 控制可见性） ── */
    const dmChannel = supabase
      .channel('dm-browser')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'private_messages',
          // 不传 filter — RLS 自动过滤，仅投递用户有权限的消息
        },
        (payload) => {
          const msg = payload.new as {
            sender_id: string
            conversation_id: string
            content: string
          }
          signal('dm')
          if (msg.sender_id === userId || !canShow()) return
          showNotif('✉️ 新私信', (msg.content || '').slice(0, 100) || '您有一条新私信', `${BASE_PATH}/dm?conv=${encodeURIComponent(msg.conversation_id)}`)
        },
      )
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'private_messages'},()=>signal('dm'))
      .subscribe(status=>{if(current()) setInboxRealtimeStatus(identity,'dm',status==='SUBSCRIBED')})

    return () => {
      active=false
      setInboxRealtimeStatus(identity,'notice',false)
      setInboxRealtimeStatus(identity,'dm',false)
      notifChannel.unsubscribe()
      dmChannel.unsubscribe()
    }
  }, [userId,identity])
}

function showNotif(title: string, body: string, href = `${BASE_PATH}/notice`) {
  const desktop = desktopBridge()
  if (desktop?.showNotification) {
    void desktop.showNotification({ title, body, href }).catch(console.error)
    return
  }
  // 权限检查
  if (typeof Notification==='undefined') return
  if (Notification.permission !== 'granted') {
    if (Notification.permission === 'default') {
      // 权限尚未请求 – 等用户点击铃铛时触发
    }
    return
  }

  try {
    const origin = window.location.origin
    const icon = `${origin}${BASE_PATH}/logo.webp`
    const n = new Notification(title, { body, icon, tag: 'wiki-notif' })
    n.onclick = () => {
      window.focus()
      // Notification callbacks are outside React Router; navigate the static-export URL directly.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${origin}${BASE_PATH}/notice`)
      n.close()
    }
  } catch {
    // 少数浏览器在非用户手势调用 new Notification() 时抛出 SecurityError
  }
}

/**
 * 请求浏览器通知权限。
 * 必须由用户手势触发（如点击铃铛按钮），否则大部分浏览器会静默拒绝。
 */
export function requestNotificationPermission(): void {
  if (desktopBridge()?.showNotification || !('Notification' in window)) return
  if (Notification.permission === 'default') {
    Notification.requestPermission()
  }
}
