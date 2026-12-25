'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import FaIcon from '@/components/FaIcon'
import DeferredWikiContent from '@/components/DeferredWikiContent'
import FortuneCard from '@/components/FortuneCard'
import BenbenSection from '@/components/BenbenSection'
import { UserName } from '@/components/UserName'
import { bountyCards } from '@/lib/api/bounty'
import { fetchForumPosts } from '@/lib/api/forum'
import { fetchPlazaFeed, normalizePlazaFeedRows } from '@/lib/api/plaza'
import { useUnreadCounts } from '@/lib/unread-store'
import { fetchAgreementPage } from '@/lib/agreement-api'
import { getSession } from '@/lib/auth'
import { isOfflineConnection } from '@/lib/offline'
import { supabase } from '@/lib/supabase'
import { HOME_PREVIEW_SIZE } from '@/lib/home-feed'
import type { ForumPost } from '@/types/gist'
import type { PlazaFeedItem } from '@/types/plaza'
import { useWikiLinkSource } from '@/lib/wiki-link-source'
import { BASE_PATH } from '@/lib/constants'
import styles from '@/styles/home.module.css'

const emptyTitleMap: Record<string,string> = {}
let cachedHome: { userId: string; posts: ForumPost[]; articles: PlazaFeedItem[]; following: Set<string>; announcement: string | null } | null = null
if (typeof window !== 'undefined') window.addEventListener('user-session-changed', () => { cachedHome = null })


