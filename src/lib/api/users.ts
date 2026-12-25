'use client'

import { conditionalCommunityRead } from '../conditional-community-read'
import { supabase } from '../supabase'
import { communityUsers } from '../ghost-users'
import type { UserInfo } from '@/types/gist'

/** 全量用户列表（可见性选择、新对话选择等场景） */
export async function fetchAllUsers(signal?:AbortSignal): Promise<UserInfo[]> {
  const { data, error } = await conditionalCommunityRead('users',null,()=>{const request=supabase.rpc('get_all_users');return signal?request.abortSignal(signal):request},signal)
  if (error) throw new Error('获取用户列表失败: ' + error.message)
  return communityUsers((data ?? []) as UserInfo[])
}

/** 获取指定用户不可卸装的公开身份标签 */
export async function fetchUserBuiltinTags(userId: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('get_public_user_builtin_tags', { p_user_id: userId })
  if (error) throw new Error('获取内置身份标签失败: ' + error.message)
  const rows = (data ?? []) as Array<{ user_id: string; tags: string[] }>
  return rows.find(row => row.user_id === userId)?.tags ?? []
}
