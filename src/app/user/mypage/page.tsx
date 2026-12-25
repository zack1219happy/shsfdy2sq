'use client'

import {bountyCards} from '@/lib/api/bounty'
import CommunityLoading from '@/components/CommunityLoading'
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import WikiContent from '@/components/WikiContent'
import { getSession, getSessionIdentity } from '@/lib/auth'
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
import { formatDateShort } from '@/lib/datetime'
import { errorMessage, showErrorToast } from '@/lib/toast'
import { sharedIntentQueue } from '@/lib/intent-queue'
import styles from '@/styles/mypage.module.css'

/* ==============================================================
   用户主页 — 外层包裹 Suspense（useSearchParams 需要）
   ============================================================== */

export default function UserMypagePage() {
    return (
        <Suspense fallback={<CommunityLoading />}>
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
    const target = useSearchParams().get('user') || ''
    return <UserMypageContent key={(offline ? 'offline:' : 'online:') + target} offline={offline} />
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
    const [followDisplay, setFollowDisplay] = useState<FollowState | null>(null)
    const followQueue = sharedIntentQueue<FollowState>('follow', session?.userId,getSessionIdentity(session))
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
                setProfile(p)
                setFollowState('none')
                setStats(null)
                setDailyPoints([])
                setLoading(false)
                return
            }

            // Check mutual-follow state before requesting privacy-controlled data.
            const { data: followData, error: followError } = await followQueue.readConsistent(p.id,async()=>supabase.rpc('get_follow_state', { p_target_username: p.username }),()=>getSessionIdentity()===getSessionIdentity(session)&&profileRequestIdRef.current===requestId)
            if (profileRequestIdRef.current !== requestId || getSessionIdentity()!==getSessionIdentity(session)) return
            if (followError) throw followError
            const viewerFollowState = (followData as { state: FollowState } | null)?.state ?? 'none'
            setFollowState(viewerFollowState)
            setProfile(p)


        } catch (e) {
            if (profileRequestIdRef.current !== requestId) return
            setError(e instanceof Error ? e.message : '加载失败')
        }
        if (profileRequestIdRef.current === requestId) setLoading(false)
    }, [session, offline, followQueue])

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
        setFollowDisplay(null)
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
        const [{ data, error },bounties] = await Promise.all([supabase.rpc('get_user_forum_posts', { p_username: username, p_limit: 50, p_offset: offset }), bountyCards()])
        if (loadedUserRef.current !== requestKey) return
        if (error) throw error
        if (data) { const rows=(data as ForumPostItem[]).map(p=>({...p,bounty:bounties[p.id]}));setPosts(prev => offset ? [...prev,...rows] : rows); setHasMorePosts(data.length === 50) }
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
            showErrorToast((e as {message?:string})?.message || '隐私设置修改失败')
        } finally {privacyPending.current.delete(section)}
    }, [privacy])

    useEffect(() => {
        if (!profile || offline || !session) return
        const id = profile.id
        return followQueue.observe(id, (desired, confirmed, pending) => {
            setFollowState(confirmed)
            setFollowDisplay(pending ? desired : null)
        })
    }, [profile, offline, session, followQueue])

    // Permissions are based only on server-confirmed relationship, never preview.
    useEffect(() => {
        if (!profile || offline || !session) return
        let active = true
        const canView = (level: PrivacyLevel) => canViewPrivacy(level, session.userId === profile.id, followState === 'mutual')
        Promise.all([
            canView(privacy.stats) ? supabase.rpc('get_user_stats', {p_user_id:profile.id}) : Promise.resolve({data:null,error:null}),
            canView(privacy.heatmap) ? supabase.rpc('get_user_daily_points_from_tx', {p_user_id:profile.id,p_days:14}) : Promise.resolve({data:null,error:null}),
        ]).then(([statsRes,dailyRes]) => {
            if (!active || getSessionIdentity() !== getSessionIdentity(session)) return
            if(statsRes.error)showErrorToast(errorMessage(statsRes.error,'加载个人主页统计失败'))
            if(dailyRes.error)showErrorToast(errorMessage(dailyRes.error,'加载积分统计失败'))
            const d = statsRes.data as Record<string,number> | null
            if(!statsRes.error)setStats(d ? {currentPoints:d.total_points??0,postsCount:d.posts_count??0,articlesCount:d.articles_count??0,commentsCount:d.comments_count??0,pageEditsCount:d.page_edits_count??0,wishesCount:d.wishes_count??0} : null)
            if(!dailyRes.error)setDailyPoints((dailyRes.data as {date:string;points:number}[] | null ?? []).map(row=>({date:row.date.slice(5),points:row.points})))
        }).catch(() => { if(active) showErrorToast('个人主页统计刷新失败') })
        return () => {active=false}
    }, [profile,session,offline,followState,privacy.stats,privacy.heatmap])

    const mutual = followState === 'mutual'
    const previousMutual = useRef(mutual)
    const selectTabRef = useRef(handleTabSelect)
    useEffect(() => { selectTabRef.current = handleTabSelect }, [handleTabSelect])
    useEffect(() => {
        if (previousMutual.current === mutual) return
        previousMutual.current = mutual
        // Newly visible tabs load immediately; existing render guards hide revoked data.
        const timer = setTimeout(() => selectTabRef.current(activeTab),0)
        return () => clearTimeout(timer)
    }, [mutual, activeTab])

    const handleFollowToggle = () => {
        if (!profile || offline || !session) return
        const owner = session.userId
        followQueue.change(profile.id, followState, value => value === 'none' ? 'following' : 'none', {
            canContinue: () => getSession()?.userId === owner && getSessionIdentity() === getSessionIdentity(session),
            equivalent:(a,b)=>(a==='none')===(b==='none'),
            commit: async (_from, desired) => {
                const {data,error} = await supabase.rpc(desired === 'none' ? 'unfollow_user' : 'follow_user', {p_target_username:profile.username})
                if(error) throw error
                if(!data?.success) throw new Error(data?.message || '关注操作失败')
                return desired
            },
            read: async () => {
                const {data,error} = await supabase.rpc('get_follow_state',{p_target_username:profile.username})
                if(error) throw error
                const state = (data as {state:FollowState}|null)?.state
                if(!state || !['none','following','mutual'].includes(state)) throw new Error('无法读取关注状态')
                return state
            },
            publish: () => {},
            onError: e=>showErrorToast(errorMessage(e,'关注操作失败，请重试')),
        })
    }

    if (!session && !offline) return null
    const targetKey = urlUser || session?.username
    const isSelf = !offline && !!profile && session?.userId === profile.id

    return (
        <div className={styles.page}>
            {!targetKey && offline ? (
                <div className={styles.placeholderTab}><p className={styles.placeholderText}>离线展示没有登录身份，请从社区内容中的用户名进入用户主页。</p></div>
            ) : loading && !profile ? (
                <CommunityLoading />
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
                        followState={followDisplay ?? followState}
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
                        {hasMorePosts && <button disabled={tabLoading} onClick={() => { setTabLoading(true); void loadPosts(profile.username, posts.length).catch(() => showErrorToast('加载失败，请重试')).finally(() => setTabLoading(false)) }}>加载更多</button>}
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
                        {hasMoreArticles && <button disabled={tabLoading} onClick={() => { setTabLoading(true); void loadArticles(profile.username, articles.length).catch(() => showErrorToast('加载失败，请重试')).finally(() => setTabLoading(false)) }}>加载更多</button>}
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
                            {hasMoreBenben && <button disabled={tabLoading} onClick={() => { setTabLoading(true); void loadBenben(profile.id, benben.length).catch(() => showErrorToast('加载失败，请重试')).finally(() => setTabLoading(false)) }}>加载更多</button>}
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
