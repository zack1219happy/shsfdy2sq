'use client'

import { getSessionIdentity } from './auth'
import { createConditionalReads, type ConditionalKind, type ConditionalReply } from './conditional-read-cache'
import { isOfflineConnection } from './offline'
import { PRIVATE_DATA_CLEARED } from './private-client-data'
import { supabase } from './supabase'
import { awaitCommunitySignal } from './network-policy'

const reads=createConditionalReads((p_kind,p_arg,p_known,signal,p_rows)=>{
  const request=p_kind==='comments'||p_kind==='conversations'
    ?supabase.rpc('get_community_inbox_if_changed',{p_kind,p_arg,p_known,p_rows:p_rows??null})
    :supabase.rpc('get_community_read_if_changed',{p_kind,p_arg,p_known})
  return signal?awaitCommunitySignal(request.abortSignal(signal),signal):request
},getSessionIdentity,()=>!isOfflineConnection())

if(typeof window!=='undefined') {
  window.addEventListener(PRIVATE_DATA_CLEARED,reads.clear)
  window.addEventListener('offline',reads.clear)
}

export function conditionalCommunityRead(kind:ConditionalKind,arg:string|null,legacy:()=>PromiseLike<ConditionalReply>,signal?:AbortSignal) {
  return reads.read(kind,arg,signal?()=>awaitCommunitySignal(legacy(),signal):legacy,signal)
}
