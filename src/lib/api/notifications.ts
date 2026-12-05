'use client'

import { supabase } from '../supabase'
import type { NotificationType } from '@/types/gist'

/* =============================================================
   Notifications API — 通知中心
   ============================================================= */

export interface Notification {
  id: string
  from_user_id: string | null
  from_username: string | null
  page: string
  excerpt: string | null
  target_title: string | null
  read: boolean
  created_at: string
  comment_id: string
  type: NotificationType
}

export async function fetchNotifications(before?: Notification, type?: string | null): Promise<Notification[]> {
  const { data, error } = await supabase.rpc('get_notifications_page', {
    p_before_time: before?.created_at ?? null,
    p_before_id: before?.id ?? null,
    p_type: type ?? null,
  })
  if (error) {
    throw new Error('获取通知失败: ' + error.message)
  }
  return ((data ?? []) as Notification[]).map((n: Notification) => ({
    ...n,
    target_title: n.target_title ?? null,
    type: n.type ?? 'comment_reply',
  }))
}

export async function getUnreadCount(): Promise<number> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!session) return 0
  const { data, error } = await supabase.rpc('get_unread_count')
  if (error) throw new Error('获取未读通知失败: ' + error.message)
  return (data as number) ?? 0
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_notification_read', { p_notification_id: notificationId })
  if (error) throw new Error('标记通知已读失败: ' + error.message)
}

/** 在对应内容页查看时，将该内容的相关通知全部标为已读。 */
export async function markNotificationsReadForPage(page: string): Promise<void> {
  const { error } = await supabase.rpc('mark_notifications_read_for_page', { p_page: page })
  if (error) throw new Error('标记内容通知已读失败: ' + error.message)
}

export async function clearAllNotifications(type?: string): Promise<void> {
  const { error } = type
    ? await supabase.rpc('clear_notifications_by_type', { p_type: type })
    : await supabase.rpc('clear_all_notifications')
  if (error) throw new Error('标记通知已读失败: ' + error.message)
}

export async function deleteNotifications(type?: string): Promise<void> {
  const { error } = type
    ? await supabase.rpc('delete_notifications', { p_type: type })
    : await supabase.rpc('delete_notifications')
  if (error) throw new Error('清空通知失败: ' + error.message)
}
