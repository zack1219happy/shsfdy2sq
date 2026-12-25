import { supabase } from './supabase'
import { WIKI_NAV_UPDATED } from './wiki-api'

export type WikiVersionKind = 'baseline' | 'create' | 'edit' | 'rollback'
export interface WikiVersionSummary {
  page_id: string
  revision: number
  slug: string
  title: string
  published_at: string
  author_id: string | null
  author_username: string | null
  reviewer_id: string | null
  reviewer_username: string | null
  kind: WikiVersionKind
  reason: string | null
  restored_from: number | null
  important: boolean
}
export interface WikiVersion extends Omit<WikiVersionSummary, 'author_username' | 'reviewer_username'> {
  content: string
  frontmatter: Record<string, unknown>
}
export type WatchMode = 'none' | 'all' | 'important'
export interface WikiSubscription { page_id: string; slug: string; title: string; mode: Exclude<WatchMode, 'none'> }
export const VERSION_LABELS: Record<WikiVersionKind,string> = { baseline:'历史基线', create:'新建', edit:'修改', rollback:'回退' }
async function rpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
  const {data,error} = await supabase.rpc(name,params)
  if(error) throw new Error(error.message)
  return data as T
}
export function fetchVersions(slug:string,before:number|null=null,limit=30){
  return rpc<WikiVersionSummary[]>('get_wiki_versions',{p_slug:slug,p_before:before,p_limit:limit})
}
export async function fetchVersion(slug:string,revision:number){
  return (await rpc<WikiVersion[]>('get_wiki_version',{p_slug:slug,p_revision:revision}))[0] ?? null
}
export function fetchRecentChanges(cursor:WikiVersionSummary|null=null,kind:string|null=null,author:string|null=null,limit=30){
  return rpc<WikiVersionSummary[]>('get_wiki_recent_changes',{p_before:cursor?.published_at??null,p_before_page:cursor?.page_id??null,p_before_revision:cursor?.revision??null,p_limit:limit,p_kind:kind,p_author:author})
}
export function fetchSubscriptions(slug:string|null=null,after:string|null=null,limit=50){
  return rpc<WikiSubscription[]>('get_wiki_subscriptions',{p_slug:slug,p_after:after,p_limit:limit})
}
export function setSubscription(slug:string,mode:WatchMode){
  return rpc<WatchMode>('set_wiki_subscription',{p_slug:slug,p_mode:mode})
}
export async function rollbackVersion(slug:string,revision:number,reason:string,direct:boolean){
  const id=await rpc<string>('submit_wiki_rollback',{p_slug:slug,p_revision:revision,p_reason:reason,p_direct:direct})
  if(direct && typeof window!=='undefined')window.dispatchEvent(new Event(WIKI_NAV_UPDATED))
  return id
}
export function wikiVersionLabel(revision:number) {
  return revision < 0 ? '历史补录 '+Math.abs(revision) : '#'+revision
}
export function wikiHistoryHref(slug:string,revision?:number){
  return '/wiki/history?slug='+encodeURIComponent(slug)+(revision===undefined?'':'&version='+revision)
}
