'use client'

import { conditionalCommunityRead } from '../conditional-community-read'
import { searchableContent } from '../searchable-content'
import { isOfflineConnection } from '../offline'
import { supabase } from '../supabase'
import type { ForumPost } from '@/types/gist'

/* =============================================================
   Forum API — 讨论区操作
   ============================================================= */

export async function fetchForumPosts(includeBody = true): Promise<ForumPost[]> {
  const { data, error } = await conditionalCommunityRead(includeBody?'forum_search':'forum_cards',null,()=>supabase.rpc('get_forum_posts'))
  if (error) throw new Error('获取帖子列表失败: ' + error.message)
  const rows=(data ?? []) as ForumPost[]
  return includeBody?rows:rows.map(post=>({...post,content:''}))
}

/** Online only requests matching card data; offline still uses the complete local snapshot. */
export async function searchForumPosts(input: string, signal?: AbortSignal): Promise<ForumPost[]> {
  const query = input.trim().toLowerCase()
  if (!query) return fetchForumPosts(false)
  if (signal?.aborted) throw signal.reason
  if (isOfflineConnection()) {
    const rows = await fetchForumPosts(true)
    if (signal?.aborted) throw signal.reason
    return rows.filter(p => p.title.toLowerCase().includes(query) ||
      p.author_username.toLowerCase().includes(query) ||
      searchableContent(p.content).toLowerCase().includes(query))
  }
  const request = supabase.rpc('search_forum_posts_v2',{p_query:query})
  const {data,error} = await (signal ? request.abortSignal(signal) : request)
  if (error) throw new Error('搜索帖子失败: '+error.message)
  if (!Array.isArray(data)) throw new Error('搜索帖子失败：返回格式不正确')
  return (data as ForumPost[]).map(post=>({...post,content:''}))
}

export async function fetchLikedPostIds(): Promise<string[]> {
  const s = (await import('@/lib/auth')).getSession()
  if (!s) return []
  const { data, error } = await supabase.rpc('get_user_liked_posts', { p_user_id: s.userId })
  if (error) throw new Error('获取赞过的帖子失败: ' + error.message)
  return (data ?? []).map((r: { post_id: string }) => r.post_id)
}

export async function fetchForumPost(postId: string): Promise<ForumPost | null> {
  const { data, error } = await conditionalCommunityRead('forum_post',postId,()=>supabase.rpc('get_forum_post', { p_post_id: postId }))
  if (error) throw new Error('获取帖子失败: ' + error.message)
  return ((data ?? []) as ForumPost[])[0] ?? null
}

/** 检测论坛帖子重复（客户端预检） */
export async function checkForumDuplicate(title: string, content: string): Promise<{ is_duplicate: boolean; existing_title: string; created_at: string } | null> {
  const { data, error } = await supabase.rpc('check_forum_post_duplicate', {
    p_title: title.trim(),
    p_content: content.trim(),
  })
  if (error) return null
  return (data ?? [])[0] ?? null
}

export async function createForumPost(title: string, content: string, excludedVisibility?: string[], agentVisible = true): Promise<string> {
  const { data, error } = await supabase.rpc('create_forum_post', {
    p_title: title.trim(),
    p_content: content.trim(),
    p_excluded_visibility: excludedVisibility && excludedVisibility.length > 0 ? excludedVisibility : [],
    p_agent_visible: agentVisible,
  })
  if (error) throw new Error('发帖失败: ' + error.message)
  return data as string
}

export async function voteForumPost(postId: string, voteType: 'up' | 'down'): Promise<void> {
  const { error } = await supabase.rpc('vote_forum_post', {
    p_post_id: postId,
    p_vote_type: voteType,
  })
  if (error) throw new Error('投票失败: ' + error.message)
}

export async function removeForumVote(postId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_forum_vote', { p_post_id: postId })
  if (error) throw new Error('取消投票失败: ' + error.message)
}

export async function getUserForumVote(postId: string, strict = false): Promise<string | null> {
  const { data, error } = await supabase.rpc('get_user_forum_vote', { p_post_id: postId })
  if (error) { if (strict) throw new Error(error.message); return null }
  return data as string | null
}

export async function updateForumPost(postId: string, title: string, content: string, excludedVisibility?: string[] | null, agentVisible?: boolean): Promise<void> {
  const { error } = await supabase.rpc('update_forum_post', {
    p_post_id: postId,
    p_title: title.trim(),
    p_content: content.trim(),
    p_excluded_visibility: excludedVisibility !== undefined ? (excludedVisibility ?? []) : null,
    p_agent_visible: agentVisible ?? null,
  })
  if (error) throw new Error('编辑失败: ' + error.message)
}

export async function togglePinForumPost(postId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('toggle_pin_forum_post', { p_post_id: postId })
  if (error) throw new Error('操作失败: ' + error.message)
  return !!data
}
