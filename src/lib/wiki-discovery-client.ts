'use client'

import { COMMUNITY_REQUEST_TIMEOUT_MS } from './network-policy'
import { supabase } from './supabase'
import { isOfflineConnection } from './offline'
import type { WikiBacklink, WikiSearchResult } from './wiki-discovery'

type Result<T> = {results:T[];pageCount:number}
type Operation = 'backlinks' | 'search'
let unavailableUntil = 0

async function run<T extends WikiBacklink>(operation:Operation,value:string,signal?:AbortSignal):Promise<Result<T>> {
  if(signal?.aborted)throw signal.reason
  if(!isOfflineConnection() && Date.now() >= unavailableUntil) {
    try {
      const {data,error} = await supabase.functions.invoke('wiki-discovery',{
        body:{version:1,operation,value},signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS),
      })
      if(error){
        const status=(error.context as Response | undefined)?.status
        if(status===401||status===403)throw Object.assign(new Error('登录状态已失效，请重新登录'),{authorization:true})
        if(status===404) unavailableUntil=Date.now()+30000
        throw error
      }
      if(data?.version!==1 || !Array.isArray(data.results) || !Number.isInteger(data.pageCount) || data.pageCount<0 ||
        !data.results.every((r:WikiSearchResult)=>typeof r.slug==='string' && typeof r.title==='string' &&
          (operation==='backlinks'||(typeof r.snippet==='string'&&Number.isFinite(r.score))))) throw Error('Invalid discovery response')
      return data as Result<T>
    } catch(e) {
      if(signal?.aborted)throw signal.reason
      if((e as {authorization?:boolean})?.authorization)throw e
      // An old deployment or temporary Edge failure retains the existing
      // exact local search algorithm. Never fall back after auth rejection.
    }
  }
  const [{fetchWikiPageIndex},{loadPersonRegistry},discovery]=await Promise.all([
    import('./wiki-index'),import('./person-registry-source'),import('./wiki-discovery'),
  ])
  const [pages,registry]=await Promise.all([fetchWikiPageIndex(),loadPersonRegistry()])
  if(signal?.aborted)throw signal.reason
  const results=operation==='backlinks'?discovery.findWikiBacklinks(value,pages,registry):discovery.searchWikiPages(value,pages,registry)
  return {results:results as T[],pageCount:pages.length}
}

export async function fetchWikiBacklinks(slug:string,signal?:AbortSignal):Promise<WikiBacklink[]> {
  return (await run<WikiBacklink>('backlinks',slug,signal)).results
}
export function searchWiki(query:string,signal?:AbortSignal):Promise<Result<WikiSearchResult>> {
  return run<WikiSearchResult>('search',query,signal)
}
