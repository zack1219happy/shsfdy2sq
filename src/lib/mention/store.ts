'use client'

import { conditionalCommunityRead } from '../conditional-community-read'
import { supabase } from '@/lib/supabase'
import { communityUsers } from '@/lib/ghost-users'
import { bumpContentContext } from '@/lib/content-context-bus'

let ids: Set<string> | null = null
let loading: Promise<Set<string>> | null = null

const bump = bumpContentContext

/** 同步拿到用户 ID 集合；未加载返回 null。 */
export function getMentionIdsSync(): Set<string> | null {
  return ids
}

export async function loadMentionUsers(): Promise<Set<string>> {
  if (ids) return ids
  if (loading) return loading
  loading = (async () => {
    const { data, error } = await conditionalCommunityRead('users',null,()=>supabase.rpc('get_all_users'))
    if (error) {
      console.warn('[mention] 加载用户 ID 列表失败:', error.message)
      return new Set<string>()
    }
    const set = new Set<string>(
      communityUsers((data ?? []) as {id:string}[])
        .map((row: { id: string }) => row.id?.toLowerCase())
        .filter(Boolean),
    )
    ids = set
    bump()
    return set
  })().finally(() => { loading = null })
  return loading
}

/** 是否认识这个不可变用户 ID（渲染 / 校验用）。 */
export function isKnownUserId(id: string): boolean {
  return ids !== null && ids.has(id.toLowerCase())
}
