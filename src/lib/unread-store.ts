'use client'

import { useSyncExternalStore } from 'react'
import { getSessionIdentity } from './auth'
import { getUnreadCounts } from './api/notifications'
import { isOfflineConnection } from './offline'
import { PRIVATE_DATA_CLEARED } from './private-client-data'
import { INBOX_REALTIME_CHANGED } from './inbox-realtime'
import { INBOX_RECONCILIATION_INTERVAL_MS } from './network-policy'

type Counts = { dm: number; notice: number | null }
const empty: Counts = { dm: 0, notice: null }
let snapshot=empty
let owner=''
let generation=0
const listeners=new Set<()=>void>()
let pending=false, dirty=false, queued=false
let timer:ReturnType<typeof setTimeout>|undefined
function publish(value:Counts) {
  if(value.dm===snapshot.dm&&value.notice===snapshot.notice)return
  snapshot=value
  for(const listener of listeners)listener()
}
function reset() {generation++;owner='';pending=false;dirty=false;publish(empty)}
function ensureOwner() {
  const current=isOfflineConnection()?'':getSessionIdentity()
  if(current!==owner){reset();owner=current}
  return current
}
function refresh() {
  if(!ensureOwner()||!listeners.size)return
  if(pending){dirty=true;return}
  pending=true
  const stamp=generation
  void getUnreadCounts(count=>{
    if(stamp===generation&&ensureOwner()&&stamp===generation)publish({...snapshot,...count})
  }).catch(()=>{}).finally(()=>{
    if(stamp!==generation)return
    pending=false
    if(dirty){dirty=false;queueRefresh()}
  })
}
function queueRefresh() {
  if(queued)return
  queued=true
  queueMicrotask(()=>{queued=false;refresh()})
}
function schedule() {
  clearTimeout(timer)
  timer=setTimeout(()=>{
    if(!document.hidden&&!pending)queueRefresh()
    if(listeners.size)schedule()
  },INBOX_RECONCILIATION_INTERVAL_MS) // Cross-device read/active status expiry is not published by Realtime.
}
const recheck=()=>queueRefresh()
const sessionChanged=()=>{reset();queueRefresh()}
const privateCleared=()=>reset()
const realtimeChanged=()=>{schedule();queueRefresh()}
const visibilityChanged=()=>{if(!document.hidden)queueRefresh()}
const events=['new-dm','dm-new-message','new-notification','storage','focus','online','offline']
function subscribe(listener:()=>void) {
  listeners.add(listener)
  if(listeners.size===1){
    for(const event of events)window.addEventListener(event,recheck)
    window.addEventListener('user-session-changed',sessionChanged)
    window.addEventListener(PRIVATE_DATA_CLEARED,privateCleared)
    window.addEventListener(INBOX_REALTIME_CHANGED,realtimeChanged)
    document.addEventListener('visibilitychange',visibilityChanged)
    schedule();queueRefresh()
  }
  return ()=>{
    listeners.delete(listener)
    if(listeners.size)return
    clearTimeout(timer);timer=undefined
    for(const event of events)window.removeEventListener(event,recheck)
    window.removeEventListener('user-session-changed',sessionChanged)
    window.removeEventListener(PRIVATE_DATA_CLEARED,privateCleared)
    window.removeEventListener(INBOX_REALTIME_CHANGED,realtimeChanged)
    document.removeEventListener('visibilitychange',visibilityChanged)
    reset()
  }
}
export function useUnreadCounts():Counts {
  return useSyncExternalStore(subscribe,()=>snapshot,()=>empty)
}
