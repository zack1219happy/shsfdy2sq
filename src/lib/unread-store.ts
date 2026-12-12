'use client'

import { useSyncExternalStore } from 'react'
import { getSession } from './auth'
import { getUnreadDmCount } from './api/dm'
import { getUnreadCount } from './api/notifications'
import { isOfflineConnection } from './offline'

type Counts = { dm: number; notice: number | null }
const empty: Counts = { dm: 0, notice: null }
let snapshot = empty
let owner: string | null = null
let generation = 0
const listeners = new Set<() => void>()
const pending = new Map<keyof Counts, Promise<void>>()
let timer: ReturnType<typeof setInterval> | undefined
function publish(value: Counts) {
  if (value.dm === snapshot.dm && value.notice === snapshot.notice) return
  snapshot = value
  for (const listener of listeners) listener()
}
function ensureOwner() {
  const current = isOfflineConnection() ? null : getSession()?.userId ?? null
  if (current !== owner) {
    owner = current; generation++; pending.clear(); publish(empty)
  }
  return current
}
function refresh(kind?: keyof Counts) {
  if (!ensureOwner()) return
  for (const key of (kind ? [kind] : ['dm','notice'] as const)) {
    if (pending.has(key)) continue
    const stamp = generation
    const task = (key === 'dm' ? getUnreadDmCount() : getUnreadCount()).then(count => {
      if (stamp === generation && ensureOwner() && stamp === generation) publish({...snapshot,[key]:count})
    }).catch(() => { /* retain last successful count; next event or poll retries */ })
      .finally(() => { if (pending.get(key) === task) pending.delete(key) })
    pending.set(key,task)
  }
}
const dmChanged = () => refresh('dm')
const noticeChanged = () => refresh('notice')
const recheck = () => refresh()
const sessionChanged = () => {
  generation++; pending.clear(); owner = null; publish(empty); refresh()
}
const visibilityChanged = () => { if (!document.hidden) refresh() }
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('new-dm',dmChanged)
    window.addEventListener('new-notification',noticeChanged)
    window.addEventListener('user-session-changed',sessionChanged)
    window.addEventListener('storage',recheck)
    window.addEventListener('focus',recheck)
    window.addEventListener('online',recheck)
    window.addEventListener('offline',recheck)
    document.addEventListener('visibilitychange',visibilityChanged)
    timer = setInterval(() => { if (!document.hidden) refresh() },15000)
    // Avoid notifying React subscribers synchronously during subscription.
    queueMicrotask(recheck)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size !== 0) return
    clearInterval(timer); timer = undefined
    window.removeEventListener('new-dm',dmChanged)
    window.removeEventListener('new-notification',noticeChanged)
    window.removeEventListener('user-session-changed',sessionChanged)
    window.removeEventListener('storage',recheck)
    window.removeEventListener('focus',recheck)
    window.removeEventListener('online',recheck)
    window.removeEventListener('offline',recheck)
    document.removeEventListener('visibilitychange',visibilityChanged)
    generation++; owner = null; pending.clear(); snapshot = empty
  }
}
export function useUnreadCounts(): Counts {
  return useSyncExternalStore(subscribe,()=>snapshot,()=>empty)
}
