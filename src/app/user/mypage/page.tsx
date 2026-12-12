'use client'

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import WikiContent from '@/components/WikiContent'
import { getSession } from '@/lib/auth'
import { isOfflineConnection } from '@/lib/offline'
import { getPinyinInitials, loadPinyinInitialsFromDB } from '@/lib/people'
import { supabase } from '@/lib/supabase'
import { communityUsers, isGhostUser } from '@/lib/ghost-users'
import type { UserSession } from '@/lib/auth'
import { HeaderBar } from './_components/HeaderBar'
import { StatsStrip } from './_components/StatsStrip'
import { HomeTab } from './_components/HomeTab'
import { PostsTab, ArticlesTab, FollowsTab } from './_components/ListTabs'
import { PacksTab } from './_components/PacksTab'
import type {
    Tab, FollowState, PrivacyLevel, PrivacySettings,
    DailyPoints, UserStats, ForumPostItem, PlazaArticleItem, FollowUser, UserProfile,
} from './_components/types'
import { UUID_RE, canViewPrivacy, nextPrivacyLevel } from './_components/types'
import { BASE_PATH } from '@/lib/constants'
import { formatDateShort } from '@/lib/forum'
import { showWarningToast } from '@/lib/toast'
import styles from '@/styles/mypage.module.css'

/* ==============================================================
   用户主页 — 外层包裹 Suspense（useSearchParams 需要）
   ============================================================== */

export default function UserMypagePage() {
    return (
        <Suspense fallback={<div className={styles.loadingState}><FaIcon name="spinner" spin /> 加载中…</div>}>
            <UserMypage />
        </Suspense>
    )
}

function subscribeConnection(notify: () => void) {
    window.addEventListener('online', notify)
    window.addEventListener('offline', notify)
    return () => { window.removeEventListener('online', notify); window.removeEventListener('offline', notify) }
}

function UserMypage() {
    const offline = useSyncExternalStore(subscribeConnection, isOfflineConnection, () => false)
    return <UserMypageContent key={offline ? 'offline' : 'online'} offline={offline} />
}

