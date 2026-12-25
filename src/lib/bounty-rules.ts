import {integerError} from './form-validation'
import type {BountySummary} from './api/bounty'
export type Rules={each:string;slots:string}
export const defaultRules:Rules={each:'10',slots:'1'}
export function rulesErrors(value:Rules,balance:number|null,bounty?:BountySummary|null){
 const each=integerError(value.each,bounty?.each??10),slots=integerError(value.slots,bounty?.slots??1)
 const debit=each||slots?null:(Number(value.slots)-(bounty?.awarded??0))*Number(value.each)-(bounty?(bounty.slots-bounty.awarded)*bounty.each:0)
 const error=debit===null?'':!Number.isSafeInteger(debit)||debit<0||debit>2147483647?'积分总额超出范围':balance!==null&&debit>balance?'积分不足':''
 return {each,slots,debit,balance:error}
}
