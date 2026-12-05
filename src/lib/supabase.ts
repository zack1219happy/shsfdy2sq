import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL } from './constants'

const supabaseUrl = SUPABASE_URL
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

if (!supabaseUrl || !supabaseKey) {
  throw new Error('缺少 NEXT_PUBLIC_SUPABASE_URL 或 NEXT_PUBLIC_SUPABASE_ANON_KEY')
}

// 保持 SDK 原有存储键格式，已有登录会话无需迁移。
export const AUTH_STORAGE_PREFIX = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}`
export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { storageKey: `${AUTH_STORAGE_PREFIX}-auth-token` },
})
