/**
 * wiki-api.ts — 客户端用 wiki 编辑 & 审核 API
 *
 * 所有函数通过 Supabase RPC 调用。
 */

import { conditionalCommunityRead } from './conditional-community-read'
import { supabase } from './supabase'
import { canonicalPersonSlug } from './person-paths'

/** Sidebar invalidation after an approved change. */
export const WIKI_NAV_UPDATED = 'wiki-nav-updated'

function notifyWikiNavUpdated() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WIKI_NAV_UPDATED))
}

// ── 类型 ──

export interface WikiPage {
  slug: string
  title: string
  content: string
  frontmatter: Record<string, unknown>
  revision: number
  updated_at: string
  updated_by: string | null
}

export interface WikiRevision {
  id: string
  slug: string
  page_title: string
  title: string
  author_id: string
  author_username: string
  author_name: string
  status: string
  base_revision: number
  current_revision: number
  created_at: string
  reviewed_at?: string
  review_comment?: string
  is_conflict: boolean
}

/** 我提交的待审核修订（get_my_pending_revisions 行） */
export interface MyPendingRevision {
  id: string
  slug: string
  page_title: string
  status: string
  created_at: string
}

/** 指定页面的我的待审核修订（get_user_pending_revision 行） */
export interface UserPendingRevision {
  restore_version?: number | null
  change_reason?: string | null
  id: string
  title: string
  content: string
  frontmatter: Record<string, unknown>
  created_at: string
}

export interface RevisionDetail {
  restore_version?: number | null
  change_reason?: string | null
  id: string
  slug: string
  page_title: string
  title: string
  content: string
  frontmatter: Record<string, unknown>
  author_id: string
  author_username: string
  author_name: string
  status: string
  base_revision: number
  current_revision: number
  current_title: string
  current_content: string
  current_frontmatter: Record<string, unknown>
  created_at: string
  reviewed_at?: string
  review_comment?: string
  is_conflict: boolean
}

// ── 获取 wiki 页面 ──

export async function fetchWikiPage(slug: string): Promise<WikiPage | null> {
  const { data, error } = await supabase.rpc('get_wiki_page', { p_slug: canonicalPersonSlug(slug) })
  if (error) throw new Error('获取页面失败: ' + error.message)
  return (data as WikiPage[])?.[0] ?? null
}

// ── 提交编辑 ──

export async function submitWikiRevision(
  slug: string,
  title: string,
  content: string,
  frontmatter?: Record<string, unknown>,
): Promise<string> {
  const { data, error } = await supabase.rpc('submit_wiki_revision', {
    p_slug: slug,
    p_title: title,
    p_content: content,
    p_frontmatter: frontmatter ?? {},
  })
  if (error) throw new Error('提交失败: ' + error.message)
  return data as string
}

// ── 获取待审核列表（admin） ──

export async function fetchPendingRevisions(): Promise<WikiRevision[]> {
  const { data, error } = await supabase.rpc('get_pending_revisions')
  if (error) throw new Error('获取待审核列表失败: ' + error.message)
  return (data ?? []) as WikiRevision[]
}

// ── 获取所有修订（admin） ──


// ── 获取修订详情（admin） ──

export async function fetchRevisionDetail(id: string): Promise<RevisionDetail | null> {
  const { data, error } = await supabase.rpc('get_revision_detail_v2', { p_revision_id: id })
  if (error) throw new Error('获取修订详情失败: ' + error.message)
  return (data as RevisionDetail[])?.[0] ?? null
}

// ── 批准修订（admin） ──

/**
 * 批准修订（admin）。
 * p_points 是给提交者的奖励积分：数据库里和「改页面 + 发通知」同一个事务完成，
 * 数额 0 表示这次不发；自己审自己的提交也照发。
 */
export async function approveWikiRevision(
  revisionId: string,
  opts?: {
    title?: string
    content?: string
    frontmatter?: Record<string, unknown>
    points?: number
  },
): Promise<boolean> {
  const { data, error } = await supabase.rpc('approve_wiki_revision', {
    p_revision_id: revisionId,
    p_title: opts?.title ?? null,
    p_content: opts?.content ?? null,
    p_frontmatter: opts?.frontmatter ?? null,
    p_points: opts?.points ?? 0,
  })
  if (error) throw new Error('批准失败: ' + error.message)
  if (data) notifyWikiNavUpdated()
  return data as boolean
}

// ── 驳回修订（admin） ──

export async function rejectWikiRevision(
  revisionId: string,
  comment?: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('reject_wiki_revision', {
    p_revision_id: revisionId,
    p_comment: comment ?? '',
  })
  if (error) throw new Error('驳回失败: ' + error.message)
  return data as boolean
}

// ── 获取自己的 pending ──


// ── 获取指定页面的自己的 pending ──

export async function fetchUserPendingRevision(slug: string): Promise<UserPendingRevision | null> {
  const { data, error } = await supabase.rpc('get_user_pending_revision_v2', { p_slug: slug })
  if (error) throw new Error('获取我的待审核失败: ' + error.message)
  return (data as UserPendingRevision[])?.[0] ?? null
}

