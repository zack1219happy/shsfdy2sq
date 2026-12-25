import type { ForumPost } from '@/types/gist'
import type { PlazaFeedItem } from '@/types/plaza'
import type { BenbenPost } from '@/types/benben'

export const HOME_PREVIEW_SIZE = 20
export const HOME_VISIBLE_SIZE = 8
export type HomeFeedFilter = 'all' | 'following' | 'forum' | 'plaza' | 'benben'
export type HomeFeedEntry =
  | { kind: 'forum'; id: string; authorId: string; date: string; post: ForumPost }
  | { kind: 'plaza'; id: string; authorId: string; date: string; post: Extract<PlazaFeedItem, { result_type: 'article' }> }
  | { kind: 'benben'; id: string; authorId: string; date: string; post: BenbenPost }

/** 首页使用原有可见内容接口；私密文章不进入公共动态预览。 */
export function mergeHomeFeed(forum: ForumPost[], plaza: PlazaFeedItem[], benben: BenbenPost[], filter: HomeFeedFilter, following: ReadonlySet<string>): HomeFeedEntry[] {
  const entries: HomeFeedEntry[] = [
    ...forum.map(post => ({ kind: 'forum' as const, id: post.id, authorId: post.author_id, date: post.created_at, post })),
    ...plaza.flatMap(post => post.result_type === 'article' && post.is_public
      ? [{ kind: 'plaza' as const, id: post.id, authorId: post.author_id, date: post.created_at, post }] : []),
    ...benben.map(post => ({ kind: 'benben' as const, id: post.id, authorId: post.author_id, date: post.created_at, post })),
  ]
  return entries.filter(e => filter === 'all' || (filter === 'following' ? following.has(e.authorId) : e.kind === filter))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || (a.kind + a.id).localeCompare(b.kind + b.id))
}
