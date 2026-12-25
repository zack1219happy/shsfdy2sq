'use client'

import type { PersonRegistry } from './people'
import { searchableContent } from '@/lib/searchable-content'
import { COMMUNITY_REQUEST_TIMEOUT_MS } from './network-policy'
import { communityUsers, isGhostUser } from './ghost-users'
import { wikiAliasValues } from './wiki-frontmatter'
import { rowManifest, snapshotRoot, parseRowProbe, deltaSections, mergeRowDelta, offlineSections, type RowHashes } from './offline-delta'
export { offlineSections } from './offline-delta'
export const OFFLINE_AUTOSYNC_INTERVAL_MS = 10 * 60 * 1000
import { canonicalResourceUrl, attachmentToken, isProjectResource, collectResources, downloadResource, emptyResources, type ResourceSpec, type ResourceEntry, type ResourceStatus } from './offline-resources'

// This store contains only the server's common-public snapshot. No general RPC caching.
// Snapshot rows mirror heterogeneous JSON RPC responses; each adapter selects its own fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
export type Snapshot = { version: 1; syncedAt: string } & Record<typeof offlineSections[number], Row[]> & { emojiLibraries?:Row[]; wikiAssets?:Row[]; fileStatuses?:Row[]; collections?:Row[]; pinyinInitials?:Row[]; personRegistry?:PersonRegistry; wikiVersions?:Row[]; syncHashes?:Record<string,string>; syncRows?:RowHashes }
type Stored = { enabled: boolean; snapshot: Snapshot | null }
type Bridge = { offlineRead(): Promise<Stored>; offlineEnable(value: boolean): Promise<Stored>; offlineSave(value: Snapshot): Promise<Stored>; offlineAssetsRead():Promise<ResourceStatus>; offlineAssetsPlan(value:{items:ResourceSpec[];skipped:number}):Promise<ResourceStatus>; offlineAssetDownload(item:ResourceSpec):Promise<ResourceEntry>; offlineAssetSave(item:ResourceSpec & {mime:string},bytes:Uint8Array):Promise<ResourceEntry> }
export function offlineBridge(): Bridge | undefined {
  if (typeof window === 'undefined') return undefined
  const b = (window as unknown as { electronAPI?: Bridge }).electronAPI
  return b?.offlineRead ? b : undefined
}
// A presentation session is not an authenticated session. It can only read
// the common-public snapshot already saved on this desktop.
let presentationMode = false
export function isOfflinePresentation() { return presentationMode }
export function setOfflinePresentation(enabled: boolean) { presentationMode = enabled }
export function isOfflineConnection() { return presentationMode || (typeof navigator !== 'undefined' && !navigator.onLine) }
export function hasCurrentSnapshot(s: Snapshot | null) {
  return !!s && Array.isArray(s.emojiLibraries) && Array.isArray(s.wikiAssets) && Array.isArray(s.collections) && Array.isArray(s.benben) && Array.isArray(s.agreements)
}

/** Only advertise hashes for complete local sections; a damaged/older snapshot requires a full fetch. */
export function snapshotManifest(previous: Snapshot | null): Record<string, string> {
  const result: Record<string, string> = {}
  if (!previous) return result
  for (const k of deltaSections) {
    const hash = previous.syncHashes?.[k]
    if (Array.isArray(previous[k]) && typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash)) result[k] = hash
  }
  return result
}

export function mergeSnapshotDelta(previous: Snapshot | null, value: unknown): Snapshot {
  const d = value as { version?:unknown; syncedAt?:unknown; hashes?:Record<string,unknown>; sections?:Record<string,unknown> } | null
  if (!d || d.version !== 1 || typeof d.syncedAt !== 'string' || !Number.isFinite(Date.parse(d.syncedAt)) ||
      !d.hashes || typeof d.hashes !== 'object' || !d.sections || typeof d.sections !== 'object') throw new Error('云端增量快照格式不正确')
  const known = snapshotManifest(previous)
  const next: Record<string,unknown> = {version:1, syncedAt:d.syncedAt}
  const hashes: Record<string,string> = {}
  for (const k of deltaSections) {
    const hash = d.hashes[k]
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw new Error('云端快照缺少有效校验清单')
    hashes[k] = hash
    if (Object.hasOwn(d.sections,k)) {
      if (!Array.isArray(d.sections[k])) throw new Error('云端栏目格式不正确')
      next[k] = d.sections[k]
    } else {
      if (known[k] !== hash || !Array.isArray(previous?.[k])) throw new Error('本地快照不完整，需要重新同步')
      next[k] = previous[k]
    }
  }
  next.syncHashes = hashes
  return next as Snapshot
}