export default function HomePage() {
  const [session] = useState(getSession)
  const titleSlugMap=useWikiLinkSource(emptyTitleMap)
  const cached = session && cachedHome?.userId === session.userId ? cachedHome : null
  const [posts, setPosts] = useState<ForumPost[]>(() => cached?.posts ?? [])
  const [articles, setArticles] = useState<PlazaFeedItem[]>(() => cached?.articles ?? [])
  const [following, setFollowing] = useState<Set<string>>(() => cached?.following ?? new Set())
  const [announcement, setAnnouncement] = useState<string | null>(() => cached?.announcement ?? null)
  const [announcementExpanded, setAnnouncementExpanded] = useState(false)
  const {notice:unread} = useUnreadCounts()
  const [loading, setLoading] = useState(() => !cached)
  const [failed, setFailed] = useState<string[]>([])
  const [attempt, setAttempt] = useState(0)
  const [randomPages, setRandomPages] = useState<{ title: string; slug: string }[]>([])

  useEffect(() => {
    let active = true
    const next = { userId: session?.userId ?? '', posts: [] as ForumPost[], articles: [] as PlazaFeedItem[], following: new Set<string>(), announcement: null as string | null }
    const accept = () => {
      if (!active) return
      setPosts(next.posts);setArticles(next.articles);setFollowing(next.following);setAnnouncement(next.announcement)
      if (session) cachedHome = next
      setFailed([]);setLoading(false)
    }
    const load = async () => {
      // The aggregated endpoint delegates to the original visibility-checked
      // RPCs. Legacy deployments, offline clients and partial failures retain
      // the individual fallback requests and their independent error states.
      if (session && !isOfflineConnection()) {
        try {
          const {data,error} = await supabase.rpc('get_home_overview',{p_limit:HOME_PREVIEW_SIZE})
          if (error || !data || !Array.isArray(data.forum) || !Array.isArray(data.plaza) || !Array.isArray(data.following)) throw new Error(error?.message ?? 'invalid overview')
          const bounties=await bountyCards()
          next.posts = (data.forum as ForumPost[]).map(p=>({...p,bounty:bounties[p.id]}))
          next.articles = normalizePlazaFeedRows(data.plaza)
          next.following = new Set(data.following.map((row:{id:string})=>row.id))
          next.announcement = typeof data.announcement === 'string' ? data.announcement : ''
          accept()
          return
        } catch { /* use independent legacy reads */ }
      }
      if (!active) return
      const tasks = [
        Promise.all([fetchForumPosts(),session?bountyCards():Promise.resolve({} as Awaited<ReturnType<typeof bountyCards>>)]).then(([rows,bounties]) => { next.posts = rows.map(p=>({...p,bounty:bounties[p.id]})).sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, HOME_PREVIEW_SIZE); if (active) setPosts(next.posts) }),
        fetchPlazaFeed(undefined, undefined, HOME_PREVIEW_SIZE, 0, false, false, 'created_at:desc', true).then(rows => { next.articles = rows; if (active) setArticles(rows) }),
        (async () => {
          if (!session || isOfflineConnection()) return
          const { data, error } = await supabase.rpc('get_user_following', { p_username: session.username })
          if (error) throw error
          next.following = new Set((data ?? []).map((row: { id: string }) => row.id))
          if (active) setFollowing(next.following)
        })(),
        fetchAgreementPage('notice').then(page => { next.announcement = page?.content ?? ''; if (active) setAnnouncement(next.announcement) }).catch(() => { if (active) setAnnouncement('') }),
      ]
      const results = await Promise.allSettled(tasks)
      if (!active) return
      if (session && results.every(result => result.status === 'fulfilled')) cachedHome = next
      setFailed(results.flatMap((r,i) => r.status === 'rejected' ? [['论坛','文章广场','关注','公告'][i]] : []))
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [attempt, session])

  useEffect(() => {
    let active = true
    const entries = Object.entries(titleSlugMap).filter(([,slug]) => slug !== 'people')
    const picks: { title: string; slug: string }[] = []
    while (entries.length && picks.length < 3) {
      const [title, slug] = entries.splice(Math.floor(Math.random() * entries.length),1)[0]
      picks.push({title,slug})
    }
    // defer client-only random selection until after hydration
    void Promise.resolve().then(() => { if (active) setRandomPages(picks) })
    return () => { active = false }
  }, [session,titleSlugMap])

  const popular = [...posts].filter(p => p.comment_count > 0).sort((a,b) => b.comment_count - a.comment_count || Date.parse(b.created_at)-Date.parse(a.created_at)).slice(0,3)

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.heroTitle}>
          {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
          <img src={`${BASE_PATH}/logo-ui.webp`} alt="" className={styles.logo} /> 上中二旦社区
        </h1>
        <p className={styles.heroSubtitle}>上海中学二旦班 · 班级知识库</p>
      </header>
      <div className={styles.homeGrid}>
        <main className={styles.mainColumn}>
          <div className={styles.welcome}>
            <div>
              <p className={styles.eyebrow}>社区首页</p>
              <h2>你好，{session ? <UserName username={session.username} userId={session.userId} hideTags /> : '同学'}</h2>
              <p>看看班里最近发生了什么。</p>
            </div>
            {!isOfflineConnection() && session && <Link prefetch={false} className={styles.noticeLink} href="/notice"><FaIcon name="bell" />{unread === null ? '通知' : unread ? `${unread} 条未读` : '通知'}</Link>}
          </div>
          <BenbenSection forum={posts} plaza={articles} following={following} relatedLoading={loading} relatedError={failed} onRetry={() => {setLoading(true);setAttempt(n=>n+1)}} />
        </main>
        <aside className={styles.rail}>
          <section id="home-announcement" className={styles.section}>
            <h2 className={styles.sectionTitle}><FaIcon name="bullhorn" /> 公告</h2>
            <div className={`${styles.card} ${styles.announcementCard}`}>
              {announcement ? <>
                <div className={announcementExpanded ? styles.announcementExpanded : styles.announcementPreview}><DeferredWikiContent format="markdown" content={announcement} className="wiki-body" /></div>
                <button className={styles.announcementToggle} aria-expanded={announcementExpanded} onClick={() => setAnnouncementExpanded(open => !open)}>{announcementExpanded ? '收起公告' : '展开公告'}</button>
              </> : <p className={styles.emptyState}>{announcement === null ? '加载中…' : '暂无公告'}</p>}
            </div>
          </section>
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}><FaIcon name="star" /> 运势抽卡</h2>
            <FortuneCard />
          </section>
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}><FaIcon name="comments" /> 近期热议</h2>
            <div className={styles.card}>
              {popular.length ? popular.map(post => <Link prefetch={false} className={styles.listItem} key={post.id} href={`/forum/post?id=${post.id}`}><span className={styles.itemTitle}>{post.bounty?'悬赏 · ':''}{post.title}</span><span className={styles.itemMeta}>{post.comment_count} 回复</span></Link>) : <p className={styles.emptyState}>{loading ? '加载中…' : '暂无热议'}</p>}
              <Link prefetch={false} href="/forum" className={styles.moreLink}>进入论坛 →</Link>
            </div>
          </section>
          <section className={styles.section}>
            <h2 className={styles.sectionTitle}><FaIcon name="dice" /> 随机 Wiki 页面</h2>
            <div className={styles.card}>
              {randomPages.map(page => <Link prefetch={false} className={styles.listItem} key={page.slug} href={`/wiki/page?slug=${encodeURIComponent(page.slug)}`}><span className={styles.wikiTitle}>{page.title}</span></Link>)}
              <Link prefetch={false} href="/wiki" className={styles.moreLink}>浏览 Wiki →</Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
