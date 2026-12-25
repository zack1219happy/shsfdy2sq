'use client'
import { useEffect, useSyncExternalStore } from 'react'
import { registry as emptyRegistry } from '@/data/person-registry'
import type { PersonRegistry } from './people'
import { getSessionIdentity } from './auth'
import { getOfflineState, isOfflineConnection, subscribeOffline } from './offline'
import { PRIVATE_DATA_CLEARED } from './private-client-data'
import { conditionalCommunityRead } from './conditional-community-read'
import { COMMUNITY_REQUEST_TIMEOUT_MS } from './network-policy'
import { setPersonAliases } from './person-paths'
import { supabase } from './supabase'

const KEY = 'community_registry_session_v1'
const CACHE_TTL_MS = 30_000
const listeners = new Set<() => void>()
let cached: PersonRegistry | null = null
let cachedAt = 0
let owner = ''
let generation = 0
let inflight: Promise<void> | null = null
function scope() {
  if (isOfflineConnection()) {
    const state = getOfflineState()
    if (state.enabled && state.snapshot?.personRegistry) return 'offline'
  }
  return getSessionIdentity()
}
function notify() { for (const fn of [...listeners]) fn() }
function clear() {
  generation++; cached = null; cachedAt = 0; inflight = null; owner = ''
  setPersonAliases({})
  try { sessionStorage.removeItem(KEY) } catch {}
  notify()
}
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
export function normalizePersonRegistry(value: unknown): PersonRegistry | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Partial<PersonRegistry>
  if (!Array.isArray(r.students) || !Array.isArray(r.teachers)) return null
  return {version:Number(r.version)||0, students:r.students, teachers:r.teachers,
    oldToNewSlug:r.oldToNewSlug && typeof r.oldToNewSlug==='object' ? r.oldToNewSlug :
      Object.fromEntries(r.students.filter(s=>s.oldSlug&&s.newSlug).map(s=>[s.oldSlug!,s.newSlug]))}
}
function apply(value: PersonRegistry, at: number) {
  cached=value; cachedAt=at; setPersonAliases(value.oldToNewSlug); notify()
}
export function getPersonRegistry(): PersonRegistry {
  const who=scope()
  return who && who===owner && cached ? cached : emptyRegistry
}
function getServerSnapshot() { return emptyRegistry }
export function loadPersonRegistry(): Promise<PersonRegistry> {
  const who=scope()
  if (who!==owner) {
    const saved=(()=>{try {return JSON.parse(sessionStorage.getItem(KEY)??'null')}catch{return null}})()
    clear(); owner=who
    if(who && who!=='offline' && saved?.owner===who) {
      const data=normalizePersonRegistry(saved.data)
      if(data) {
        apply(data,Number(saved.at)||0)
        try {sessionStorage.setItem(KEY,JSON.stringify(saved))} catch {}
      }
    }
  }
  if (!who) return Promise.resolve(emptyRegistry)
  if(who==='offline') {
    const data=getOfflineState().snapshot?.personRegistry
    if(data && data!==cached) apply(data,Date.now())
    return Promise.resolve(getPersonRegistry())
  }
  if(cached && Date.now()-cachedAt<CACHE_TTL_MS) return Promise.resolve(cached)
  if(!inflight) {
    const gen=generation
    const job=(async()=>{
      try {
        const signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
        const {data,error}=await conditionalCommunityRead('registry',null,()=>supabase.rpc('get_person_registry').abortSignal(signal),signal)
        if(gen!==generation || scope()!==who) return
        if(error) {
          if(['42501','PT401','PGRST301','PGRST302'].includes(error.code??'')) clear()
          return
        }
        const next=normalizePersonRegistry(data)
        if(next) {
          apply(next,Date.now())
          try {sessionStorage.setItem(KEY,JSON.stringify({owner:who,at:cachedAt,data:next}))} catch {}
        }
      } catch { /* Retry on focus or the next mount. */ }
    })()
    inflight=job
    void job.finally(()=>{if(inflight===job)inflight=null})
  }
  return inflight.then(getPersonRegistry)
}
if(typeof window!=='undefined') {
  window.addEventListener(PRIVATE_DATA_CLEARED,clear)
  window.addEventListener('user-session-changed',()=>{void loadPersonRegistry()})
  window.addEventListener('online',()=>{void loadPersonRegistry()})
  window.addEventListener('offline',()=>{void loadPersonRegistry()})
  subscribeOffline(()=>{if(isOfflineConnection())void loadPersonRegistry()})
}
export function usePersonRegistry(): PersonRegistry {
  const registry=useSyncExternalStore(subscribe,getPersonRegistry,getServerSnapshot)
  useEffect(()=>{
    const refresh=()=>{void loadPersonRegistry()}
    refresh(); window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[])
  return registry
}
