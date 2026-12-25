'use client'
import { getSession } from './auth'
import { supabase } from './supabase'
import { getPinyinInitials, loadPinyinInitialsFromDB } from './pinyin-init-db'
import { getOfflineState, loadOffline, isOfflineConnection } from './offline'
import { getPersonRegistry } from './person-registry-source'
import type { PlazaUserInfo } from '@/types/plaza'

export class SandboxApiError extends Error {
  constructor(public code: string, message: string) { super(message); this.name='SandboxApiError' }
}
function fail(code:string,message:string):never { throw new SandboxApiError(code,message) }
function integer(v:unknown,min:number) { return typeof v==='number' && Number.isSafeInteger(v) && v>=min && v<=2147483647 }
function string(v:unknown,max:number) { return typeof v==='string' && Array.from(v).length<=max }
/** Only explicitly listed article-scoped capabilities. Never accept a caller-supplied article or user ID. */
export async function callSandboxApi(articleId:string, method:unknown, args:unknown, expectedUserId:string) {
  if(!Array.isArray(args))fail('INVALID_ARGUMENT','参数格式错误')
  const user=getSession()
  if(!user || user.userId!==expectedUserId)fail('UNAUTHORIZED','登录状态已改变')
  if(method==='getUserInfo') {
    if(args.length)fail('INVALID_ARGUMENT','参数错误')
    // Account credentials and student ID never enter author-controlled scripts.
    if(!isOfflineConnection()) await loadPinyinInitialsFromDB()
    await loadOffline()
    const current=getSession()
    if(!current || current.userId!==expectedUserId)fail('UNAUTHORIZED','登录状态已改变')
    const cached=getOfflineState().snapshot?.pinyinInitials?.find(r=>r.name===current.name)?.initials
    const registry=getPersonRegistry()
    const registered=[...registry.students,...registry.teachers].find(r=>r.name===current.name)?.initials
    const initials=getPinyinInitials(current.name)||cached||registered||null
    const info:PlazaUserInfo={username:current.username,userId:current.userId,initials:typeof initials==='string'?initials:null}
    return info
  }
  const write=method==='sendPoints'||method==='storage.setItem'
  if(isOfflineConnection())fail('OFFLINE',write?'当前离线，不能写入云端':'当前离线，此接口需要联网')
  switch(method){
    case 'sendPoints': {
      const [amount,cap,floor,once=false]=args
      if(args.length<3||args.length>4||!integer(amount,1)||!integer(cap,1)||!integer(floor,0)||typeof once!=='boolean')fail('INVALID_ARGUMENT','积分参数错误')
      const {data,error}=await supabase.rpc('send_plaza_points',{p_article_id:articleId,p_amount:amount,p_article_cap:cap,p_balance_floor:floor,p_once_per_user:once})
      if(error)fail(error.code||'RPC_ERROR',error.message)
      if(data!==true)fail('REJECTED','积分发放未成功')
      return {success:true}
    }
    case 'getArticleTips': {
      if(args.length)fail('INVALID_ARGUMENT','参数错误')
      const {data,error}=await supabase.rpc('get_plaza_article_tips',{p_article_id:articleId})
      if(error)fail(error.code||'RPC_ERROR',error.message)
      return data??[]
    }
    case 'storage.getItem': {
      if(args.length!==1||!string(args[0],256))fail('INVALID_ARGUMENT','存储键无效')
      const {data,error}=await supabase.rpc('get_plaza_storage',{p_article_id:articleId,p_key:args[0]})
      if(error)fail(error.code||'RPC_ERROR',error.message)
      return data??null
    }
    case 'storage.setItem': {
      if(args.length!==2||!string(args[0],256)||!string(args[1],65536))fail('INVALID_ARGUMENT','存储参数无效')
      const {data,error}=await supabase.rpc('set_plaza_storage',{p_article_id:articleId,p_key:args[0],p_value:args[1]})
      if(error)fail(error.code||'RPC_ERROR',error.message)
      if(data===false)fail('REJECTED','存储写入未成功')
      return true
    }
    default: fail('UNSUPPORTED','未知沙箱接口')
  }
}
