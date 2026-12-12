'use client'

import CommunityTime from '@/components/CommunityTime'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { getSession } from '@/lib/auth'
import { Conversation, getConversations, getUnreadDmCount } from '@/lib/api/dm'
import { fetchAllUsers } from '@/lib/api/users'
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
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // 加载对话列表
  const load = useCallback(async () => {
    if (!getSession()) return
    try {
      const [convs, users] = await Promise.all([
        getConversations(),
        fetchAllUsers(),
      ])
      setConversations(convs)
      setAllUsers(users)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // 初始加载通过微任务触发，避免在 effect 内同步调用含 setState 的函数
    Promise.resolve().then(load)
    intervalRef.current = setInterval(load, 15000)
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [load])

  // 监听 Realtime 新消息事件
  useEffect(() => {
    const h = () => {
      load()
      getUnreadDmCount().then(() => {}).catch(() => {})
      window.dispatchEvent(new CustomEvent('new-dm'))
    }
    window.addEventListener('dm-new-message', h)
    return () => window.removeEventListener('dm-new-message', h)
  }, [load])

  const session = getSession()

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
            {filteredUsers.length === 0 ? (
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
