'use client'

import CommunityTime from '@/components/CommunityTime'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { getSession,getSessionIdentity } from '@/lib/auth'
import { INBOX_REALTIME_CHANGED } from '@/lib/inbox-realtime'
import { Conversation, getConversations } from '@/lib/api/dm'
import { fetchAllUsers } from '@/lib/api/users'
import { COMMUNITY_REQUEST_TIMEOUT_MS, INBOX_RECONCILIATION_INTERVAL_MS } from '@/lib/network-policy'
import type { UserInfo } from '@/types/gist'
import { getPinyinInitials } from '@/lib/people'
import FaIcon from '@/components/FaIcon'
import { UserName } from '@/components/UserName'
import styles from '@/styles/dm-filepad.module.css'

export default function DmFilePad() {
  const activeConvId=useSearchParams().get('conv')

  const [conversations, setConversations] = useState<Conversation[]>([])
  const [allUsers, setAllUsers] = useState<UserInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [showNew, setShowNew] = useState(false)
  const session=getSession()
  const identity=getSessionIdentity(session)
  const [usersLoading,setUsersLoading]=useState(true)

  useEffect(()=>{
    if(!identity)return
    let active=true,pending=false,dirty=false
    let timer:ReturnType<typeof setTimeout>
    const current=()=>active&&getSessionIdentity()===identity
    const load=async()=>{
      if(!current()||document.hidden)return
      if(pending){dirty=true;return}
      pending=true
      try {const data=await getConversations();if(current())setConversations(data)}
      catch { /* retain prior list until next authorized read */ }
      finally {pending=false;if(current()){setLoading(false);if(dirty){dirty=false;void load()}}}
    }
    const schedule=()=>{
      clearTimeout(timer)
      // Realtime does not publish cross-device read/active status changes.
      timer=setTimeout(()=>{void load();schedule()},INBOX_RECONCILIATION_INTERVAL_MS)
    }
    const wake=()=>{void load()}
    const reconnect=()=>{schedule();wake()}
    const events=['new-dm','dm-new-message','focus','online']
    for(const event of events)window.addEventListener(event,wake)
    window.addEventListener(INBOX_REALTIME_CHANGED,reconnect)
    document.addEventListener('visibilitychange',wake)
    queueMicrotask(()=>{if(current()){setConversations([]);setLoading(true);wake()}})
    schedule()
    return ()=>{
      active=false;clearTimeout(timer)
      for(const event of events)window.removeEventListener(event,wake)
      window.removeEventListener(INBOX_REALTIME_CHANGED,reconnect)
      document.removeEventListener('visibilitychange',wake)
    }
  },[identity])

  // User directory is needed only when creating a conversation. It remains conditional.
  useEffect(()=>{
    if(!identity||!showNew)return
    let active=true,pending=false
    const current=()=>active&&getSessionIdentity()===identity
    const load=async()=>{
      if(!current()||document.hidden||pending)return
      pending=true
      try {const data=await fetchAllUsers(AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS));if(current())setAllUsers(data)}
      catch { /* retry at next visible refresh */ }
      finally {pending=false;if(current())setUsersLoading(false)}
    }
    const wake=()=>{void load()}
    queueMicrotask(()=>{if(current()){setUsersLoading(true);setAllUsers([]);wake()}})
    const timer=setInterval(wake,60000)
    for(const event of ['focus','online'])window.addEventListener(event,wake)
    document.addEventListener('visibilitychange',wake)
    return ()=>{active=false;clearInterval(timer);for(const event of ['focus','online'])window.removeEventListener(event,wake);document.removeEventListener('visibilitychange',wake)}
  },[identity,showNew])

  // 过滤对话
  const filteredConvs = useMemo(() => {
    if (!search.trim()) return conversations
    const q = search.toLowerCase()
    return conversations.filter(
      (c) =>
        c.other_name.toLowerCase().includes(q) ||
        c.other_username.toLowerCase().includes(q) ||
        getPinyinInitials(c.other_name).toLowerCase().includes(q),
    )
  }, [conversations, search])

  // 过滤用户（新建对话用）
  const filteredUsers = useMemo(() => {
    if (!search.trim() || !showNew) return []
    const q = search.toLowerCase()
    return allUsers.filter(
      (u) =>
        u.id !== session?.userId &&
        (u.name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          getPinyinInitials(u.name).toLowerCase().includes(q)),
    )
  }, [allUsers, search, showNew, session?.userId])

  const showUserResults = showNew && search.trim().length > 0

  return (
    <div className={styles.container}>
      {/* 标题 */}
      <div className={styles.header}>
        <FaIcon name="envelope" />
        <span>私信</span>
        <button
          className={`${styles.newBtn} ${showNew ? styles.newBtnActive : ''}`}
          onClick={() => {
            setShowNew(!showNew)
            if (!showNew) setSearch('')
          }}
          title="新建私信"
        >
          ＋
        </button>
      </div>

      {/* 搜索框 */}
      <div className={styles.searchWrap}>
        <FaIcon name="search" className={styles.searchIcon} />
        <input
          className={styles.searchInput}
          type="text"
          placeholder={showNew ? '搜索用户…' : '搜索姓名或用户名…'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus={showNew}
        />
        {search && (
          <button className={styles.searchClear} onClick={() => setSearch('')}>
            ✕
          </button>
        )}
      </div>

      {/* 对话列表 / 用户搜索结果 */}
      <div className={styles.list}>
        {loading ? (
          <p className={styles.status}>加载中…</p>
        ) : showUserResults ? (
          <>
            {usersLoading ? <p className={styles.status}>加载中…</p> : filteredUsers.length === 0 ? (
              <p className={styles.status}>无匹配用户</p>
            ) : (
              <div className={styles.userList}>
                {filteredUsers.map((u) => {
                  const existingConv = conversations.find(
                    (c) => c.other_user_id === u.id,
                  )
                  return (
                    <Link
                      key={u.id}
                      className={styles.userItem}
                      prefetch={false}
                      href={existingConv ? '/dm?conv='+encodeURIComponent(existingConv.conversation_id) : '/dm?user='+encodeURIComponent(u.id)}
                      onNavigate={() => {setShowNew(false);setSearch('')}}
                    >
                      <span className={styles.userItemName}>
                        <UserName username={u.username} userId={u.id} link={false} />
                        {existingConv && (
                          <span className={styles.userItemHint}>已有对话</span>
                        )}
                      </span>
                    </Link>
                  )
                })}
              </div>
            )}
          </>
        ) : showNew && !search.trim() ? (
          <p className={styles.status}>在上方搜索框输入姓名或用户名</p>
        ) : filteredConvs.length === 0 ? (
          <p className={styles.status}>
            {search.trim() ? '无匹配对话' : '暂无对话，点击 ＋ 发起新私信'}
          </p>
        ) : (
          filteredConvs.map((conv) => {
            const isActive = conv.conversation_id === activeConvId
            return (
              <Link
                key={conv.conversation_id}
                className={`${styles.item} ${isActive ? styles.itemActive : ''} ${conv.unread_count > 0 ? styles.itemUnread : ''}`}
                href={'/dm?conv='+encodeURIComponent(conv.conversation_id)}
                prefetch={false}
                aria-current={isActive?'page':undefined}
              >
                <div className={styles.itemTop}>
                  <span className={styles.itemName}>
                    <UserName username={conv.other_username} userId={conv.other_user_id} link={false} />
                    {conv.unread_count > 0 && (
                      <span className={styles.unreadBadge}>
                        {conv.unread_count > 99 ? '99+' : conv.unread_count}
                      </span>
                    )}
                  </span>
                  <span className={styles.itemTime}>
                    <CommunityTime value={conv.last_message_at}/>
                  </span>
                </div>
                <span className={styles.itemPreview}>
                  {conv.last_message || ''}
                </span>
              </Link>
            )
          })
        )}
      </div>
    </div>
  )
}
