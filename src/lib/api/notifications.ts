'use client'

import { supabase } from '../supabase'
import { getUnreadDmCount } from './dm'
import { COMMUNITY_REQUEST_TIMEOUT_MS, awaitCommunitySignal } from '../network-policy'
import { readLegacyUnreadCounts, type PartialUnreadCounts } from '../unread-count-fallback'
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

export async function fetchNotifications(before?: Notification, type?: string | null, signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)): Promise<Notification[]> {
  const { data, error } = await awaitCommunitySignal(supabase.rpc('get_notifications_page', {
    p_before_time: before?.created_at ?? null,
    p_before_id: before?.id ?? null,
    p_type: type ?? null,
  }).abortSignal(signal),signal)
  if (error) {
    throw new Error('获取通知失败: ' + error.message)
  }
  return ((data ?? []) as Notification[]).map((n: Notification) => ({
    ...n,
    target_title: n.target_title ?? null,
    type: n.type ?? 'comment_reply',
  }))
}

/** Fetch the newly received notification by UUID; older servers retain the page fallback. */
export async function fetchNotificationById(id: string): Promise<Notification | null> {
  const signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
  const { data, error } = await awaitCommunitySignal(supabase.rpc('get_notification_by_id',{p_notification_id:id}).abortSignal(signal),signal)
  if(error?.code==='PGRST202') return (await fetchNotifications(undefined,null,signal)).find(n=>n.id===id)??null
  if(error) throw new Error('获取通知失败: '+error.message)
  const n=(data as Notification[]|null)?.[0]
  return n ? {...n,target_title:n.target_title??null,type:n.type??'comment_reply'} : null
}

export async function getUnreadCount(signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)): Promise<number> {
  const { data: { session }, error: sessionError } = await awaitCommunitySignal(supabase.auth.getSession(),signal)
  if (sessionError) throw sessionError
  if (!session) return 0
  signal.throwIfAborted()
  const { data, error } = await awaitCommunitySignal(supabase.rpc('get_unread_count').abortSignal(signal),signal)
  if (error) throw new Error('获取未读通知失败: ' + error.message)
  return (data as number) ?? 0
}

let unreadCountsMissingUntil=0
export async function getUnreadCounts(onResult:(counts:PartialUnreadCounts)=>void): Promise<void> {
  const signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
  if(Date.now()>=unreadCountsMissingUntil) {
    const {data,error}=await awaitCommunitySignal(supabase.rpc('get_unread_counts').abortSignal(signal),signal)
    if(!error) {
      if(!Array.isArray(data)||data.length!==2||!data.every(x=>typeof x==='number'&&Number.isFinite(x))) throw new Error('未读数响应格式不正确')
      onResult({dm:data[0],notice:data[1]});return
    }
    if(error.code!=='PGRST202') throw new Error(error.message)
    unreadCountsMissingUntil=Date.now()+60000
  }
  await readLegacyUnreadCounts(()=>getUnreadDmCount(signal),()=>getUnreadCount(signal),onResult)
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
