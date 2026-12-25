'use client'

import { supabase } from '../supabase'
import { conditionalCommunityRead } from '../conditional-community-read'
import { COMMUNITY_REQUEST_TIMEOUT_MS, awaitCommunitySignal } from '../network-policy'

/* =============================================================
   DM API — 私信
   ============================================================= */

export interface Conversation {
  conversation_id: string
  other_user_id: string
  other_username: string
  other_name: string
  last_message: string | null
  last_message_at: string | null
  unread_count: number
}

export interface DmMessage {
  id: string
  sender_id: string
  sender_username: string
  content: string
  created_at: string
  recalled_at: string | null
  is_mine: boolean
  client_request_id?: string | null
}

export async function getConversations(): Promise<Conversation[]> {
  const signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
  const { data, error } = await conditionalCommunityRead('conversations',null,()=>supabase.rpc('get_conversations').abortSignal(signal),signal)
  if (error) throw new Error('获取对话列表失败: ' + error.message)
  return (data ?? []) as Conversation[]
}

export async function getMessages(conversationId: string, limit = 50, before?: { created_at: string; id: string }): Promise<DmMessage[]> {
  const params: Record<string, string | number> = { p_conversation_id: conversationId, p_limit: limit }
  if (before) { params.p_before = before.created_at; params.p_before_id = before.id }
  const { data, error } = await supabase.rpc('get_messages_page_v2', params)
  if (error) throw new Error('获取消息失败: ' + error.message)
  return (data ?? []) as DmMessage[]
}

export async function sendMessage(otherUserId: string, content: string, requestId: string): Promise<DmMessage> {
  const { data, error } = await supabase.rpc('send_message_v2', {
    p_other_user_id: otherUserId,
    p_content: content,
    p_request_id: requestId,
  })
  if (error) throw new Error('发送失败: ' + error.message)
  if (!data?.id || !data?.created_at || data.client_request_id !== requestId) throw new Error('发送状态未确认')
  return data as DmMessage
}

/** Resolve ambiguous writes without sending another message. Only the sender's own requests are returned. */
export async function getDmSendConfirmations(otherUserId: string, requestIds: string[]): Promise<DmMessage[]> {
  const rows: DmMessage[] = []
  for (let i = 0; i < requestIds.length; i += 100) {
    const {data,error} = await supabase.rpc('get_dm_send_confirmations', {
      p_other_user_id:otherUserId, p_request_ids:requestIds.slice(i,i+100),
    })
    if (error) throw error
    rows.push(...(data ?? []) as DmMessage[])
  }
  return rows
}

export async function recallMessage(messageId: string): Promise<void> {
  const { error } = await supabase.rpc('recall_message', { p_message_id: messageId })
  if (error) throw new Error('撤回失败: ' + error.message)
}

export async function getUnreadDmCount(signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)): Promise<number> {
  const { data, error } = await awaitCommunitySignal(supabase.rpc('get_unread_dm_count').abortSignal(signal),signal)
  if (error) throw new Error('获取未读私信失败: ' + error.message)
  return (data as number) ?? 0
}

export async function markConversationRead(conversationId: string): Promise<void> {
  await supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId })
}

export async function heartbeatConversation(conversationId: string): Promise<void> {
  await supabase.rpc('heartbeat_conversation', { p_conversation_id: conversationId })
}

export async function leaveConversation(conversationId: string): Promise<void> {
  await supabase.rpc('leave_conversation', { p_conversation_id: conversationId })
}
