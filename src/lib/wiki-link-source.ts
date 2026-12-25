// Runtime Wiki title map, scoped to the authorized session or explicit offline snapshot.
'use client'

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { fetchAllWikiPages, WIKI_NAV_UPDATED } from './wiki-api'
import { wikiAliasValues } from './wiki-frontmatter'
import { loadPersonRegistry } from './person-registry-source'
import { resolveText } from './people'
import { getSessionIdentity } from './auth'
import { getOfflineState, isOfflineConnection } from './offline'
import { PRIVATE_DATA_CLEARED } from './private-client-data'
import { setKnownTeacherPages } from './person-paths'

export type WikiLinkSource = Record<string, string>

/** 运行时拉到的「标题 → slug」，空表示还没拉到 */
let cached: WikiLinkSource | null = null
/** 上次成功拉取的时间戳：过期后挂载会后台刷新 */
let cachedAt = 0
let loading = false
let owner = ''
let generation = 0
function scope() { return isOfflineConnection() && getOfflineState().enabled && getOfflineState().snapshot ? 'offline' : getSessionIdentity() }
function clear() { generation++; loading=false; owner=''; cached=null; cachedAt=0; setKnownTeacherPages([]); for(const fn of [...listeners]) fn() }
if(typeof window!=='undefined') window.addEventListener(PRIVATE_DATA_CLEARED,clear)
const listeners = new Set<() => void>()

/** 缓存有效期：期内直接用缓存，过期则静默刷新（新页面不用重开浏览器） */
const CACHE_TTL_MS = 30_000

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): WikiLinkSource | null {
  return scope() && scope()===owner ? cached : null
}

/** 当前运行时映射（还没拉到 / 拉取失败时为 null） */
export function getWikiLinkSource(): WikiLinkSource | null {
  return scope() && scope()===owner ? cached : null
}

/** 服务端渲染 / 初次 hydration 时用空的静态占位表，避免水合不一致 */
function getServerSnapshot(): WikiLinkSource | null {
  return null
}

/**
 * 拉取最新页面列表。
 *
 * 缓存 30 秒内直接复用；过期后重新拉（stale-while-revalidate：
 * 拉取期间仍然用旧映射，成功后通知订阅者重渲染）。
 * 并发调用只会产生一次请求。
 */
export async function loadWikiLinkSource(): Promise<void> {
  const who=scope()
  if(who!==owner){clear();owner=who}
  if(!who || loading) return
  const gen=generation
  if (cached && Date.now() - cachedAt < CACHE_TTL_MS) return
  loading = true
  try {
    const [pages, personRegistry] = await Promise.all([fetchAllWikiPages(), loadPersonRegistry()])
    if(gen!==generation || scope()!==who) return
    setKnownTeacherPages(pages.map(p=>p.slug))
    const map: WikiLinkSource = Object.create(null)
    for (const page of pages) {
      const slug = String(page.slug ?? '').replace(/^\/+|\/+$/g, '')
      const title = String(page.title ?? '').trim()
      if (!slug || !title) continue
      map[title] = slug
      // 标题里的 [stu:x] 渲染后显示的是缩写：链接文字与可匹配文本都用解析后的标题
      const resolved = resolveText(title, personRegistry).trim()
      if (resolved && resolved !== title) {
        delete map[title]
        map[resolved] = slug
      }
    }
    for (const page of pages) {
      for (const alias of [...wikiAliasValues(page.frontmatter,'aliases'),...wikiAliasValues(page.frontmatter,'redirects')]) {
        if (!Object.hasOwn(map,alias)) map[alias]=page.slug
      }
    }
    cached = map
    cachedAt = Date.now()
    for (const listener of [...listeners]) listener()
  } catch {
    // 网络/权限失败：继续用空的静态占位表，下次挂载再试
  } finally {
    if(gen===generation) loading = false
  }
}

/**
 * 返回「空的静态占位表 + 运行时最新页面」合并后的解析表。
 *
 * - 挂载时触发一次拉取（全局去重，不随组件数量增加请求数）
 * - 拉到以后，指向已删除页面的旧快照条目会被丢弃
 * - 没拉到 / 拉取失败时，行为与改动前完全一致
 */
export function useWikiLinkSource(fallback: WikiLinkSource): WikiLinkSource {
  const fresh = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  useEffect(() => {
    void loadWikiLinkSource()
    const refresh=()=>{cachedAt=0;void loadWikiLinkSource()}
    window.addEventListener(WIKI_NAV_UPDATED,refresh)
    window.addEventListener('user-session-changed',refresh)
    return ()=>{window.removeEventListener(WIKI_NAV_UPDATED,refresh);window.removeEventListener('user-session-changed',refresh)}
  }, [])

  return useMemo(() => {
    if (!fresh) return fallback
    const liveSlugs = new Set(Object.values(fresh))
    const merged: WikiLinkSource = {}
    for (const [title, slug] of Object.entries(fallback)) {
      if (liveSlugs.has(slug)) merged[title] = slug
    }
    return { ...merged, ...fresh }
  }, [fresh, fallback])
}
