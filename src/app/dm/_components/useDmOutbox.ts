'use client'

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { getSession, getSessionIdentity } from '@/lib/auth'
import { getDmSendConfirmations, sendMessage, type DmMessage } from '@/lib/api/dm'
import { errorMessage, showErrorToast } from '@/lib/toast'
import { PRIVATE_DATA_CLEARED } from '@/lib/private-client-data'

type Delivery = 'pending' | 'failed' | 'sent'
export type OutboxEntry = { key: string; message: DmMessage; delivery: Delivery; error?: string }
type Snapshot = { entries: OutboxEntry[]; messages: DmMessage[] }
type Box = {
  snapshot: Snapshot
  listeners: Set<() => void>
  running: boolean
  disposed: boolean
  keys: Map<string, string>
  recalls: Map<string,string>
  revisions: Map<string,number>
  owner: string
  recipient: string
  checking: boolean
  sessionIdentity: string
}
const boxes = new Map<string, Box>()
type Peer={id:string;username:string;name:string}
const conversationPeers=new Map<string,Peer>()
const peerKey=(owner:string,conversation:string)=>JSON.stringify([owner,conversation,getSessionIdentity()])
export function rememberDmPeer(owner:string,conversation:string,peer:Peer){
  if(getSession()?.userId===owner)conversationPeers.set(peerKey(owner,conversation),peer)
}
export function getDmPeer(owner:string,conversation:string){return conversationPeers.get(peerKey(owner,conversation))??null}

let messageRevision = 0
export const dmReadRevision = () => messageRevision
const empty: Snapshot = { entries: [], messages: [] }
const identity = (owner: string, recipient: string) => 'community_dm_outbox_v1:' + encodeURIComponent(owner) + ':' + encodeURIComponent(recipient)

function getBox(owner: string, recipient: string): Box {
  const key = identity(owner, recipient)
  const existing = boxes.get(key)
  if (existing && existing.sessionIdentity===getSessionIdentity() && !existing.disposed) return existing
  if(existing)existing.disposed=true
  let entries: OutboxEntry[] = []
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) || '[]')
    if (Array.isArray(stored)) entries = stored.filter((entry: OutboxEntry) => entry.message?.sender_id === owner && typeof entry.message?.content === 'string' && typeof entry.key === 'string')
      .map((entry: OutboxEntry) => ({ ...entry, delivery: 'failed', error: entry.error || '发送状态未确认，请重试' }))
  } catch { /* storage unavailable */ }
  const box: Box = { snapshot: {entries,messages:[]}, listeners: new Set(), running: false, disposed: false, keys: new Map(), recalls: new Map(), revisions: new Map(), owner, recipient, checking:false, sessionIdentity:getSessionIdentity() }
  boxes.set(key, box)
  return box
}
function boxActive(box:Box) {
  return !box.disposed && getSession()?.userId===box.owner && getSessionIdentity()===box.sessionIdentity
}
function publish(box: Box, next: Snapshot) {
  if (box.disposed) return
  box.snapshot = next
  box.listeners.forEach(listener => listener())
}
function persist(box: Box, entries: OutboxEntry[]) {
  const key=identity(box.owner,box.recipient)
  if(entries.length) sessionStorage.setItem(key,JSON.stringify(entries))
  else sessionStorage.removeItem(key)
}
function update(box: Box, owner: string, recipient: string, entries: OutboxEntry[], messages = box.snapshot.messages, requireStorage = false): boolean {
  if (!boxActive(box) || owner!==box.owner || recipient!==box.recipient) return false
  if(entries!==box.snapshot.entries) {
    try { persist(box,entries) }
    catch {
      if(requireStorage) {
        showErrorToast('无法保存待发送消息，原文仍保留在输入框中，请重试')
        return false
      }
      // A failed cleanup leaves a stable request ID on disk. On recovery it is
      // reconciled with the server, rather than creating another message.
    }
  }
  publish(box, {entries,messages})
  return true
}
function clearBoxes() {
  for (const box of boxes.values()) {
    box.disposed = true
    box.snapshot = empty
    box.keys.clear()
    box.recalls.clear()
    box.revisions.clear()
    box.listeners.forEach(listener => listener())
  }
  boxes.clear()
  conversationPeers.clear()
}
if (typeof window !== 'undefined') {
  window.addEventListener(PRIVATE_DATA_CLEARED, clearBoxes)

}

