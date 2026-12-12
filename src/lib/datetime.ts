import { SHANGHAI_TIME_ZONE } from './constants'

const locale='zh-CN'
const options={timeZone:SHANGHAI_TIME_ZONE} as const
const dateFormatter=new Intl.DateTimeFormat(locale,{...options,year:'numeric',month:'2-digit',day:'2-digit'})
const clockFormatter=new Intl.DateTimeFormat(locale,{...options,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const longDayFormatter=new Intl.DateTimeFormat(locale,{...options,year:'numeric',month:'long',day:'numeric',weekday:'long'})
function parts(value:string|null|undefined) {
  if(!value)return null
  const date=new Date(value)
  if(!Number.isFinite(date.getTime()))return null
  const p=Object.fromEntries(dateFormatter.formatToParts(date).map(p=>[p.type,p.value]))
  return {date,year:p.year,month:p.month,day:p.day}
}
export function formatCalendarDate(value:string|null|undefined):string {
  const p=parts(value)
  return p?`${p.year}-${p.month}-${p.day}`:''
}
export function formatDateShort(value:string|null|undefined):string {
  const p=parts(value)
  return p?`${p.month}-${p.day}`:''
}
export function formatClock(value:string|null|undefined):string {
  const p=parts(value)
  return p?clockFormatter.format(p.date):''
}
export function formatDateTime(value:string|null|undefined):string {
  const day=formatCalendarDate(value)
  return day?day+' '+formatClock(value):''
}
export function formatLongDay(value:string|null|undefined):string {
  const p=parts(value)
  return p?longDayFormatter.format(p.date):''
}
export function formatDate(value:string|null|undefined,now=Date.now()):string {
  const p=parts(value)
  if(!p)return ''
  const mins=Math.floor((now-p.date.getTime())/60000)
  if(mins<0)return formatDateTime(value)
  if(mins<1)return '刚刚'
  if(mins<60)return mins+' 分钟前'
  const hours=Math.floor(mins/60)
  if(hours<24)return hours+' 小时前'
  const days=Math.floor(hours/24)
  if(days<7)return days+' 天前'
  return formatDateTime(value)
}
export function formatMessageTime(value:string|null|undefined,now=Date.now()):string {
  const p=parts(value),current=parts(new Date(now).toISOString())
  if(!p||!current)return ''
  if(p.year===current.year&&p.month===current.month&&p.day===current.day)return formatClock(value)
  return (p.year===current.year?formatDateShort(value):formatCalendarDate(value))+' '+formatClock(value)
}