// ── 获取页面图片资源（base64） ──

export interface WikiAsset {
  filename: string
  mime_type: string
  data: string   // base64
  size: number
}

// ── 获取所有 wiki slug（用于 SSG params） ──


// ── 获取所有 wiki 页面（用于导航树） ──

export interface WikiPageNav {
  slug: string
  title: string
  frontmatter: Record<string, unknown>
}

export async function fetchAllWikiPages(): Promise<WikiPageNav[]> {
  const { data, error } = await conditionalCommunityRead('wiki_nav',null,()=>supabase.rpc('get_all_wiki_pages'))
  if (error) throw new Error('获取所有 wiki 页面失败: ' + error.message)
  return (data ?? []) as WikiPageNav[]
}

// ── 获取 Wiki 全文索引（搜索与反向链接共用） ──

export interface WikiPageDocument {
  slug: string
  title: string
  content: string
  frontmatter: Record<string, unknown>
  revision: number
  updated_at: string
}

export async function fetchAllWikiPageContents(): Promise<WikiPageDocument[]> {
  const { data, error } = await conditionalCommunityRead('wiki_docs',null,()=>supabase.rpc('get_all_wiki_page_contents'))
  if (error) throw new Error('获取 Wiki 全文索引失败: ' + error.message)
  return (data ?? []) as WikiPageDocument[]
}

// ── 新建页面请求 ──

export interface PageRequest {
  id: string
  slug: string
  title: string
  author_id: string
  author_username: string
  author_name: string
  status: string
  created_at: string
}

export interface PageRequestDetail {
  id: string
  slug: string
  title: string
  content: string
  frontmatter: Record<string, unknown>
  author_id: string
  author_username: string
  author_name: string
  status: string
  created_at: string
  reviewed_at?: string
  review_comment?: string
}

/** 我提交的页面请求（get_my_page_requests 行） */
export interface MyPageRequest {
  id: string
  slug: string
  title: string
  status: string
  created_at: string
  reviewed_at?: string
  review_comment?: string
}

/** 提交新建页面请求 */
export async function submitPageRequest(
  slug: string,
  title: string,
  content?: string,
  frontmatter?: Record<string, unknown>,
): Promise<string> {
  const { data, error } = await supabase.rpc('submit_wiki_page_request', {
    p_slug: slug,
    p_title: title,
    p_content: content ?? '',
    p_frontmatter: frontmatter ?? {},
  })
  if (error) throw new Error('提交失败: ' + error.message)
  return data as string
}

/** 获取待审核的页面请求列表（admin） */
export async function fetchPendingPageRequests(): Promise<PageRequest[]> {
  const { data, error } = await supabase.rpc('get_pending_page_requests')
  if (error) throw new Error('获取待审核列表失败: ' + error.message)
  return (data ?? []) as PageRequest[]
}

/** 获取所有页面请求（admin） */

/** 获取请求详情（admin） */
export async function fetchPageRequestDetail(id: string): Promise<PageRequestDetail | null> {
  const { data, error } = await supabase.rpc('get_page_request_detail', { p_request_id: id })
  if (error) throw new Error('获取请求详情失败: ' + error.message)
  return (data as PageRequestDetail[])?.[0] ?? null
}

/** 批准页面请求（admin）；p_points 为提交者的奖励积分，和建页面 + 发通知同事务 */
export async function approvePageRequest(
  requestId: string,
  opts?: { title?: string; content?: string; points?: number; frontmatter?: Record<string, unknown> },
): Promise<boolean> {
  const { data, error } = await supabase.rpc(opts?.frontmatter ? 'approve_wiki_page_request_with_frontmatter' : 'approve_wiki_page_request', {
    ...(opts?.frontmatter ? { p_frontmatter: opts.frontmatter } : {}),
    p_request_id: requestId,
    p_title: opts?.title ?? null,
    p_content: opts?.content ?? null,
    p_points: opts?.points ?? 0,
  })
  if (error) throw new Error('批准失败: ' + error.message)
  if (data) notifyWikiNavUpdated()
  return data as boolean
}

/** 驳回页面请求（admin） */
export async function rejectPageRequest(
  requestId: string,
  comment?: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('reject_wiki_page_request', {
    p_request_id: requestId,
    p_comment: comment ?? '',
  })
  if (error) throw new Error('驳回失败: ' + error.message)
  return data as boolean
}

/** 获取自己的页面请求列表 */

/** 检查 slug 是否可用 */

export async function fetchPageAssets(slug: string): Promise<Map<string, string>> {
  const { data, error } = await conditionalCommunityRead('wiki_assets',slug,()=>supabase.rpc('get_page_assets', { p_slug: slug }))
  if (error) throw new Error('获取图片资源失败: ' + error.message)
  const assets = (data ?? []) as WikiAsset[]
  const map = new Map<string, string>()
  for (const a of assets) {
    map.set(a.filename, `data:${a.mime_type};base64,${a.data}`)
  }
  return map
}
