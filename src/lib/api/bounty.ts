'use client'
import {supabase} from '../supabase'
import {getSessionIdentity} from '../auth'
import {isOfflineConnection} from '../offline'
import {awaitCommunitySignal,COMMUNITY_REQUEST_TIMEOUT_MS} from '../network-policy'
export type BountySummary={each:number;slots:number;awarded:number}
export type Award={comment_id:string;recipient_id:string;amount:number}
export type PostMeta={version:number;bounty:BountySummary|null;awards:Award[]}
export type VersionInfo={id:number;time:string}
export type PostVersion=VersionInfo&{title:string;body:string;each:number|null;slots:number|null}
async function rpc<T>(name:string,args:Record<string,unknown>={},legacy?:T):Promise<T>{
 const identity=getSessionIdentity(), signal=AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS)
 const {data,error}=await awaitCommunitySignal(supabase.rpc(name,args).abortSignal(signal),signal)
 if(identity!==getSessionIdentity())throw Error('会话已变更')
 if(error){if(legacy!==undefined&&error.code==='PGRST202')return legacy;throw Error(error.message)}
 return data as T
}
export async function bountyCards():Promise<Record<string,BountySummary>>{return isOfflineConnection()?{}:rpc('get_forum_bounty_cards',{}, {})}
export async function postMeta(id:string):Promise<PostMeta|null>{return isOfflineConnection()?null:rpc('get_forum_post_meta',{p_post_id:id},null)}
export function postVersions(id:string,before:number|null=null){return rpc<VersionInfo[]>('get_forum_post_versions',{p_post_id:id,p_before:before,p_limit:30})}
export function postVersion(id:string,version:number){return rpc<PostVersion|null>('get_forum_post_version',{p_post_id:id,p_version:version})}
export function createBounty(title:string,content:string,excluded:string[],agent:boolean,each:number,slots:number,requestId:string){return rpc<string>('create_forum_bounty',{p_title:title,p_content:content,p_excluded_visibility:excluded,p_agent_visible:agent,p_each:each,p_slots:slots,p_request_id:requestId})}
export function editPostVersion(id:string,title:string,content:string,excluded:string[],agent:boolean,version:number,each:number|null,slots:number|null){return rpc<boolean>('edit_forum_post_versioned',{p_post_id:id,p_title:title,p_content:content,p_excluded_visibility:excluded,p_agent_visible:agent,p_expected_version:version,p_each:each,p_slots:slots})}
export function awardBounty(id:string,comment:string,version:number,amount:number,reason:string){return rpc<boolean>('award_forum_bounty',{p_post_id:id,p_comment_id:comment,p_expected_version:version,p_expected_amount:amount,p_reason:reason})}
