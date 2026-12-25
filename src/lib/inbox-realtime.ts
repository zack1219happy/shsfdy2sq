'use client'
import { getSessionIdentity } from './auth'
export const INBOX_REALTIME_CHANGED='inbox-realtime-changed'
let owner=''
let state={dm:false,notice:false}
export function setInboxRealtimeStatus(identity:string,kind:'dm'|'notice',ready:boolean) {
  if(!identity || getSessionIdentity()!==identity) return
  if(owner!==identity) {owner=identity;state={dm:false,notice:false}}
  state[kind]=ready
  window.dispatchEvent(new Event(INBOX_REALTIME_CHANGED))
}
export function inboxRealtimeReady(kind?: 'dm'|'notice') {
  return owner===getSessionIdentity() && (kind ? state[kind] : state.dm && state.notice)
}