function UserMypageContent({ offline }: { offline: boolean }) {
    const router = useRouter()
    const searchParams = useSearchParams()
    const [session] = useState<UserSession | null>(getSession())
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    const [profile, setProfile] = useState<UserProfile | null>(null)
    const [stats, setStats] = useState<UserStats | null>(null)
    const [dailyPoints, setDailyPoints] = useState<DailyPoints[]>([])
    const [followState, setFollowState] = useState<FollowState>('none')
    const [initials, setInitials] = useState('')
    const [privacy, setPrivacy] = useState<PrivacySettings>({
        heatmap: 'public', stats: 'public', posts: 'public', articles: 'public', follows: 'public',
    })

    // tab 数据
    const [posts, setPosts] = useState<ForumPostItem[]>([])
    const [articles, setArticles] = useState<PlazaArticleItem[]>([])
    const [benben, setBenben] = useState<{ id: string; content: string; created_at: string }[]>([])
    const [hasMorePosts, setHasMorePosts] = useState(false)
    const [hasMoreArticles, setHasMoreArticles] = useState(false)
    const [hasMoreBenben, setHasMoreBenben] = useState(false)
    const [followers, setFollowers] = useState<FollowUser[]>([])
    const [following, setFollowing] = useState<FollowUser[]>([])
    const [followsSubTab, setFollowsSubTab] = useState<'following' | 'followers'>('following')

    const [activeTab, setActiveTab] = useState<Tab>('home')
    const [tabLoading, setTabLoading] = useState(false)

    // 直接订阅 Next Router 的查询参数，确保同页 push/replace 和侧栏 Link 都能触发更新
    const urlUser = searchParams.get('user') || null
    const urlCommentId = searchParams.get('comment') || null
    const queryString = searchParams.toString()

    // 防止重复加载
    const loadedUserRef = useRef('')
    // 防止旧用户的异步请求在新用户页面上回写状态
    const profileRequestIdRef = useRef(0)

    // 初始化 session
    useEffect(() => {
        if (!session && !offline) { router.push('/'); return }
        loadPinyinInitialsFromDB()
    }, [router, session, offline])

    const loadProfileData = useCallback(async (username: string) => {
        const requestId = profileRequestIdRef.current + 1
        profileRequestIdRef.current = requestId
        setLoading(true)
        setError('')
        // 重置 tab 数据
        setPosts([])
        setArticles([])
        setBenben([])
        setHasMorePosts(false)
        setHasMoreArticles(false)
        setHasMoreBenben(false)
        setFollowers([])
        setFollowing([])
        try {
            // 1. 拉取基本信息（UUID → 按 ID 定位；否则按用户名，兼容旧链接）
            const isUuid = UUID_RE.test(username)
            const [profileRes] = await Promise.all([
                isUuid
                    ? supabase.rpc('get_user_profile_by_id', { p_user_id: username })
                    : supabase.rpc('get_user_profile', { p_username: username }),
                loadPinyinInitialsFromDB(),
            ])

            if (profileRequestIdRef.current !== requestId) return
            if (profileRes.error) throw profileRes.error
            const p = (profileRes.data as UserProfile | null) ?? null
            if (!p || (isGhostUser(p.id) && session?.userId !== p.id)) { setError('用户不存在'); setLoading(false); loadedUserRef.current = ''; return }
            setProfile(p)
            setPrivacy({
                heatmap: p.privacy_heatmap,
                stats: p.privacy_stats,
                posts: p.privacy_posts,
                articles: p.privacy_articles ?? 'public',
                follows: p.privacy_follows,
            })
            setInitials(getPinyinInitials(p.name ?? ''))

            // Public snapshot already contains the profile and content. Following,
            // identity-dependent statistics and heatmap are intentionally online-only.
            if (offline) {
                setFollowState('none')
                setStats(null)
                setDailyPoints([])
                setLoading(false)
                return
            }

            // Check mutual-follow state before requesting privacy-controlled data.
            const { data: followData } = await supabase.rpc('get_follow_state', { p_target_username: p.username })
            const viewerFollowState = (followData as { state: FollowState } | null)?.state ?? 'none'
            if (profileRequestIdRef.current !== requestId) return
            setFollowState(viewerFollowState)

            const viewerIsSelf = session?.userId === p.id
            const canView = (level: PrivacyLevel) =>
                viewerIsSelf || level === 'public' || (level === 'friends' && viewerFollowState === 'mutual')
            const [statsRes, dailyRes] = await Promise.all([
                canView(p.privacy_stats) ? supabase.rpc('get_user_stats', { p_user_id: p.id }) : Promise.resolve({ data: null, error: null }),
                canView(p.privacy_heatmap) ? supabase.rpc('get_user_daily_points_from_tx', { p_user_id: p.id, p_days: 14 }) : Promise.resolve({ data: null, error: null }),
            ])

            if (profileRequestIdRef.current !== requestId) return
            if (statsRes.data) {
                const d = statsRes.data as Record<string, number>
                setStats({
                    currentPoints: d.total_points ?? 0,
                    postsCount: d.posts_count ?? 0,
                    articlesCount: d.articles_count ?? 0,
                    commentsCount: d.comments_count ?? 0,
                    pageEditsCount: d.page_edits_count ?? 0,
                    wishesCount: d.wishes_count ?? 0,
                })
            } else {
                setStats(null)
            }
            if (profileRequestIdRef.current !== requestId) return
            if (dailyRes.data) {
                setDailyPoints((dailyRes.data as { date: string; points: number }[]).map(d => ({ date: d.date.slice(5), points: d.points })))
            } else {
                setDailyPoints([])
            }

        } catch (e) {
            if (profileRequestIdRef.current !== requestId) return
            setError(e instanceof Error ? e.message : '加载失败')
        }
        if (profileRequestIdRef.current === requestId) setLoading(false)
    }, [session, offline])

    // URL 或 session 变化 → 加载数据
    useEffect(() => {
        if (!session && !offline) return
        const username = urlUser || session?.username
        if (!username) return
        if (loadedUserRef.current === username) return
        loadedUserRef.current = username

        setProfile(null)
        setStats(null)
        setDailyPoints([])
        setFollowState('none')
        setPosts([])
        setArticles([])
        setFollowers([])
        setFollowing([])
        setActiveTab('home')
        setLoading(true)
        setError('')

        loadProfileData(username)
    }, [urlUser, session, offline, loadProfileData])

    const loadPosts = useCallback(async (username: string, offset = 0) => {
        const requestKey = loadedUserRef.current
        const { data, error } = await supabase.rpc('get_user_forum_posts', { p_username: username, p_limit: 50, p_offset: offset })
        if (loadedUserRef.current !== requestKey) return
        if (error) throw error
        if (data) { setPosts(prev => offset ? [...prev, ...data as ForumPostItem[]] : data as ForumPostItem[]); setHasMorePosts(data.length === 50) }
    }, [])

    const loadArticles = useCallback(async (username: string, offset = 0) => {
        const requestKey = loadedUserRef.current
        const { data, error } = await supabase.rpc('get_user_plaza_articles', { p_username: username, p_limit: 50, p_offset: offset })
        if (loadedUserRef.current !== requestKey) return
        if (error) throw error
        if (data) { setArticles(prev => offset ? [...prev, ...data as PlazaArticleItem[]] : data as PlazaArticleItem[]); setHasMoreArticles(data.length === 50) }
    }, [])

    const loadBenben = useCallback(async (userId: string, offset = 0) => {
        const requestKey = loadedUserRef.current
        const { data, error } = await supabase.rpc('get_user_benben', { p_user_id: userId, p_offset: offset })
        if (loadedUserRef.current !== requestKey) return
        if (error) throw error
        if (data) { setBenben(prev => offset ? [...prev, ...data] : data); setHasMoreBenben(data.length === 50) }
    }, [])

    const loadFollows = useCallback(async (username: string) => {
        const requestKey = loadedUserRef.current
        const [fingRes, fersRes] = await Promise.all([
            supabase.rpc('get_user_following', { p_username: username }),
            supabase.rpc('get_user_followers', { p_username: username }),
        ])
        if (loadedUserRef.current !== requestKey) return
        if (fingRes.error) throw fingRes.error
        if (fersRes.error) throw fersRes.error
        if (fingRes.data) setFollowing(communityUsers(fingRes.data as FollowUser[]))
        if (fersRes.data) setFollowers(communityUsers(fersRes.data as FollowUser[]))
    }, [])

    // tab 切换时加载对应数据
    const handleTabSelect = useCallback((tab: Tab) => {
        if (offline && (tab === 'follows' || tab === 'packs')) return
        setActiveTab(tab)
        if (!profile) return
        const viewerIsSelf = !offline && session?.userId === profile.id
        const visibility = tab === 'posts' || tab === 'benben' ? privacy.posts : tab === 'articles' ? privacy.articles : privacy.follows
        if ((tab === 'posts' || tab === 'benben' || tab === 'articles' || tab === 'follows') &&
            !canViewPrivacy(visibility, viewerIsSelf, followState === 'mutual')) {
            setPosts([])
            setArticles([])
            setFollowers([])
            setFollowing([])
            return
        }
        const needsLoad =
            (tab === 'posts' && posts.length === 0) ||
            (tab === 'benben' && benben.length === 0) ||
            (tab === 'articles' && articles.length === 0) ||
            (tab === 'follows' && following.length === 0 && followers.length === 0)
        if (!needsLoad) return
        setTabLoading(true)
        const p = (() => {
            if (tab === 'posts') return loadPosts(profile.username)
            if (tab === 'articles') return loadArticles(profile.username)
            if (tab === 'benben') return loadBenben(profile.id)
            if (tab === 'follows') return loadFollows(profile.username)
            return Promise.resolve()
        })()
        p?.catch(() => setError('加载失败，请重试')).finally(() => setTabLoading(false))
    }, [profile, session, offline, privacy, followState, posts.length, benben.length, articles.length, following.length, followers.length, loadPosts, loadBenben, loadArticles, loadFollows])

    const privacyPending = useRef(new Set<keyof PrivacySettings>())
    const togglePrivacy = useCallback(async (section: keyof PrivacySettings) => {
        if(privacyPending.current.has(section)) return
        privacyPending.current.add(section)
        const previous=privacy[section]
        const next = nextPrivacyLevel(previous)
        setPrivacy(prev => ({ ...prev, [section]: next }))
        try {
            const {data,error}=await supabase.rpc('update_privacy', { p_section: section, p_level: next })
            if(error) throw error
            if(data?.success!==true) throw new Error(data?.message || '修改失败')
        } catch(e) {
            setPrivacy(prev=>({...prev,[section]:previous}))
            showWarningToast((e as {message?:string})?.message || '隐私设置修改失败')
        } finally {privacyPending.current.delete(section)}
    }, [privacy])

    const handleFollowToggle = useCallback(async () => {
        if (!profile) return
        if (followState === 'none') {
            const { data } = await supabase.rpc('follow_user', { p_target_username: profile.username })
            if ((data as { success: boolean })?.success) setFollowState('following')
        } else {
            const { data } = await supabase.rpc('unfollow_user', { p_target_username: profile.username })
            if ((data as { success: boolean })?.success) setFollowState('none')
        }
    }, [profile, followState])

    if (!session && !offline) return null
    const targetKey = urlUser || session?.username
    const isSelf = !offline && !!profile && session?.userId === profile.id

    return (
        <div className={styles.page}>
            {!targetKey && offline ? (
                <div className={styles.placeholderTab}><p className={styles.placeholderText}>离线展示没有登录身份，请从社区内容中的用户名进入用户主页。</p></div>
            ) : loading && !profile ? (
                <div className={styles.loadingState}>
                    <FaIcon name="spinner" spin /> 加载中…
                </div>
            ) : error ? (
                <div className={styles.errorState}>
                    <p>{error}</p>
                    <button className={styles.retryBtn} onClick={() => targetKey && loadProfileData(targetKey)}>重试</button>
                </div>
            ) : profile ? (
                <>
                    <HeaderBar
                        profile={profile}
                        readOnly={offline}
                        initials={initials}
                        isSelf={isSelf}
                        followState={followState}
                        onFollowToggle={handleFollowToggle}
                    />

                    <div className={styles.bar}>
                        <div className={styles.tabs}>
                            <TabBtn tab="home"    label="用户主页" activeTab={activeTab} onSelect={handleTabSelect} />
                            <TabBtn tab="posts"   label="帖子"     activeTab={activeTab} onSelect={handleTabSelect} />
                            <TabBtn tab="benben" label="犇犇" activeTab={activeTab} onSelect={handleTabSelect} />
                            <TabBtn tab="articles" label="文章"   activeTab={activeTab} onSelect={handleTabSelect} />
                            {!offline && <TabBtn tab="follows" label="关注" activeTab={activeTab} onSelect={handleTabSelect} />}
                            {!offline && <TabBtn tab="packs" label="表情包" activeTab={activeTab} onSelect={handleTabSelect} />}
                            <button type="button" className={styles.tab} onClick={() => router.push("/wiki/changes?author=" + encodeURIComponent(profile.id))}>Wiki 贡献</button>
                        </div>
                        {stats && (
                            <div className={styles.barStatsWrap}>
                                <StatsStrip
                                    stats={stats}
                                    isSelf={isSelf}
                                    isMutual={followState === 'mutual'}
                                    visibility={privacy.stats}
                                    onToggleVisibility={isSelf ? () => togglePrivacy('stats') : undefined}
                                />
                            </div>
                        )}
                    </div>

                    {activeTab === 'home' && (
                        <HomeTab
                            isSelf={isSelf}
                            isMutual={followState === 'mutual'}
                            profile={profile}
                            readOnly={offline}
                            dailyPoints={dailyPoints}
                            privacy={privacy}
                            onTogglePrivacy={togglePrivacy}
                            stats={stats}
                            commentAnchorKey={urlCommentId ?? queryString}
                        />
                    )}
                    {activeTab === 'posts' && (
                        <>
                        <PostsTab
                            posts={posts}
                            loading={tabLoading}
                            isSelf={isSelf}
                            isMutual={followState === 'mutual'}
                            visibility={privacy.posts}
                            onToggleVisibility={isSelf ? () => togglePrivacy('posts') : undefined}
                        />
                        {hasMorePosts && <button disabled={tabLoading} onClick={() => { setTabLoading(true); void loadPosts(profile.username, posts.length).catch(() => showWarningToast('加载失败，请重试')).finally(() => setTabLoading(false)) }}>加载更多</button>}
                        </>
                    )}
                    {activeTab === 'articles' && (
                        <>
                        <ArticlesTab
                            articles={articles}
                            loading={tabLoading}
                            isSelf={isSelf}
                            isMutual={followState === 'mutual'}
                            visibility={privacy.articles}
                            onToggleVisibility={isSelf ? () => togglePrivacy('articles') : undefined}
                        />
                        {hasMoreArticles && <button disabled={tabLoading} onClick={() => { setTabLoading(true); void loadArticles(profile.username, articles.length).catch(() => showWarningToast('加载失败，请重试')).finally(() => setTabLoading(false)) }}>加载更多</button>}
                        </>
                    )}
                    {activeTab === 'benben' && (
                        <div className={styles.tabContent}>
                            {!canViewPrivacy(privacy.posts, isSelf, followState === 'mutual') ? (
                                <div className={styles.placeholderTab}><div className={styles.placeholderIcon}><FaIcon name="key" /></div><p className={styles.placeholderText}>对方未公开犇犇列表</p></div>
                            ) : tabLoading ? (
                                <div className={styles.placeholderTab}><div className={styles.placeholderIcon}><FaIcon name="spinner" spin /></div><p className={styles.placeholderText}>加载中…</p></div>
                            ) : benben.length === 0 ? (
                                <div className={styles.placeholderTab}><div className={styles.placeholderIcon}><FaIcon name="laugh-beam" /></div><p className={styles.placeholderText}>暂无犇犇</p></div>
                            ) : benben.map(item => (
                                <div key={item.id} className={styles.listCard}>
                                    <div className={styles.listCardBody}><WikiContent content={item.content} contextUserId={profile.id} className="wiki-body" /></div>
                                    <a href={`${BASE_PATH}/?benben=${item.id}#benben-${item.id}`} className={styles.listCardDate}>{formatDateShort(item.created_at)} · 查看犇犇</a>
                                </div>
                            ))}
                            {hasMoreBenben && <button disabled={tabLoading} onClick={() => { setTabLoading(true); void loadBenben(profile.id, benben.length).catch(() => showWarningToast('加载失败，请重试')).finally(() => setTabLoading(false)) }}>加载更多</button>}
                        </div>
                    )}
                    {activeTab === 'packs' && (
                        <PacksTab username={profile.username} isSelf={isSelf} />
                    )}
                    {activeTab === 'follows' && (
                        <FollowsTab
                            following={following}
                            followers={followers}
                            loading={tabLoading}
                            isSelf={isSelf}
                            isMutual={followState === 'mutual'}
                            visibility={privacy.follows}
                            onToggleVisibility={isSelf ? () => togglePrivacy('follows') : undefined}
                            activeSubTab={followsSubTab}
                            onSubTabChange={setFollowsSubTab}
                        />
                    )}
                </>
            ) : null}
        </div>
    )
}

function TabBtn({ tab, label, activeTab, onSelect }: {
    tab: Tab; label: string; activeTab: Tab; onSelect: (t: Tab) => void
}) {
    return (
        <button
            className={`${styles.tab} ${activeTab === tab ? styles.tabActive : ''}`}
            onClick={() => onSelect(tab)}
        >
            {label}
        </button>
    )
}
