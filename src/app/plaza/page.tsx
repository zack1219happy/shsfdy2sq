'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { plazaArticleHref, plazaCollectionHref } from '@/lib/plaza-routes'
import { useListSearch } from '@/components/ListSearch'
import CommunityTime from '@/components/CommunityTime'
import PlazaArticleCard from '@/components/PlazaArticleCard'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import RememberScroll from '@/components/RememberScroll'
import { CardLink } from '@/components/CardLink'
import { renderMarkdown } from '@/lib/markdown'
import { getSession } from '@/lib/auth'
import { PRIVATE_DATA_CLEARED } from '@/lib/private-client-data'
import { ListViewCache, listRevision, mergeListRows, replaceListQuery } from '@/lib/list-view'
import { fetchPlazaCategories, fetchPlazaFeed, type PlazaFeedSort } from '@/lib/api/plaza'
import type { PlazaArticleFeedItem, PlazaCategory, PlazaCollectionFeedItem, PlazaFeedItem } from '@/types/plaza'
import { UserName } from '@/components/UserName'
import styles from '@/styles/forum.module.css'

const PAGE_SIZE = 50
type PlazaView = { items: PlazaFeedItem[]; offset: number; hasMore: boolean }
const cachedPlaza = new ListViewCache<PlazaView>(12,'plaza')
if(typeof window!=='undefined') window.addEventListener(PRIVATE_DATA_CLEARED,()=>cachedPlaza.clear())
const emptyView: PlazaView = { items: [], offset: 0, hasMore: false }
const sorts: PlazaFeedSort[] = ['created_at:desc', 'created_at:asc', 'updated_at:desc', 'updated_at:asc', 'latest_comment:desc', 'latest_comment:asc', 'likes:desc', 'likes:asc']
const itemId = (item: PlazaFeedItem) => item.result_type === 'article' ? 'a:' + item.id : 'c:' + item.collection_key

/* ==============================================================
   广场列表页 — 文章卡片
   - 支持分类筛选（?category= & ?sub=）和 tab 切换（?my=1 / ?liked=1）
   - 静态度量展示，跟 forum/PostCard 一致
   ============================================================== */

