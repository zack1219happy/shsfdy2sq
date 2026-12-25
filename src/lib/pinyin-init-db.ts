/**
 * 拼音首字母 — 数据库驱动的查找模块
 *
 * 在客户端初始化时从 Supabase 加载所有 initials 到内存 Map，
 * 之后 getPinyinInitials 保持同步调用。
 *
 * 支持并发等待：若首次加载尚未完成，后续 loadPinyinInitialsFromDB()
 * 调用会等待同一 Promise 完成，而非直接跳过。
 */

import { conditionalCommunityRead } from './conditional-community-read'
import { supabase } from './supabase'
import { getSessionIdentity } from './auth'
import { getOfflineState,isOfflineConnection } from './offline'
import { PRIVATE_DATA_CLEARED } from './private-client-data'

// ----- DB 缓存 ------

let dbLoaded = false
let dbLoading: Promise<void> | null = null
const dbMap = new Map<string, string>()
let owner=''
let generation=0
function scope(){return isOfflineConnection()&&getOfflineState().enabled&&getOfflineState().snapshot?'offline':getSessionIdentity()}
function clear(){generation++;dbMap.clear();dbLoaded=false;dbLoading=null;owner=''}
if(typeof window!=='undefined')window.addEventListener(PRIVATE_DATA_CLEARED,clear)

/**
 * 从 Supabase 加载所有拼音首字母到内存缓存
 * 可在应用初始化时调用，或按需调用
 * 多次调用共享同一 Promise，不会重复发起请求
 */
export async function loadPinyinInitialsFromDB(): Promise<void> {
  const who=scope()
  if(who!==owner){clear();owner=who}
  if(!who)return
  if(who==='offline') {
    dbMap.clear()
    for(const row of getOfflineState().snapshot?.pinyinInitials??[]) dbMap.set(row.name,row.initials)
    return
  }
  if (dbLoaded) return
  if (dbLoading) return dbLoading
  const gen=generation
  const job = (async () => {
    try {
      const { data, error } = await conditionalCommunityRead('pinyin',null,()=>supabase.rpc('get_all_pinyin_initials'))
      if(gen!==generation||scope()!==who)return
      if (error) {
        console.warn('从数据库加载拼音首字母失败:', error.message)
        return
      }
      if (Array.isArray(data)) {
        dbMap.clear()
        for (const row of data) dbMap.set(row.name, row.initials)
        dbLoaded = true
      }
    } catch (e) {
      console.warn('从数据库加载拼音首字母异常:', e)
    }
  })()
  dbLoading=job
  void job.finally(()=>{if(dbLoading===job)dbLoading=null})
  return job
}

/** 同步获取拼音首字母，仅从 DB 缓存查找 */
export function getPinyinInitials(name: string): string {
  return scope()===owner ? dbMap.get(name) ?? '' : ''
}
