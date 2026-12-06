'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { HOME_VISIBLE_SIZE, mergeHomeFeed, type HomeFeedFilter } from '@/lib/home-feed'
import type { ForumPost } from '@/types/gist'
import type { PlazaFeedItem } from '@/types/plaza'
import { UUID_RE } from '@/lib/constants'
import FaIcon from '@/components/FaIcon'
import RememberScroll from '@/components/RememberScroll'
import DeferredWikiContent from '@/components/DeferredWikiContent'
import { UserName } from '@/components/UserName'
import { createBenben, deleteBenben, fetchBenbenById, fetchBenbenFeed, toggleBenbenLike } from '@/lib/api/benben'
import { formatDate } from '@/lib/forum'
import { getSession } from '@/lib/auth'
import { isOfflineConnection } from '@/lib/offline'
import { showWarningToast } from '@/lib/toast'
import { BENBEN_MAX_LENGTH, type BenbenPost } from '@/types/benben'
import styles from '@/styles/benben.module.css'

/** CodeMirror 不能 SSR，和评论区一样按需加载 */
const MarkdownEditor = dynamic(
  () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
  { ssr: false, loading: () => <div className={styles.editorLoading}>加载编辑器…</div> },
)

/* ==============================================================
   犇犇 — 首页底部的碎碎念

   一条犇犇 = 一段 Markdown（支持 [[…]]、@、表情包）。
   点「回复」会把整条犇犇作为引用行 `|| @作者: 内容` 追加到编辑器。
   每日第一条获得 2 积分，由数据库侧完成。
   ============================================================== */

interface Props {
  forum: ForumPost[]
  plaza: PlazaFeedItem[]
  following: ReadonlySet<string>
  relatedLoading: boolean
  relatedError: string[]
  onRetry: () => void
}

const FILTERS: {value: HomeFeedFilter; label: string}[] = [
  {value:'all',label:'全部'}, {value:'following',label:'关注'},
  {value:'forum',label:'帖子'}, {value:'plaza',label:'文章'}, {value:'benben',label:'犇犇'},
]
let cachedBenben: { userId: string; posts: BenbenPost[]; cursor: BenbenPost | undefined; hasMore: boolean } | null = null