function applyRecall(box: Box, message: DmMessage): DmMessage {
  const recalled = message.recalled_at || box.recalls.get(message.id)
  if (!recalled) return message
  box.recalls.set(message.id, recalled)
  return {...message,recalled_at:recalled,content:'【消息已撤回】'}
}
/** Confirmed messages have one canonical collection, separate from unsent tasks. */
function mergeConfirmed(box: Box, incoming: DmMessage[], readStartedAt?: number) {
  const rows = new Map(box.snapshot.messages
    .filter(m => readStartedAt === undefined || (box.revisions.get(m.id) ?? 0) > readStartedAt)
    .map(m=>[m.id,m]))
  for (const m of incoming) {
    // An older read must not undo a later realtime update or send acknowledgement.
    if (readStartedAt !== undefined && rows.has(m.id)) {
      // Recall is irreversible; a response carrying a recall always wins.
      if(m.recalled_at) rows.set(m.id,applyRecall(box,{...rows.get(m.id)!,recalled_at:m.recalled_at}))
      continue
    }
    rows.set(m.id,applyRecall(box,m))
    box.revisions.set(m.id,++messageRevision)
  }
  return [...rows.values()].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)||a.id.localeCompare(b.id))
}
function ingest(box:Box, incoming:DmMessage[], readStartedAt?:number) {
  if(!boxActive(box))return
  const messages=mergeConfirmed(box,incoming,readStartedAt)
  const matched=new Set<string>()
  for(const message of incoming){
    const key=message.client_request_id
    if(!key || message.sender_id!==box.owner || !message.is_mine)continue
    if(box.snapshot.entries.some(entry=>entry.key===key)){
      box.keys.set(message.id,key)
      matched.add(key)
    }
  }
  const entries=matched.size?box.snapshot.entries.filter(entry=>!matched.has(entry.key)):box.snapshot.entries
  if(readStartedAt!==undefined){
    const ids=new Set(messages.map(m=>m.id))
    for(const key of box.keys.keys())if(!ids.has(key))box.keys.delete(key)
    for(const key of box.revisions.keys())if(!ids.has(key))box.revisions.delete(key)
  }
  update(box,box.owner,box.recipient,entries,messages)
}
async function reconcilePending(box:Box) {
  if(!boxActive(box)||box.checking)return
  const keys=box.snapshot.entries.map(entry=>entry.key)
  if(!keys.length)return
  box.checking=true
  try {
    const rows=await getDmSendConfirmations(box.recipient,keys)
    if(boxActive(box))ingest(box,rows)
  } catch { /* Network unavailable: retain tasks for an explicit retry. */ }
  finally {box.checking=false}
}
export function ingestDmMessages(owner: string, recipient: string, incoming: DmMessage[], readStartedAt?:number) {
  if (getSession()?.userId !== owner) return
  ingest(getBox(owner,recipient),incoming,readStartedAt)
}
function applyDmRecall(box:Box,id:string,at:string) {
  if(!boxActive(box))return
  box.recalls.set(id,at)
  box.revisions.set(id,++messageRevision)
  publish(box,{...box.snapshot,messages:box.snapshot.messages.map(m=>m.id===id?applyRecall(box,m):m)})
}
export function ingestDmRecall(owner: string, recipient: string, id: string, at: string) {
  if (getSession()?.userId !== owner) return
  applyDmRecall(getBox(owner,recipient),id,at)
}

async function drain(box: Box, owner: string, recipient: string) {
  if (box.running) return
  box.running = true
  const active = () => boxActive(box)
  try {
    while(active()) {
      const entry = box.snapshot.entries.find(item => item.delivery === 'pending')
      if (!entry) return
      try {
        const confirmed = await sendMessage(recipient, entry.message.content, entry.key)
        if (!active()) return
        if (!confirmed?.id || confirmed.client_request_id!==entry.key || confirmed.sender_id!==owner || !confirmed.is_mine) throw new Error('发送状态未确认')
        // Realtime, history and HTTP confirmation use the same reconciliation.
        ingest(box,[confirmed])
        window.dispatchEvent(new CustomEvent('dm-new-message'))
        window.dispatchEvent(new CustomEvent('new-dm'))
      } catch(e) {
        if (!active()) return
        // An INSERT can arrive before a failed HTTP response. In that case the
        // task has already been removed, and must not be resurrected as failed.
        if(!box.snapshot.entries.some(item=>item.key===entry.key))continue
        try {
          const rows=await getDmSendConfirmations(recipient,[entry.key])
          if(!active())return
          ingest(box,rows)
        } catch { /* preserve the original error and stable request ID */ }
        if(!active())return
        if(!box.snapshot.entries.some(item=>item.key===entry.key))continue
        const error=errorMessage(e,'发送失败，请重试')
        update(box,owner,recipient,box.snapshot.entries.map(item=>item.key===entry.key?{...item,delivery:'failed',error}:item))
        showErrorToast(error)
      }
    }
  } finally { box.running=false }
}

export function useDmOutbox(owner: string, recipient?: string) {
  const box = owner && recipient && typeof window !== 'undefined' ? getBox(owner,recipient) : null
  const snapshot = useSyncExternalStore(
    listener => { box?.listeners.add(listener); return () => { box?.listeners.delete(listener) } },
    () => box?.snapshot ?? empty,
    () => empty,
  )
  useEffect(()=>{if(box)void reconcilePending(box)},[box])
  const accept = useCallback((messages:DmMessage[]) => { if(box && boxActive(box)) ingest(box,messages) },[box])
  const recall = useCallback((id:string,at:string) => { if(box && boxActive(box)) applyDmRecall(box,id,at) },[box])
  const enqueue = (text: string): boolean => {
    if (!box || !boxActive(box) || !recipient || !text.trim()) return false
    const key='temp-'+(globalThis.crypto?.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''))
    const message:DmMessage={id:key,sender_id:owner,sender_username:getSession()?.username||'',content:text.trim(),created_at:new Date().toISOString(),recalled_at:null,is_mine:true}
    if(!update(box,owner,recipient,[...box.snapshot.entries,{key,message,delivery:'pending'}],box.snapshot.messages,true))return false
    void drain(box,owner,recipient)
    return true
  }
  const retry=(key:string)=>{
    if(!box||!boxActive(box)||!recipient||!box.snapshot.entries.some(e=>e.key===key&&e.delivery==='failed'))return
    update(box,owner,recipient,box.snapshot.entries.map(e=>e.key===key?{...e,delivery:'pending',error:undefined}:e))
    void drain(box,owner,recipient)
  }
  const remove=(key:string)=>{
    if(!box||!boxActive(box)||!recipient)return
    update(box,owner,recipient,box.snapshot.entries.filter(e=>e.key!==key||e.delivery!=='failed'))
  }
  const displayed:OutboxEntry[]=[
    ...snapshot.messages.map(message=>({key:box?.keys.get(message.id)??message.id,message,delivery:'sent' as const})),
    ...snapshot.entries,
  ].sort((a,b)=>Date.parse(a.message.created_at)-Date.parse(b.message.created_at))
  return {...snapshot,displayed,ingest:accept,recall,enqueue,retry,remove}
}
