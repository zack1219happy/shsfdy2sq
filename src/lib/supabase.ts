import { browserClientKind, communityClientHeaders } from './client-version'
import { COMMUNITY_REALTIME_TIMEOUT_MS } from './network-policy'
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL } from './constants'
import { offlineFetch, offlineBridge, isOfflineConnection } from './offline'
import { createSharedReadFetch } from './shared-read-fetch'

const supabaseUrl = SUPABASE_URL
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

if (!supabaseUrl || !supabaseKey) {
  throw new Error('缺少 NEXT_PUBLIC_SUPABASE_URL 或 NEXT_PUBLIC_SUPABASE_ANON_KEY')
}

// 保持 SDK 原有存储键格式，已有登录会话无需迁移。
export const AUTH_STORAGE_PREFIX = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}`
const sharedReads = createSharedReadFetch(offlineFetch, () => typeof window !== 'undefined' && !offlineBridge())
if (typeof window !== 'undefined') {
  for (const event of ['user-session-changed','storage','wiki-nav-updated','new-dm','new-notification','online','offline']) {
    window.addEventListener(event, sharedReads.invalidate)
  }
}
export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: { fetch: sharedReads.fetch, headers: communityClientHeaders(browserClientKind()) },
  realtime: { timeout: COMMUNITY_REALTIME_TIMEOUT_MS },
  auth: { storageKey: `${AUTH_STORAGE_PREFIX}-auth-token` },
})

// An offline RPC must not wait for the Auth SDK to refresh an expired token.
// This separate transport has no auth state; offlineFetch handles every RPC locally
// or returns a network-required error. The online client's auth is never replaced.
let localTransport: typeof supabase | undefined
const onlineRpc = supabase.rpc.bind(supabase)
supabase.rpc = ((...args: Parameters<typeof supabase.rpc>) => {
  if (offlineBridge() && isOfflineConnection()) {
    localTransport ??= createClient(supabaseUrl, supabaseKey, {
      accessToken: async () => null,
      global: { fetch: offlineFetch, headers: communityClientHeaders(browserClientKind()) },
    })
    return localTransport.rpc(...args)
  }
  return onlineRpc(...args)
}) as typeof supabase.rpc
