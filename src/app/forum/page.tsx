'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useListSearch } from '@/components/ListSearch'
import CommunityTime from '@/components/CommunityTime'
import { errorMessage, showErrorToast } from '@/lib/toast'
import { isAdminRole } from '@/lib/permissions'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMenuSource } from '@/components/ContextMenu'
import FaIcon from '@/components/FaIcon'
import RememberScroll from '@/components/RememberScroll'
import { CardLink } from '@/components/CardLink'
import { getSession, getSessionIdentity } from '@/lib/auth'
import { PRIVATE_DATA_CLEARED } from '@/lib/private-client-data'
import { fetchForumPosts, searchForumPosts, fetchLikedPostIds, togglePinForumPost } from '@/lib/api/forum'
import type { ForumPost } from '@/types/gist'
import { bountyCards } from '@/lib/api/bounty'
import { UserName } from '@/components/UserName'
import styles from '@/styles/forum.module.css'

let cachedForum: { identity: string; posts: ForumPost[]; liked: string[]; loadKey: string } | null = null
if(typeof window!=='undefined') window.addEventListener(PRIVATE_DATA_CLEARED,()=>{cachedForum=null})

/* ==============================================================
   论坛列表页
   ============================================================== */

export default function ForumListPage() {
  const searchParams = useSearchParams()
  const cached = typeof window !== 'undefined' && cachedForum?.identity === getSessionIdentity() ? cachedForum : null
  const [posts, setPosts] = useState<ForumPost[]>(() => cached?.posts ?? [])
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set(cached?.liked ?? []))
  const [loadedKey, setLoadedKey] = useState<string | null>(() => cached?.loadKey ?? null)
  const [error, setError] = useState<string | null>(null)
  const searchQuery = searchParams.get('q') ?? ''

  const [retry, setRetry] = useState(0)
  const requestVersion = useRef(0)

  const tab = searchParams.get('my') ? 'my' : searchParams.get('liked') ? 'liked' : 'all'
  const query = searchQuery.trim()
  const loadKey = JSON.stringify([tab, query])
  const loading = loadedKey !== loadKey

  const loadPosts = useCallback(() => {
    const controller = new AbortController()
    const owner = getSessionIdentity()
    const versionRef = requestVersion
    const version = ++versionRef.current
    const active = () => !controller.signal.aborted && versionRef.current === version && getSessionIdentity() === owner
    const run = () => Promise.all([
      query ? searchForumPosts(query,controller.signal) : fetchForumPosts(false),
      tab === 'liked' ? fetchLikedPostIds() : Promise.resolve([]),
      bountyCards(),
    ])
      .then(([rows, liked, bounties]) => {
        const data=rows.map(p=>({...p,bounty:bounties[p.id]}))
        if (!active()) return
        setError(null)
        setPosts(data)
        setLikedIds(new Set(liked))
        if (owner) cachedForum = { identity: owner, posts: data, liked, loadKey }
      })
      .catch((e: Error) => { if (active()) { setPosts([]); setError(e.message) } })
      .finally(() => { if (active()) setLoadedKey(loadKey) })
    // Query changes follow input keystrokes. Do not download results for an
    // abandoned query or let an older response replace the active view.
    const timer = query ? window.setTimeout(run,200) : undefined
    if (!query) void run()
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [tab, query, loadKey])

  useEffect(() => {
    const cancel = loadPosts()
    return cancel
  }, [loadPosts, retry])

  // Server/local search has already matched the query. Apply existing tab rules.
  const filtered = useMemo(() => {
    if (loading) return []
    const session = getSession()
    if (tab === 'my') return posts.filter(p=>p.author_id===session?.userId)
    if (tab === 'liked') return posts.filter(p=>likedIds.has(p.id)&&p.author_id!==session?.userId)
    return posts
  }, [posts, loading, tab, likedIds])

  const { searchToggle, searchBar } = useListSearch(searchQuery, '搜索帖子', filtered.length, true, loading || !!error)

  return (
    <div className={styles.page}>
      <RememberScroll pageKey={`forum:${JSON.stringify([getSession()?.userId ?? '', tab, searchQuery.trim()])}`} ready={!loading} />
      <div className={styles.header}>
        <h2><FaIcon name="comments" /> 讨论区</h2>
        <div className={styles.headerActions}>
          {searchToggle}
        </div>
      </div>

      {searchBar}

      {loading && <CommunityLoading />}
      {error && <p className={styles.error} role="alert">{error} <button className={`${styles.btn} ${styles.btnOutline}`} onClick={() => setRetry(v => v + 1)}>重试</button></p>}
      {!loading && !error && filtered.length === 0 && (
        <p className={styles.empty}>
          {searchQuery.trim() ? '没有找到匹配的帖子' : '暂无讨论帖，来发第一篇吧 🚀'}
        </p>
      )}

      {!loading && !error && filtered.length > 0 && (() => {
        const pinned = filtered.filter(p => p.is_pinned)
        // 置顶帖子在下面的列表里也保留一个入口：按发帖时间排序，不把置顶抽走
        const byTime = [...filtered].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        )
        return (
          <div className={styles.list}>
            <PinnedSection posts={pinned} onRefresh={loadPosts} />
            {byTime.map(post => (
              <PostCard key={post.id} post={post} onRefresh={loadPosts} />
            ))}
          </div>
        )
      })()}
    </div>
  )
}