export default function BenbenSection({forum, plaza, following, relatedLoading, relatedError, onRetry}: Props) {
  const userId = getSession()?.userId
  const readonly = isOfflineConnection() || !userId
  const cached = userId && cachedBenben?.userId === userId ? cachedBenben : null
  const [filter,setFilter] = useState<HomeFeedFilter>('all')
  const [visible,setVisible] = useState(HOME_VISIBLE_SIZE)
  const [draft, setDraft] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  const [posts, setPosts] = useState<BenbenPost[]>(() => cached?.posts ?? [])
  const [loading, setLoading] = useState(() => !cached)
  const [error, setError] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(() => cached?.hasMore ?? false)
  const composerRef = useRef<HTMLDivElement>(null)
  const cursor = useRef<BenbenPost | undefined>(cached?.cursor)
  const morePending = useRef(false)

  useEffect(() => {
    if (new URLSearchParams(location.search).has('benben')) return
    try {
      const saved = sessionStorage.getItem('home-feed-filter')
      if (FILTERS.some(item => item.value === saved && (!readonly || item.value !== 'following'))) {
        const timer = window.setTimeout(() => setFilter(saved as HomeFeedFilter), 0)
        return () => clearTimeout(timer)
      }
    } catch { /* storage unavailable */ }
  }, [readonly])

  /** 首页不该被一个失败的接口刷红，这里失败就安静地显示一行提示 */
  const loadFeed = () =>
    Promise.all([
      fetchBenbenFeed(),
      (() => {
        const id = new URLSearchParams(window.location.search).get('benben')
        return id && UUID_RE.test(id)
          ? fetchBenbenById(id) : Promise.resolve(null)
      })(),
    ])
      .then(([next, target]) => {
        cursor.current = next[next.length - 1]
        setPosts(target && !next.some(post => post.id === target.id) ? [target, ...next] : next)
        setHasMore(next.length === 20)
        const currentUserId = getSession()?.userId
        if (currentUserId && !target) cachedBenben = { userId: currentUserId, posts: next, cursor: cursor.current, hasMore: next.length === 20 }
        setError(false)
        if (target) {
          setFilter('benben')
          window.setTimeout(() => document.getElementById(`benben-${target.id}`)?.scrollIntoView(), 0)
        }
      })
      .catch((e: unknown) => {
        setError(true)
        console.warn('[Benben] 加载失败', e)
      })
      .finally(() => setLoading(false))

  useEffect(() => {
    void loadFeed()
  }, [])

  /** 发射 / 删除后重新拉一次列表（不经过 loading 态，避免闪烁） */
  const refreshFeed = () => loadFeed()

  const loadMore = async () => {
    if (morePending.current || !cursor.current || !hasMore) return
    morePending.current = true
    setLoadingMore(true)
    try {
      const next = await fetchBenbenFeed(cursor.current)
      if (next.length) cursor.current = next[next.length - 1]
      setPosts((prev) => [...prev, ...next.filter((post) => !prev.some((item) => item.id === post.id))])
      setHasMore(next.length === 20)
    } catch {
      showWarningToast('加载更多犇犇失败，请重试')
    } finally {
      morePending.current = false
      setLoadingMore(false)
    }
  }

  const tooLong = draft.length > BENBEN_MAX_LENGTH
  const canSubmit = draft.trim().length > 0 && !tooLong && !submitting

  const handleSubmit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    try {
      await createBenben(draft)
      setDraft('')
      setComposerOpen(false)
      setFilter('all')
      setVisible(HOME_VISIBLE_SIZE)
      await refreshFeed()
    } catch (e) {
      showWarningToast(e instanceof Error ? e.message : '发射失败')
    } finally {
      setSubmitting(false)
    }
  }

  /** 把整条犇犇搬进编辑器，作为引用行接在最后 */
  const handleReply = (post: BenbenPost) => {
    const quoted = post.content.replace(/\s+/g, ' ').trim()
    const line = `|| @${post.author_username}: ${quoted}`
    setDraft((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n${line}` : line))
    setComposerOpen(true)
    requestAnimationFrame(() => composerRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }))
  }

  const handleLike = async (post: BenbenPost) => {
    try {
      const liked = await toggleBenbenLike(post.id)
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, liked_by_me: liked, like_count: Math.max(0, p.like_count + (liked ? 1 : -1)) }
            : p,
        ),
      )
    } catch (e) {
      showWarningToast(e instanceof Error ? e.message : '操作失败')
    }
  }

  const handleDelete = async (post: BenbenPost) => {
    if (!window.confirm('删除这条犇犇？')) return
    try {
      await deleteBenben(post.id)
      setPosts((prev) => prev.filter((p) => p.id !== post.id))
    } catch (e) {
      showWarningToast(e instanceof Error ? e.message : '删除失败')
    }
  }

  const entries = mergeHomeFeed(forum, plaza, posts, filter, following)
  const visibleEntries = filter === 'benben' ? entries : entries.slice(0, visible)

  return (
    <section id="benben" className={styles.section}>
      <RememberScroll pageKey="home" ready={!loading && !relatedLoading} />
      {/* 发射区：默认收起，让动态成为首屏主要内容；草稿保留在组件状态。 */}
      {!readonly && <div className={styles.composeHeader}>
        <button className={styles.composeTrigger} aria-expanded={composerOpen} aria-controls="benben-composer" onClick={() => setComposerOpen(open => !open)}>
          <FaIcon name="laugh-beam" />
          <span className={styles.composeLabel}>{composerOpen ? '收起犇犇编辑器' : draft ? '继续编辑犇犇' : '发射犇犇'}</span>
          <FaIcon name="chevron-down" className={composerOpen ? styles.composeChevronOpen : styles.composeChevron} />
        </button>
        <Link prefetch={false} href="/forum/new" className={styles.createLink}>发帖</Link>
        <Link prefetch={false} href="/plaza/new" className={styles.createLink}>写文章</Link>
      </div>}
      {!readonly && composerOpen && <div id="benben-composer" className={styles.composer} ref={composerRef}>
        <div className={styles.editorWrap}>
          <MarkdownEditor
            value={draft}
            onChange={setDraft}
            onSubmit={handleSubmit}
            className={styles.editorInner}
          />
        </div>
        <div className={styles.composerBar}>
          <span className={styles.hint}>支持 Markdown、@ 和表情包，Ctrl/⌘ + Enter 发射；每天第一条 +2 积分</span>
          <span className={`${styles.counter} ${tooLong ? styles.counterOver : ''}`}>
            {draft.length} / {BENBEN_MAX_LENGTH}
          </span>
          <button className={styles.submit} onClick={handleSubmit} disabled={!canSubmit}>
            {submitting ? '发射中…' : '发射'}
          </button>
        </div>
      </div>}

      <div className={styles.feedHeading}>
        <h2 className={styles.sectionTitle}>社区动态</h2>
        <span className={styles.time}>最近发布 · 时间倒序</span>
      </div>
      <div className={styles.filters} aria-label="动态分类">
        {FILTERS.filter(item=>!readonly || item.value!=='following').map(item => <button key={item.value} aria-pressed={filter === item.value}
          className={filter === item.value ? styles.filterActive : styles.filter}
          onClick={() => { setFilter(item.value);setVisible(HOME_VISIBLE_SIZE); try { sessionStorage.setItem('home-feed-filter', item.value) } catch { /* storage unavailable */ } }}>{item.label}</button>)}
      </div>
      {relatedError.length > 0 && <p className={styles.status}>{relatedError.join('、')}加载失败 <button className={styles.retry} onClick={onRetry}>重试</button></p>}
      {error && <p className={styles.status}>犇犇暂时加载不出来 <button className={styles.retry} onClick={() => {setLoading(true);void loadFeed()}}>重试</button></p>}
      {loading || relatedLoading ? <p className={styles.status}>加载中…</p> : null}
      {!loading && !relatedLoading && !entries.length && <p className={styles.status}>{filter === 'following' ? '近期暂无关注动态' : '暂无动态'}</p>}
      <div className={styles.feed}>
        {visibleEntries.map(entry => {
          if (entry.kind !== 'benben') {
            const post = entry.post
            return <article className={styles.post} key={entry.kind + entry.id}>
              <div className={styles.postMeta}><span className={styles.kind}>{entry.kind === 'forum' ? '帖子' : '文章'}</span><UserName username={post.author_username} userId={post.author_id} /><span className={styles.time}>{formatDate(post.created_at)}</span></div>
              <Link prefetch={false} className={styles.feedTitle} href={entry.kind === 'forum' ? `/forum/post?id=${entry.post.id}` : `/plaza/post?slug=${encodeURIComponent(entry.post.slug)}`}>{post.title}</Link>
              <div className={styles.feedStats}><span><FaIcon name="thumbs-up" /> {entry.kind === 'forum' ? entry.post.upvotes : entry.post.like_count}</span><span><FaIcon name="comments" /> {post.comment_count}</span><Link prefetch={false} className={styles.readMore} href={entry.kind === 'forum' ? `/forum/post?id=${entry.post.id}` : `/plaza/post?slug=${encodeURIComponent(entry.post.slug)}`}>查看详情 →</Link></div>
            </article>
          }
          const post = entry.post
          return (
            <article key={entry.kind + post.id} id={`benben-${post.id}`} className={styles.post}>
              <div className={styles.postMeta}>
                <span className={styles.kind}>犇犇</span>
                <UserName username={post.author_username} userId={post.author_id} />
                <span className={styles.time}>{formatDate(post.created_at)}</span>
              </div>

              <div className={styles.body}>
                <DeferredWikiContent
                  content={post.content}
                  holdWhileMerging={(filter === 'all' || filter === 'following') && (loading || relatedLoading)}
                  contextUserId={post.author_id}
                  className="wiki-body"
                />
              </div>

              <div className={styles.actions}>
                <button
                  className={`${styles.action} ${post.liked_by_me ? styles.actionOn : ''}`}
                  disabled={readonly}
                  onClick={() => void handleLike(post)}
                  title={post.liked_by_me ? '取消赞' : '赞'}
                >
                  <FaIcon name="thumbs-up" />
                  {post.like_count > 0 && <span>{post.like_count}</span>}
                </button>
                {!readonly && <button className={styles.action} onClick={() => handleReply(post)} title="回复">
                  <FaIcon name="reply" /> 回复
                </button>}
                {!readonly && post.can_delete && (
                  <button className={styles.danger} onClick={() => void handleDelete(post)}>
                    删除
                  </button>
                )}
              </div>
            </article>
          )
        })}
        {filter !== 'benben' && entries.length > visible && <button data-scroll-load-more className={styles.moreButton} onClick={() => setVisible(n => n + HOME_VISIBLE_SIZE)}>展开更多近期动态</button>}
        {filter === 'benben' && hasMore && <button data-scroll-load-more className={styles.moreButton} onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? '加载中…' : '加载更多犇犇'}</button>}
        {filter !== 'benben' && <div className={styles.feedEnd}>首页展示近期动态 · <Link prefetch={false} href="/forum">完整论坛</Link> · <Link prefetch={false} href="/plaza">完整文章广场</Link> · <button onClick={() => setFilter('benben')}>全部犇犇</button></div>}
      </div>
    </section>
  )
}
