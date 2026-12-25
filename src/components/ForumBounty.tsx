'use client'
import {useEffect,useState} from 'react'
import Modal from '@/components/Modal'
import TableOfContents from '@/components/TableOfContents'
import WikiContent from '@/components/WikiContent'
import FieldError from '@/components/FieldError'
import {invalidField,textError} from '@/lib/form-validation'
import {useValidationVisibility} from '@/hooks/useValidationVisibility'
import {postVersions,postVersion,type BountySummary,type VersionInfo,type PostVersion} from '@/lib/api/bounty'
import {getSessionIdentity} from '@/lib/auth'
import {formatDateTime} from '@/lib/datetime'
import {showErrorToast,errorMessage} from '@/lib/toast'
import styles from '@/styles/forum.module.css'
import toc from '@/styles/toc.module.css'
import modalStyles from '@/styles/modal.module.css'
import {rulesErrors,type Rules} from '@/lib/bounty-rules'
export {rulesErrors,defaultRules,type Rules} from '@/lib/bounty-rules'
type Validation=Pick<ReturnType<typeof useValidationVisibility>,'touch'|'isVisible'>
export function RulesFields({value,onChange,balance,bounty,validation}:{value:Rules;onChange:(v:Rules)=>void;balance:number|null;bounty?:BountySummary|null;validation:Validation}){
 const errors=rulesErrors(value,balance,bounty),visible=validation.isVisible('bounty-each')||validation.isVisible('bounty-slots')
 return <div className={styles.bountyPanel}><b>悬赏设置</b><div className={styles.bountyFields}>
 {([{key:'each',label:'每人',unit:'积分'},{key:'slots',label:'名额',unit:'人'}] as const).map(({key,label,unit})=><div key={key} className="validated-field"><label>{label} <input type="text" inputMode="numeric" aria-label={key==='each'?'每人积分':'名额'} className={styles.bountyInput} value={value[key]} onChange={e=>onChange({...value,[key]:e.target.value})} onFocus={()=>validation.touch('bounty-'+key)} {...invalidField(errors[key]||errors.balance,validation.isVisible('bounty-'+key))}/> {unit}</label><FieldError error={errors[key]} visible={validation.isVisible('bounty-'+key)}/></div>)}</div>
 <FieldError error={errors.balance} visible={visible}/><span className={styles.bountyHint}>{errors.debit!==null&&<>{bounty?'本次追加托管':'发布时扣除'} <strong>{errors.debit}</strong> 积分</>}{balance!==null&&<> · 余额 {balance} 积分</>}</span></div>
}
export function BountyStatus({bounty}:{bounty:BountySummary|null}){return bounty?<div className={styles.bountyStatus}><strong className={styles.bountyLabel}>悬赏 · 每人 {bounty.each} 积分</strong>　<span>{bounty.awarded}/{bounty.slots} 人已领取</span></div>:null}
const historyTime=(time:string)=>formatDateTime(time)+':'+String(new Date(time).getUTCSeconds()).padStart(2,'0')
const cancel=modalStyles.dialogBtn+' '+modalStyles.dialogBtnCancel
const confirm=modalStyles.dialogBtn+' '+modalStyles.dialogBtnConfirm
export function PostHistory({id,author,version}:{id:string;author:string;version:number}){
 const identity=getSessionIdentity(),[versions,setVersions]=useState<VersionInfo[]>([]),[more,setMore]=useState(false),[open,setOpen]=useState(false),[selected,setSelected]=useState<PostVersion|null>(null),[pending,setPending]=useState(false),[error,setError]=useState('')
 useEffect(()=>{let live=true;void postVersions(id).then(v=>{if(live&&identity===getSessionIdentity()){setVersions(v);setMore(v.length===30);setError('')}}).catch(e=>{if(live)setError(errorMessage(e))});return()=>{live=false}},[id,version,identity])
 async function loadMore(){if(pending)return;setPending(true);try{const v=await postVersions(id,versions.at(-1)?.id??null);if(getSessionIdentity()!==identity)return;setVersions(old=>[...old,...v.filter(a=>!old.some(b=>b.id===a.id))]);setMore(v.length===30);setError('')}catch(e){setError(errorMessage(e))}finally{setPending(false)}}
 async function choose(v:VersionInfo){setOpen(true);setPending(true);setSelected(null);try{const data=await postVersion(id,v.id);if(getSessionIdentity()!==identity)return;if(!data)throw Error('版本不可访问');setSelected(data)}catch(e){showErrorToast(errorMessage(e))}finally{setPending(false)}}
 const list=<><ul className={toc.list}>{versions.map(v=><li key={v.id}><button type="button" className={toc.historyItem+' '+(v.id===version?toc.active:'')} aria-current={v.id===version?'true':undefined} onClick={()=>void choose(v)}><time dateTime={v.time}>{historyTime(v.time)}</time></button></li>)}</ul>{error&&<p role="alert">{error}</p>}{(more||error)&&<button className={cancel} disabled={pending} onClick={()=>void loadMore()}>{error?'重试':'加载更多'}</button>}</>
 return <><TableOfContents historyOnly headings={[]} extra={list}/><button data-history-fallback className={styles.btn+' '+styles.btnOutline} onClick={()=>{setSelected(null);setOpen(true)}}>历史版本</button>{open&&<Modal title="历史版本" onClose={()=>setOpen(false)} size="wide" footer={<button className={cancel} onClick={()=>selected?setSelected(null):setOpen(false)}>{selected?'返回列表':'关闭'}</button>}>{pending?'加载中…':selected?<><h3>{selected.title}</h3><p>{historyTime(selected.time)} {selected.each?' · 每人 '+selected.each+' 积分 / '+selected.slots+' 人':''}</p><WikiContent content={selected.body} className="wiki-body" contextUserId={author}/></>:list}</Modal>}</>
}
export function AwardReasonModal({onClose,onReason}:{onClose:()=>void;onReason:(reason:string)=>void}){
 const [reason,setReason]=useState(''),v=useValidationVisibility(),error=textError(reason,240,'代发原因')
 return <Modal title="管理员发奖" onClose={onClose} size="compact" footer={<><button className={cancel} onClick={onClose}>取消</button><button className={confirm} onClick={()=>{v.revealAll();if(!error)onReason(reason.trim())}}>继续</button></>}><div className="validated-field"><label htmlFor="bounty-reason">代发原因</label><textarea id="bounty-reason" value={reason} onChange={e=>setReason(e.target.value)} onFocus={()=>v.touch('reason')} {...invalidField(error,v.isVisible('reason'))}/><FieldError error={error} visible={v.isVisible('reason')}/></div></Modal>
}