/* ==============================================================
   PinnedSection — 可折叠的置顶帖子区域
   折叠状态存 localStorage，置顶列表有变化时自动展开
   ============================================================== */

const PIN_KEY = 'forum_pinned_section'

function PinnedSection({ posts, onRefresh }: {
  posts: ForumPost[]
  onRefresh: () => void
}) {
  const pinKey = useMemo(() => posts.map(p => p.id).sort().join(','), [posts])
  const [collapsed, setCollapsed] = useState(false)

  // 初始化：从 localStorage 恢复，置顶有更新则展开
  useEffect(() => {
    void (async () => {
      try {
        const saved = localStorage.getItem(PIN_KEY)
        if (saved) {
          const data = JSON.parse(saved)
          if (data.pinKey === pinKey) {
            setCollapsed(data.collapsed)
            return
          }
        }
      } catch {}
      setCollapsed(false)
    })()
  }, [pinKey])

  const handleToggle = useCallback(() => {
    const next = !collapsed
    setCollapsed(next)
    try {
      localStorage.setItem(PIN_KEY, JSON.stringify({ pinKey, collapsed: next }))
    } catch {}
  }, [collapsed, pinKey])

  if (posts.length === 0) return null

  return (
    <div className={styles.pinnedSection}>
      <div
        className={styles.pinnedHeader}
        onClick={handleToggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') handleToggle() }}
      >
        <span><span style={{ fontSize: '0.72rem', opacity: 0.5 }}>{collapsed ? '▸' : '▾'}</span> 📌 {posts.length} 个置顶</span>
      </div>
      {!collapsed && posts.map(post => (
        <PostCard compact key={post.id} post={post} onRefresh={onRefresh} />
      ))}
    </div>
  )
}

function PostCard({ post, onRefresh, compact = false }: { post: ForumPost; onRefresh: () => void; compact?: boolean }) {
  const score = post.upvotes - post.downvotes
  const cardRef = useRef<HTMLDivElement>(null)
  const session = getSession()
  const isAdmin = session && isAdminRole(session.role)
  const handleTogglePin = useCallback(async () => {
    try {
      await togglePinForumPost(post.id)
      onRefresh()
    } catch (e) { showErrorToast(errorMessage(e, '置顶操作失败')) }
  }, [onRefresh, post.id])

  useMenuSource(cardRef, target => {
    if (!isAdmin || (target.closest('a,button,input,textarea,select') && !target.closest('[data-menu-trigger], [data-card-link]'))) return null
    return [{ label: post.is_pinned ? '取消置顶' : '置顶帖子', action: handleTogglePin }]
  })
  const author = <UserName username={post.author_username} userId={post.author_id} className={styles.postAuthor} />
  const time = <span><CommunityTime value={post.created_at}/></span>
  return (
    <div className={compact ? `${styles.postCard} ${styles.postCardPinned} ${styles.compactPostCard}` : styles.postCard}
      style={post.bounty?{border:"1px solid rgba(198,84,84,.48)"}:undefined} data-link-card="" ref={cardRef}>
      <div className={`${styles.postTitle} ${compact ? styles.compactPostTitle : post.is_pinned ? styles.postTitlePinned : ''}`}>
        {post.bounty&&<span className={styles.pinBadge} style={{background:"rgba(198,84,84,.10)",color:"#b95d5d"}}>悬赏</span>}
        {!compact && post.is_pinned && <span className={styles.pinBadge}>置顶</span>}
        <CardLink href={`/forum/post?id=${encodeURIComponent(post.id)}`} title={post.title} />
      </div>
      <div className={compact ? styles.compactPostMeta : styles.postMeta}>
        {compact ? <>{time}{author}</> : <>{author}{time}</>}
        {!compact && <div className={styles.postStats}>
          <span className={`${styles.statBadge} ${score > 0 ? styles.statBadgeUpvoted : ''}`}>{score > 0 ? '+' + score : score}</span>
        </div>}
      </div>
    </div>
  )
}
