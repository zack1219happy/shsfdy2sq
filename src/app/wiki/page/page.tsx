'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { Suspense, useEffect, useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { fetchWikiPage } from '@/lib/wiki-api'
import type { Heading } from '@/lib/markdown-core'
import { resolveTextHtml } from '@/lib/people'
import { usePersonRegistry } from '@/lib/person-registry-source'
import { BASE_PATH } from '@/lib/constants'
import { canonicalPersonSlug } from '@/lib/person-paths'
import { fetchWikiBacklinks } from '@/lib/wiki-discovery-client'
import type { WikiBacklink } from '@/lib/wiki-discovery'
import WikiContent from '@/components/WikiContent'
import Breadcrumb from '@/components/Breadcrumb'
import TableOfContents from '@/components/TableOfContents'
import CommentSection from '@/components/CommentSection'
import WikiEditPanel from '@/components/WikiEditPanel'
import WikiAttributes from '@/components/WikiAttributes'
import type { WikiPage } from '@/lib/wiki-api'
import type { NavNode } from '@/lib/navigation'

/* ==============================================================
   Wiki 页面路由 — /wiki/page?slug=xxx
   - 完全客户端渲染，数据从 Supabase 实时拉取
   - 更新数据后只需刷新页面即可看到最新内容
   ============================================================== */

export default function WikiPageWrapper() {
  return (
    <Suspense fallback={<LoadingState />}>
      <WikiPageBySlug />
    </Suspense>
  )
}

/** 从 slug 构建面包屑导航 */
function buildBreadcrumbs(slugPath: string): NavNode[] {
  const segments = slugPath.split('/')
  const crumbs: NavNode[] = [{ id: 'home', title: '首页', type: 'page', pathKey: '' }]
  let path = ''
  for (const seg of segments) {
    if (seg === 'home' && segments.length === 1) continue
    path = path ? `${path}/${seg}` : seg
    crumbs.push({ id: seg, title: path === 'people' ? '人物' : path === 'people/external' ? '外班同学' : path === 'people/teachers' ? '教师' : seg, type: 'page', pathKey: `page?slug=${path}` })
  }
  return crumbs
}

/** 状态：加载中 */
function LoadingState() {
  return (
    <div className="page-content" style={{ display: 'flex', gap: '24px' }}>
      <article style={{ maxWidth: '800px', margin: '0 auto', padding: '76px 24px 60px', flex: 1 }}>
        <CommunityLoading />
      </article>
    </div>
  )
}

/** 状态：页面不存在 */
function NotFoundState() {
  return (
    <div className="page-content" style={{ display: 'flex', gap: '24px' }}>
      <article style={{ maxWidth: '800px', margin: '0 auto', padding: '76px 24px 60px', flex: 1 }}>
        <h2>404</h2>
        <p>页面不存在</p>
      </article>
    </div>
  )
}

function WikiPageBySlug() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const liveRegistry = usePersonRegistry()
  const slug = liveRegistry.oldToNewSlug[searchParams.get('slug')||''] ?? canonicalPersonSlug(searchParams.get('slug') || '')
  const [page, setPage] = useState<WikiPage | null | 'loading'>('loading')
  const [headings, setHeadings] = useState<Heading[]>([])
  const [backlinkState, setBacklinkState] = useState<{slug:string;rows:WikiBacklink[]}>({slug:'',rows:[]})

  // 渲染期重置加载态（slug 变化时切回加载态，避免在 effect 中同步 setState）
  const [prevSlug, setPrevSlug] = useState(slug)
  if (prevSlug !== slug) {
    setPrevSlug(slug)
    setPage('loading')
    setHeadings([])
  }

  // Normal online reading requests only the reverse links for this page.
  // Wait for the canonical page to exist so aliases do not make duplicate calls.
  const canonicalSlug = page && typeof page === 'object' ? page.slug : ''
  useEffect(() => {
    if (!canonicalSlug || canonicalSlug !== slug) return
    const controller = new AbortController()
    fetchWikiBacklinks(canonicalSlug,controller.signal)
      .then(rows => { if(!controller.signal.aborted)setBacklinkState({slug:canonicalSlug,rows}) })
      .catch(() => { if(!controller.signal.aborted)setBacklinkState({slug:canonicalSlug,rows:[]}) })
    return () => controller.abort()
  }, [canonicalSlug,slug])

  // 根据 slug 从 Supabase 拉取页面内容
  useEffect(() => {
    if (!slug) return
    let cancelled = false
    fetchWikiPage(slug)
      .then((p) => {
        if (cancelled) return
        if(p && p.slug!==slug){
          const params = new URLSearchParams(window.location.search)
          params.set('slug',p.slug)
          router.replace('/wiki/page?'+params.toString()+window.location.hash)
          return
        }
        setPage(p ?? null)
      })
      .catch(() => { if (!cancelled) setPage(null) })
    return () => { cancelled = true }
  }, [slug,router])

  const backlinks = backlinkState.slug===slug ? backlinkState.rows : []

  // 无 slug 或 页面不存在
  if (!slug) return <NotFoundState />
  if (page === 'loading') return <LoadingState />
  if (page === null) return <NotFoundState />

  const frontmatter = (page.frontmatter ?? {}) as Record<string, unknown>
  const crumbs = buildBreadcrumbs(slug)
  const resolvedTitle = resolveTextHtml(page.title, liveRegistry, BASE_PATH)

  return (
    <div className="page-content" style={{ display: 'flex', gap: '24px' }}>
      <article
        style={{
          maxWidth: '800px',
          margin: '0 auto',
          padding: '76px 24px 60px',
          flex: 1,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 12,
            padding: '32px 0 16px',
          }}
        >
          <h2
            style={{
              fontSize: '1.8rem',
              fontWeight: 600,
              color: 'var(--color-text)',
            }}
            dangerouslySetInnerHTML={{ __html: resolvedTitle }}
          />
          <WikiEditPanel slug={slug} />
        </div>

        <Breadcrumb crumbs={crumbs} baseHref="/wiki" />
        <WikiAttributes frontmatter={frontmatter} />

        <WikiContent content={page.content} className="wiki-body" slug={slug} onHeadings={setHeadings} />

        <CommentSection source="wiki" targetId={slug} />
      </article>

      {(headings.length > 0 || backlinks.length > 0) && <TableOfContents headings={headings} backlinks={backlinks} />}
    </div>
  )
}
