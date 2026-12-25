import { formatDate, formatDateTime, formatMessageTime, formatClock, formatCalendarDate } from '@/lib/datetime'

export default function CommunityTime({value,mode='relative',className}:{value:string|null|undefined;mode?:'relative'|'absolute'|'message'|'clock'|'date';className?:string}){
  if(!value || !Number.isFinite(Date.parse(value)))return null
  const format={relative:formatDate,absolute:formatDateTime,message:formatMessageTime,clock:formatClock,date:formatCalendarDate}[mode]
  return <time className={className} dateTime={value} title={formatDateTime(value)+'（北京时间）'}>{format(value)}</time>
}