export default function PlazaListPage() {
  const searchParams = useSearchParams()
  const categoryId = searchParams.get('category_id') || null
  const tab = searchParams.get('my') ? 'my' : searchParams.get('liked') ? 'liked' : 'all'
  const owner = getSession()?.userId ?? ''
  const searchQuery = searchParams.get('q') ?? ''
  const sortParam = searchParams.get('sort') as PlazaFeedSort | null
  const sort = sortParam && sorts.includes(sortParam) ? sortParam : 'created_at:desc'
  const expandCollections = searchParams.get('expanded') === '1'
  const cacheKey = JSON.stringify([owner, tab, categoryId, searchQuery.trim(), sort, expandCollections])
  const cached = owner ? cachedPlaza.get(cacheKey) : undefined
  const [result, setResult] = useState<{ key: string; view: PlazaView }>(() => ({ key: cacheKey, view: cached ?? emptyView }))
  const [completedKey, setCompletedKey] = useState<string | null>(() => cached ? cacheKey : null)
  const activeView = result.key === cacheKey ? result.view : cached ?? emptyView
  const { items, hasMore, offset } = activeView
  const loading = completedKey !== cacheKey && !cached
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const busy = useRef(false)
  const requestVersion = useRef(0)
  const [failure, setFailure] = useState<{ key: string; message: string; more: boolean } | null>(null)
  const error = failure?.key === cacheKey ? failure.message : null
  const [retry, setRetry] = useState(0)
  const lastRetry = useRef(0)

  const [categories, setCategories] = useState<PlazaCategory[]>([])

  // 加载分类（用于显示标题）
  useEffect(() => {
    fetchPlazaCategories().then(setCategories).catch(() => {})
  }, [])

  // 根据当前筛选动态标题
  const headerTitle = useMemo(() => {
    if (categoryId) {
      const cat = categories.find((c) => c.id === categoryId)
      if (cat) return cat.name
    }
    if (tab === 'my') return '我写的'
    if (tab === 'liked') return '我赞的'
    return '文章广场'
  }, [categoryId, categories, tab])

  const fetchPage = useCallback((offset: number, limit = PAGE_SIZE) => fetchPlazaFeed(
    categoryId || undefined, searchQuery.trim() || undefined, limit, offset,
    tab === 'my', tab === 'liked', sort, expandCollections,
  ), [categoryId, searchQuery, tab, sort, expandCollections])

  // Fetch an entire prefix atomically into a replacement view, with up to 200
  // rows per request (the server's documented cap). Do not splice a stale tail.
  const fetchPrefix = useCallback(async (target: number, active: () => boolean): Promise<PlazaView | null> => {
    let next: PlazaView = {items:[],offset:0,hasMore:true}
    while (next.hasMore && next.offset < target) {
      const limit = Math.min(200,target-next.offset)
      const batch = await fetchPage(next.offset,limit)
      if (!active()) return null
      next = {items:mergeListRows(next.items,batch,itemId),offset:next.offset+batch.length,hasMore:batch.length===limit}
    }
    return next
  }, [fetchPage])

  useEffect(() => {
    const versionRef = requestVersion
    const version = ++versionRef.current
    const currentCache = owner ? cachedPlaza.get(cacheKey) : undefined
    const revision = listRevision('plaza')
    busy.current = true
    const active = () => requestVersion.current === version && (getSession()?.userId ?? '') === owner
    const timer = setTimeout(async () => {
      if (!active()) return
      setLoadingMore(false)
      setFailure(null)
      const force = lastRetry.current !== retry
      lastRetry.current = retry
      // Fresh cache on navigation back: retain position without any extra RPC.
      if (currentCache && cachedPlaza.fresh(cacheKey) && !force) {
        setResult({key:cacheKey,view:currentCache})
        setCompletedKey(cacheKey)
        setRefreshing(false)
        busy.current=false
        return
      }
      setRefreshing(true)
      try {
        const next=await fetchPrefix(Math.max(PAGE_SIZE,currentCache?.offset??0),active)
        if (!next || !active()) return
        setResult({key:cacheKey,view:next})
        if (owner) cachedPlaza.set(cacheKey,next,revision)
      } catch (e) {
        if (active()) setFailure({key:cacheKey,message:e instanceof Error?e.message:'加载失败',more:false})
      } finally {
        if (active()) {setCompletedKey(cacheKey);setRefreshing(false);busy.current=false}
      }
    },currentCache || !searchQuery.trim()?0:250)
    return ()=>{versionRef.current++;clearTimeout(timer);busy.current=false}
  }, [cacheKey,owner,fetchPrefix,retry,searchQuery])

  const loadMore = async () => {
    if (busy.current || loading || !hasMore) return
    const version = requestVersion.current
    const revision = listRevision('plaza')
    const active = () => version === requestVersion.current && (getSession()?.userId ?? '') === owner
    busy.current=true
    setLoadingMore(true)
    setFailure(null)
    try {
      let next: PlazaView | null
      const fresh = !owner || cachedPlaza.fresh(cacheKey)
      if (!fresh) next = await fetchPrefix(offset+PAGE_SIZE,active)
      else {
        const batch=await fetchPage(offset)
        next={items:mergeListRows(items,batch,itemId),offset:offset+batch.length,hasMore:batch.length===PAGE_SIZE}
      }
      if (!next || !active()) return
      setResult({key:cacheKey,view:next})
      if(owner) cachedPlaza.set(cacheKey,next,revision,fresh)
    } catch(e) {
      if(active()) setFailure({key:cacheKey,message:e instanceof Error?e.message:'加载更多失败',more:true})
    } finally {
      if(active()) {setLoadingMore(false);busy.current=false}
    }
  }

  const displayItems = items

  const { searchToggle, searchBar } = useListSearch(searchQuery, '搜索文章', displayItems.length, false)

  const articleHref = (article: PlazaArticleFeedItem) => plazaArticleHref(article.slug,
    article.collection_author_id && article.collection_prefix ? {authorId:article.collection_author_id,prefix:article.collection_prefix} : undefined)
  const collectionHref = (item: PlazaCollectionFeedItem) => plazaCollectionHref(item.collection_author_id,item.collection_prefix)

  return (
    <div className={styles.page}>
      <RememberScroll pageKey={`plaza:${cacheKey}`} ready={!loading} />
      <div className={styles.header}>
        <h2><FaIcon name="newspaper" /> {headerTitle}</h2>
        <div className={styles.headerActions}>
          <select
            className={`${styles.btn} ${styles.btnOutline}`}
            aria-label="文章排序方式"
            value={sort}
            onChange={(e) => replaceListQuery({ sort: e.target.value === 'created_at:desc' ? null : e.target.value })}
            style={{ minWidth: 0, maxWidth: 230 }}
          >
            <option value="created_at:desc">发布时间：新到旧</option>
            <option value="created_at:asc">发布时间：旧到新</option>
            <option value="updated_at:desc">编辑时间：新到旧</option>
            <option value="updated_at:asc">编辑时间：旧到新</option>
            <option value="latest_comment:desc">最新评论：新到旧</option>
            <option value="latest_comment:asc">最新评论：旧到新</option>
            <option value="likes:desc">点赞量：高到低</option>
            <option value="likes:asc">点赞量：低到高</option>
          </select>
          <button
            className={`${styles.btn} ${styles.btnOutline}`}
            onClick={() => replaceListQuery({ expanded: expandCollections ? null : '1' })}
            aria-pressed={expandCollections}
          >
            {expandCollections ? '折叠成集锦' : '全部展开'}
          </button>
          {searchToggle}
        </div>
      </div>

      {searchBar}

      {loading && <CommunityLoading />}
      {error && <p className={styles.error} role="alert">{error} <button className={`${styles.btn} ${styles.btnOutline}`} onClick={() => failure?.more ? void loadMore() : setRetry(v => v + 1)}>重试</button></p>}
      {!loading && !error && displayItems.length === 0 && (
        <p className={styles.empty}>
          {searchQuery.trim() ? '没有找到匹配的文章或集锦' : '还没有文章，来发第一篇吧 ✍️'}
        </p>
      )}

      {!loading && displayItems.length > 0 && (
        <div className={styles.list}>
          {displayItems.map((item) => (
            item.result_type === 'collection' ? (
              <CollectionCard
                key={item.collection_key}
                collection={item}
                href={collectionHref(item)}
              />
            ) : (
              <PlazaArticleCard
                key={item.id}
                article={item}
                href={articleHref(item)}
              />
            )
          ))}
        </div>
      )}
      {!loading && hasMore && <button data-scroll-load-more={error ? undefined : true} className={`${styles.btn} ${styles.btnOutline}`} disabled={loadingMore || refreshing} onClick={() => void loadMore()}>{loadingMore ? '加载中…' : '加载更多'}</button>}
    </div>
  )
}

function CollectionCard({ collection, href }: { collection: PlazaCollectionFeedItem; href: string }) {
  return (
    <div
      className={styles.postCard}
      data-plaza-result-type="collection"
      data-collection-prefix={collection.collection_title}
      data-link-card=""
    >
      <div className={styles.postTitle}>
        <span className={styles.collectionBadge}>集锦</span>
        <CardLink href={href} title={collection.collection_title} />
      </div>
      <div className={styles.collectionLatestTitle}>
        最新文章：<span dangerouslySetInnerHTML={{ __html: renderMarkdown(collection.collection_latest_article_title) }} />
      </div>
      <div className={styles.postMeta}>
        <UserName
          username={collection.collection_author_username}
          userId={collection.collection_author_id}
          className={styles.postAuthor}
        />
        <span>{collection.collection_article_count} 篇文章</span>
        <span>更新于 <CommunityTime value={collection.updated_at}/></span>
      </div>
    </div>
  )
}