/** Skip rewriting a multi-megabyte snapshot when its public content and verified attachment statuses match. */
export function unchangedSnapshot(previous: Snapshot | null, next: Snapshot): boolean {
  if (!previous || !next.syncHashes) return false
  const known = snapshotManifest(previous)
  return deltaSections.every(k => known[k] && known[k] === next.syncHashes?.[k]) &&
    JSON.stringify(previous.personRegistry ?? null) === JSON.stringify(next.personRegistry ?? null) &&
    JSON.stringify(previous.pinyinInitials ?? []) === JSON.stringify(next.pinyinInitials ?? []) &&
    JSON.stringify(previous.fileStatuses ?? []) === JSON.stringify(next.fileStatuses ?? []) &&
    JSON.stringify(previous.syncRows ?? {}) === JSON.stringify(next.syncRows ?? {})
}
export type OfflineState = Stored & { syncing: boolean; error: string; loaded: boolean; resources:ResourceStatus; stage:'idle'|'text'|'resources'; processed:number; failures:number; resourceErrors:{kind:string;label:string;message:string}[] }
let state: OfflineState = { enabled: false, snapshot: null, syncing: false, error: '', loaded: false, resources:emptyResources(),stage:'idle',processed:0,failures:0,resourceErrors:[] }
const listeners = new Set<() => void>()
let loading: Promise<void> | undefined
let running: Promise<void> | undefined
function cleanSnapshot(s: Snapshot | null): Snapshot | null {
  if (!s) return null
  const users = communityUsers(s.users)
  const ghostNames = new Set(s.users.filter(u => isGhostUser(u.id)).map(u=>u.name))
  return { ...s, users, profiles: communityUsers(s.profiles),
    tags:s.tags.filter(t=>!isGhostUser(t.user_id)),
    comments:s.comments.filter(c=>c.source!=='user_page'||!isGhostUser(c.target)),
    emojiLibraries:s.emojiLibraries?.filter(e=>!isGhostUser(e.user_id)),
    pinyinInitials:s.pinyinInitials?.filter(p=>!ghostNames.has(p.name)) }
}
function update(patch: Partial<OfflineState>) {
  if (patch.snapshot) patch = {...patch,snapshot:cleanSnapshot(patch.snapshot)}
  state = { ...state, ...patch }
  listeners.forEach(fn => fn())
}
export function subscribeOffline(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
export function getOfflineState() { return state }
export async function loadOffline() {
  if (state.loaded) return
  if (!loading) loading = (async () => {
    try { const b = offlineBridge(); if (b) { update(await b.offlineRead()); if(b.offlineAssetsRead)update({resources:await b.offlineAssetsRead()}) } }
    catch (e) { update({ error: String(e) }) }
    finally { update({ loaded: true }) }
  })()
  await loading
}
export async function setOfflineEnabled(enabled: boolean) {
  await loadOffline()
  const b = offlineBridge()
  if (!b) return
  try { update({ ...await b.offlineEnable(enabled), error: '' }) }
  catch (e) { update({ error: String(e) }) }
}
export async function syncOffline() {
  await loadOffline()
  if (running) return running
  const b = offlineBridge()
  if (!b || !state.enabled || isOfflineConnection()) return
  update({ syncing: true, error: '',stage:'text',processed:0,failures:0,resourceErrors:[] })
  running = (async () => {
    try {
      const { supabase } = await import('./supabase')
      const previous = state.snapshot
      const manifest = snapshotManifest(previous)
      const requestRows = (p_rows: RowHashes | null) =>
        supabase.rpc('get_offline_public_snapshot_row_delta',{p_hashes:manifest,p_rows}).abortSignal(AbortSignal.timeout(60000))
      const missingRpc = (error: {code?:string} | null) => error?.code === 'PGRST202'
      let data: Snapshot
      const root = await snapshotRoot(manifest)
      const check = root ? await supabase.rpc('get_offline_public_snapshot_row_delta',{p_root:root})
        .abortSignal(AbortSignal.timeout(60000)) : null
      if (check?.error && !missingRpc(check.error)) throw new Error(check.error.message)
      if (check && !check.error && typeof check.data !== 'boolean') throw new Error('云端整站校验结果格式不正确')
      const same = check?.data === true
      const probe = !same && !missingRpc(check?.error ?? null) && Object.keys(rowManifest(previous)).length > 0
      const initial = same || missingRpc(check?.error ?? null) ? null : await requestRows(probe ? null : {})
      if (!missingRpc((check?.error ?? initial?.error) ?? null)) {
        if (initial?.error) throw new Error(initial.error.message)
        let reply = same ? {t:Math.floor(Date.now()/1000),h:{},s:{},p:{}} : initial?.data
        if (probe) {
          const {changed,syncedAt} = parseRowProbe(reply)
          if (changed.size) {
            const result = await requestRows(rowManifest(previous,changed))
            if (result.error) throw new Error(result.error.message)
            reply = result.data
          } else {
            reply = {t:Date.parse(syncedAt)/1000,h:{},s:{},p:{}}
          }
        }
        try { data = await mergeRowDelta(previous,manifest,reply) }
        catch {
          // Only retry malformed patches; leave the current saved copy intact
          // until the compatible replacement validates successfully.
          const repair = await supabase.rpc('get_offline_public_snapshot_delta',{p_hashes:{}}).abortSignal(AbortSignal.timeout(60000))
          if (repair.error) throw new Error(repair.error.message)
          data = mergeSnapshotDelta(null,repair.data)
        }
      } else {
        const request = (p_hashes:Record<string,string>) => supabase.rpc('get_offline_public_snapshot_delta',{p_hashes}).abortSignal(AbortSignal.timeout(60000))
        const result = await request(manifest)
        if (missingRpc(result.error)) {
          const full = await supabase.rpc('get_offline_public_snapshot_v3').abortSignal(AbortSignal.timeout(60000))
          if (full.error) throw new Error(full.error.message)
          data = full.data as Snapshot
        } else {
          if (result.error) throw new Error(result.error.message)
          try { data = mergeSnapshotDelta(previous,result.data) }
          catch {
            const repair = await request({})
            if (repair.error) throw new Error(repair.error.message)
            data = mergeSnapshotDelta(null,repair.data)
          }
        }
      }
      if (!data || data.version !== 1 || !offlineSections.every(k => Array.isArray(data[k])) || !hasCurrentSnapshot(data)) throw new Error('云端快照格式不正确')
      if (!state.enabled) return
      const snapshot=cleanSnapshot(data)!
      // Only the human-public, published snapshots; never include pending drafts or private subscriptions.
      if (!Array.isArray(snapshot.wikiVersions)) throw new Error('Wiki 历史快照格式不正确')
      const wikiSlugs = new Set(snapshot.wiki.map(w=>w.slug))
      snapshot.wikiVersions = snapshot.wikiVersions.filter(v=>wikiSlugs.has(v.slug))
      // Keep only the initials of users included in the public snapshot.
      const { conditionalCommunityRead } = await import('./conditional-community-read')
      const initialsSignal = AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
      const initialsResult = await conditionalCommunityRead('pinyin',null,
        ()=>supabase.rpc('get_all_pinyin_initials').abortSignal(initialsSignal),initialsSignal)
      const publicNames = new Set(snapshot.users.map(u=>u.name))
      snapshot.pinyinInitials = (initialsResult.error
        ? state.snapshot?.pinyinInitials ?? []
        : (initialsResult.data as Row[] | null) ?? []).filter((r:Row)=>publicNames.has(r.name))

      const { normalizePersonRegistry } = await import('./person-registry-source')
      const registrySignal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
      const registryResult=await conditionalCommunityRead('registry',null,()=>supabase.rpc('get_person_registry').abortSignal(registrySignal),registrySignal)
      const directory=normalizePersonRegistry(registryResult.data)
      if(!registryResult.error && directory) snapshot.personRegistry=directory
      else if(previous?.personRegistry) snapshot.personRegistry=previous.personRegistry
      // Attachment slots expire by design. Do not turn them into permanent offline copies.
      const candidates=await collectResources(snapshot)
      const attachments=candidates.filter(r=>r.kind==='attachment')
      const tokens=attachments.map(r=>attachmentToken(r.url)!).filter(Boolean)
      const statuses:Row[]=[]
      let statusError=''
      for(let i=0;i<tokens.length;i+=100) {
        const result=await supabase.rpc('get_file_link_statuses',{p_share_tokens:tokens.slice(i,i+100)}).abortSignal(AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS))
        if(result.error){statusError='部分附件状态未能确认，本次不会保存这些附件';continue}
        statuses.push(...(result.data??[]))
      }
      snapshot.fileStatuses=statuses
      // The saved content stays identical when no public section or verified file
      // status changed. The in-memory timestamp records this check; on restart
      // an old timestamp simply triggers another cheap manifest validation.
      if (unchangedSnapshot(previous,snapshot)) update({snapshot,error:statusError})
      else update({...await b.offlineSave(snapshot),error:statusError})
      const permanent=new Set(statuses.filter(r=>r.status==='active' && r.expires_at==null).map(r=>r.share_token))
      const items=candidates.filter(r=>r.kind!=='attachment'||permanent.has(attachmentToken(r.url)))
      const plan=await b.offlineAssetsPlan({items,skipped:candidates.length-items.length})
      update({resources:plan,stage:'resources',processed:plan.entries.length})
      const saved=new Set(plan.entries.map(e=>e.url))
      const remaining=items.filter(r=>!saved.has(r.url))
      let cursor=0
      await Promise.all(Array.from({length:Math.min(4,remaining.length)},async()=>{
        while(cursor<remaining.length && state.enabled && !isOfflineConnection()) {
          const item=remaining[cursor++]
          try {
            let entry:ResourceEntry
            if(item.kind==='attachment' && isProjectResource(item)) entry=await b.offlineAssetDownload(item)
            else {
              const {bytes,mime,name}=await downloadResource(item)
              entry=await b.offlineAssetSave({...item,mime,name},bytes)
            }
            update({resources:{...state.resources,entries:[...state.resources.entries,entry]}})
          } catch(e) {
            const label=item.name || new URL(item.url).hostname
            // Avoid logging share tokens, signed URLs or entire response bodies.
            const message=e instanceof Error && /^(HTTP \d+|不是受支持的图片|文件超过|响应无内容|空文件|Invalid resource size|Not a supported image|Resource exceeds|Untrusted resource redirect)/.test(e.message) ? e.message : '网络或资源访问失败'
            update({failures:state.failures+1,resourceErrors:[...state.resourceErrors.slice(-19),{kind:item.kind,label,message}]})
          }
          finally {update({processed:state.processed+1})}
        }
      }))
      update({resources:await b.offlineAssetsRead()})
    } catch (e) { update({ error: e instanceof Error ? e.message : String(e) }) }
    finally { update({ syncing: false,stage:'idle' }); running = undefined }
  })()
  return running
}
const dateSort = (a: Row, b: Row) => String(b.created_at).localeCompare(String(a.created_at)) || String(a.id).localeCompare(String(b.id))
const page = (rows: Row[], p: Row) => rows.slice(Math.max(0, Number(p.p_offset) || 0), Math.max(0, Number(p.p_offset) || 0) + Math.min(200, Math.max(1, Number(p.p_limit) || 50)))
export function offlineResult(s: Snapshot, name: string, p: Row): unknown {
  const posts = () => [...s.posts].sort((a,b) => Number(b.is_pinned)-Number(a.is_pinned) || dateSort(a,b))
  const profile = (key: string) => s.profiles.find(u => u.id === key || u.username === key) ?? null
  let rowsByArticle: Row[] | undefined
  const articleRows = (): Row[] => rowsByArticle ??= s.articles.map((a):Row => ({ ...a, result_type: 'article', like_count: a.upvote_count, has_js: a.has_js === true }))
  let byId: Map<string,Row> | undefined
  const groups = s.collections ?? []
  const members = (g: Row) => {
    byId ??= new Map(articleRows().map(a=>[a.id,a]))
    return (g.members as string[]).map(id=>byId!.get(id)).filter((a):a is Row=>!!a)
  }
  const groupFor = (a: Row) => groups.find(g=>g.members.includes(a.id))
  const meta = (g: Row) => ({collection_key:g.author_id+':'+g.prefix,collection_prefix:g.prefix,collection_title:g.title,collection_article_count:g.members.length})
  const comments = (source: string, target: string) => s.comments.filter(c => c.source === source && c.target === target).sort(dateSort).map(c => { const row = {...c}; delete row.source; delete row.target; return row })
  // Match the server's descending (timestamp, UUID) cursor, not an offset.
  const benbenRows = () => (s.benben ?? []).map((b):Row=>({...b,liked_by_me:false,is_mine:false,can_delete:false})).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))
  switch (name) {
    case 'get_benben_feed_page': {
      if (!s.benben) return undefined
      const time=p.p_before_time, id=p.p_before_id
      if ((time == null)!==(id == null)) return []
      return benbenRows().filter(b=>time==null || b.created_at<time || (b.created_at===time && b.id<id)).slice(0,20)
    }
    case 'get_benben_by_id': return s.benben ? benbenRows().filter(b=>b.id===p.p_id) : undefined
    case 'get_user_benben': {
      if (!s.benben) return undefined
      const u=profile(p.p_user_id)
      if (!u || (u.privacy_posts ?? 'public')!=='public') return []
      const offset=Math.max(0,Number(p.p_offset)||0)
      return benbenRows().filter(b=>b.author_id===u.id).slice(offset,offset+50).map(({id,content,created_at})=>({id,content,created_at}))
    }
    case 'get_agreement_page': return s.agreements?.filter(a=>a.slug===p.p_slug)
    case 'get_agreement_slugs': return s.agreements?.map(({slug})=>({slug})).sort((a,b)=>String(a.slug).localeCompare(String(b.slug)))
    case 'emoji_get_library': return s.emojiLibraries?.find(r=>r.user_id===p.p_user_id)?.library ?? {emojis:[],packs:[]}
    case 'emoji_user_packs': {const u=profile(p.p_username);return s.emojiLibraries?.find(r=>r.user_id===u?.id)?.publicPacks??[]}
    case 'get_page_assets': return s.wikiAssets?.find(r=>r.slug===p.p_slug)?.assets??[]
    case 'get_file_link_statuses': return (s.fileStatuses??[]).filter(r=>Array.isArray(p.p_share_tokens)&&p.p_share_tokens.includes(r.share_token))
    case 'get_person_registry': return s.personRegistry
    case 'get_all_users': return s.users
    case 'get_public_user_builtin_tags': return s.tags.filter(t => !p.p_user_id || t.user_id === p.p_user_id)
    case 'get_user_profile': return profile(p.p_username)
    case 'get_user_profile_by_id': return profile(p.p_user_id)
    case 'get_forum_posts': return posts()
    case 'get_forum_post': return s.posts.filter(x => x.id === p.p_post_id)
    case 'get_wiki_versions': {
      if (!s.wikiVersions) return undefined
      const limit=Math.max(1,Math.min(Number(p.p_limit??30),100))
      return s.wikiVersions.filter(v=>v.slug===p.p_slug&&(p.p_before==null||v.revision<p.p_before)).sort((a,b)=>b.revision-a.revision).slice(0,limit)
    }
    case 'get_wiki_version': return s.wikiVersions?.filter(v=>v.slug===p.p_slug&&v.revision===p.p_revision)
    case 'get_wiki_recent_changes': {
      if (!s.wikiVersions) return undefined
      const rows=s.wikiVersions.filter(v=>v.kind!=='baseline'&&(!p.p_kind||v.kind===p.p_kind)&&(!p.p_author||v.author_id===p.p_author))
      // The export preserves the database's exact descending timestamp, page UUID and revision order.
      const cursor=p.p_before==null?-1:rows.findIndex(v=>v.published_at===p.p_before&&v.page_id===p.p_before_page&&v.revision===p.p_before_revision)
      if(p.p_before!=null&&cursor<0)return undefined
      return rows.slice(cursor+1,cursor+1+Math.max(1,Math.min(Number(p.p_limit??30),100)))
    }
    case 'get_all_wiki_pages': return s.wiki.map(({ slug,title,frontmatter }) => ({ slug,title,frontmatter })).sort((a,b)=>String(a.slug).localeCompare(String(b.slug)))
    case 'get_all_wiki_page_contents': return s.wiki.map(({ slug,title,content,frontmatter,revision,updated_at }) => ({ slug,title,content,frontmatter,revision,updated_at })).sort((a,b)=>String(a.slug).localeCompare(String(b.slug)))
    case 'get_wiki_page': {
      const exact = s.wiki.find(w=>w.slug===p.p_slug)
      if(exact)return [exact]
      const alias = String(p.p_slug??'').toLocaleLowerCase()
      const redirect=s.wiki.find(w=>wikiAliasValues(w.frontmatter,'redirects').some(a=>a.toLocaleLowerCase()===alias))
      return redirect?[redirect]:[]
    }
    case 'get_comments': return comments(p.p_source,p.p_target)
    case 'get_plaza_categories': return s.categories
    case 'get_plaza_collection': {
      const g=groups.find(g=>g.author_id===p.p_author_id && g.prefix===String(p.p_prefix??'').trim().slice(0,2))
      return g ? members(g).reverse().map(a=>({...a,...meta(g),article_count:g.members.length})) : []
    }
    case 'get_plaza_article_navigation': {
      const a=articleRows().find(a=>a.id===p.p_article_id)
      const g=a && groupFor(a)
      if(!g)return []
      const rows=members(g), i=rows.findIndex(x=>x.id===a!.id)
      return [{...meta(g),collection_author_id:g.author_id,previous_slug:rows[i-1]?.slug??null,previous_title:rows[i-1]?.title??null,next_slug:rows[i+1]?.slug??null,next_title:rows[i+1]?.title??null}]
    }
    case 'get_plaza_article': return articleRows().filter(a => a.slug === p.p_slug)
    case 'get_plaza_articles':
    case 'get_plaza_feed_options': {
      if (p.p_liked || p.p_my) return undefined
      const q = String(p.p_search || '').toLowerCase()
      const categories = new Set<string>(p.p_category_id ? [p.p_category_id] : [])
      if (categories.size) for (let i=0;i<s.categories.length;i++) for (const c of s.categories) if (categories.has(c.parent_id)) categories.add(c.id)
      const key = p.p_sort_by === 'likes' ? 'upvote_count' : p.p_sort_by === 'updated_at' ? 'updated_at' : 'created_at'
      const eligible = articleRows().filter(a => !categories.size || categories.has(a.category_id))
      const matches = eligible.filter(a => !q || [a.title,searchableContent(String(a.content ?? '')),a.author_username].some(t=>String(t??'').toLowerCase().includes(q)))
      const rows:Row[]=[]
      for(const a of matches) {
        const g=groupFor(a)
        if(name==='get_plaza_articles'||p.p_expand_collections||q||!g)rows.push({...a,...(g?meta(g):{})})
      }
      if(name==='get_plaza_feed_options'&&!p.p_expand_collections)for(const g of groups) {
        if(!matches.some(a=>g.members.includes(a.id)))continue
        const latest=eligible.filter(a=>g.members.includes(a.id)).sort(dateSort)[0]
        if(latest)rows.push({...latest,...meta(g),id:null,slug:null,result_type:'collection',title:g.prefix,collection_latest_article_title:latest.title,collection_latest_article_slug:latest.slug})
      }
      const value = (a: Row) => {
        const all=a.result_type==='collection'?members(groups.find(g=>g.author_id+':'+g.prefix===a.collection_key)!):[a]
        if(p.p_sort_by==='likes')return all.reduce((sum,x)=>sum+Number(x.upvote_count??0),0)
        if(p.p_sort_by==='latest_comment')return all.map(x=>comments('plaza',x.id).find(c=>!c.deleted)?.created_at??'').sort().at(-1)??''
        if(p.p_sort_by==='updated_at')return all.map(x=>String(x[key]??'')).sort().at(-1)??''
        return String(a.created_at??'')
      }
      const sortValues=new Map(rows.map(a=>[a,value(a)]))
      rows.sort((a,b)=>{
        const av=sortValues.get(a)!,bv=sortValues.get(b)!
        if(p.p_sort_by==='latest_comment' && (!av || !bv))return Number(!av)-Number(!bv)||dateSort(a,b)
        return (p.p_sort_order==='asc'?1:-1)*(typeof av==='number'?Number(av)-Number(bv):String(av).localeCompare(String(bv))) || dateSort(a,b)
      })
      return page(rows,p)
    }
    case 'get_all_wishes': return s.wishes.filter(w => !p.p_tier || w.estimated_tier === p.p_tier).sort((a,b) => (a.status==='done'?2:a.status==='cancelled'?3:1)-(b.status==='done'?2:b.status==='cancelled'?3:1) || Number(b.extra_money??0)-Number(a.extra_money??0) || dateSort(a,b))
    case 'get_wish_by_id': return s.wishes.filter(w => w.id === p.p_id)
    case 'get_user_forum_posts': { const u=profile(p.p_username); return u?.privacy_posts === 'public' ? page(posts().filter(x=>x.author_id===u.id).sort(dateSort),p) : [] }
    case 'get_user_plaza_articles': { const u=profile(p.p_username); return u?.privacy_articles === 'public' ? page(articleRows().filter(x=>x.author_id===u.id).sort(dateSort),p) : [] }
    default: return undefined
  }
}
// Only allowlisted read RPCs can fall back; authorization errors and writes never do.
export async function offlineFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const b = offlineBridge()
  if (!b) return fetch(input, init)
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  const name = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(url.pathname)?.[1]
  const offlineError = () => new Response(JSON.stringify({ message: '当前离线，此功能需要联网', code: 'OFFLINE', details: null, hint: null }), { status: 503, headers: {'content-type':'application/json'} })
  if (!name || name.startsWith('get_offline_public_snapshot')) return presentationMode ? offlineError() : fetch(input, init)
  const fallback = async () => {
    await loadOffline()
    if (!state.enabled || !state.snapshot) return undefined
    let params: Row = {}
    try { params = typeof init?.body === 'string' ? JSON.parse(init.body) : {} } catch { return undefined }
    const result = offlineResult(state.snapshot,name,params)
    if (result === undefined) return undefined
    const range = new Headers(init?.headers).get('range')
    let body = result
    if (range && Array.isArray(result)) {
      const m = /^(\d+)-(\d+)$/.exec(range)
      if (m) body = result.slice(Number(m[1]),Number(m[2])+1)
    }
    return new Response(JSON.stringify(body), { status: 200, headers: {'content-type':'application/json'} })
  }
  if (isOfflineConnection()) {
    const cached = await fallback()
    return cached ?? offlineError()
  }
  try { return await fetch(input, init) }
  catch (error) {
    if (init?.signal?.aborted) throw error
    const cached = await fallback()
    if (cached) return cached
    throw error
  }
}

let indexedResources: ResourceEntry[] | undefined
let imagesByUrl = new Map<string,ResourceEntry>()
let attachmentsByUrl = new Map<string,ResourceEntry>()
export function cachedResource(value:string,kind?:'attachment'):ResourceEntry|undefined {
  if(!state.enabled)return
  const url=canonicalResourceUrl(value)
  if(!url)return
  if(indexedResources!==state.resources.entries){
    indexedResources=state.resources.entries
    imagesByUrl=new Map();attachmentsByUrl=new Map()
    for(const r of indexedResources){
      const map=r.kind==='attachment'?attachmentsByUrl:imagesByUrl
      if(!map.has(r.url))map.set(r.url,r)
    }
  }
  return (kind==='attachment'?attachmentsByUrl:imagesByUrl).get(url)
}
