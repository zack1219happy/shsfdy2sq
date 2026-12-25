import MarkdownIt from 'markdown-it'
import { luoguCollapsePlugin } from './md-plugins/luogu-collapse'
import { rawHtmlBlockPlugin } from './md-plugins/svg-block'
import type { PersonRegistry } from './people'

export type FormatRule = 'person' | 'separator' | 'blank' | 'math' | 'spacing' | 'paragraph'
export type FormatResult = {text:string; counts:Record<FormatRule,number>; ambiguous:string[]}
type Part = {text:string; kind:'plain'|'protected'|'math'|'person'}
const han = /\p{Script=Han}/u
const tick = String.fromCharCode(96)
const md = new MarkdownIt({html:true,linkify:true})
md.use(luoguCollapsePlugin).use(rawHtmlBlockPlugin)
md.block.ruler.before('fence','formatter_math',(state,start,end,silent)=>{
  const line=state.src.slice(state.bMarks[start]+state.tShift[start],state.eMarks[start])
  const open=/^(\$\$|\\\[)/.exec(line)
  if(!open || state.sCount[start]-state.blkIndent>=4)return false
  const close=open[1]==='$$'?'$$':'\\]'
  let stop=start, found=line.slice(open[1].length).includes(close)
  while(!found && ++stop<end){
    const next=state.src.slice(state.bMarks[stop]+state.tShift[stop],state.eMarks[stop])
    found=next.includes(close)
  }
  if(silent)return true
  const token=state.push('formatter_math','',0)
  token.map=[start,found?stop+1:end]
  token.meta={legacy:open[1]==='\\[',found}
  state.line=token.map[1]
  return true
},{alt:['paragraph','reference','blockquote','list']})

function peopleIndex(registry:PersonRegistry){
  type Candidate={initials:string;name:string;ref:string}
  const map=new Map<string,Candidate[]>()
  for(const [kind,entries] of [['stu',registry.students],['tch',registry.teachers]] as const){
    for(const e of entries){
      const valid=(key:string)=>{
        const matches=key.length===1?entries.filter(x=>x.initials.startsWith(key)):[]
        const prefix=entries.filter(x=>x.pinyinPrefix===key)
        const initial=entries.filter(x=>x.initials===key)
        const hyphen=entries.filter(x=>x.hyphenForm===key)
        const chosen=[matches,prefix,initial,hyphen].find(x=>x.length)
        return chosen?.length===1&&chosen[0]===e
      }
      const key=[e.initials,e.hyphenForm].find(x=>x&&/^[a-z][a-z-]*$/i.test(x)&&valid(x))
      const p={initials:e.initials,name:e.name,ref:key?'['+kind+':'+key+']':''}
      for(const k of new Set([p.initials,p.name])){
        if(k){const list=map.get(k)??[];list.push(p);map.set(k,list)}
      }
    }
  }
  return map
}
function escaped(s:string,i:number){
  let n=0;while(i>0&&s[--i]==='\\')n++
  return n%2!==0
}
function findClose(s:string,delimiter:string,from:number){
  let i=from
  while((i=s.indexOf(delimiter,i))!==-1){
    if(!escaped(s,i))return i
    i+=delimiter.length
  }
  return -1
}
function balanced(s:string,start:number,open:string,close:string){
  let level=0
  for(let i=start;i<s.length;i++){
    if(escaped(s,i))continue
    if(s[i]===open)level++
    if(s[i]===close&&--level===0)return i+1
  }
  return -1
}
const opaqueBlocks=new Set(['fence','code_block','html_block','raw_html_block','luogu_collapse','table_open','formatter_math'])
const layoutBlocks=new Set([...opaqueBlocks,'blockquote_open','bullet_list_open','ordered_list_open'])

export function formatWikiMarkdown(source:string,registry:PersonRegistry):FormatResult{
  const counts:FormatResult['counts']={person:0,separator:0,blank:0,math:0,spacing:0,paragraph:0}
  const ambiguity=new Set<string>(), people=peopleIndex(registry)
  const crlf=source.includes('\r\n')&&!source.replace(/\r\n/g,'').includes('\n')
  let text=source.replace(/\r\n/g,'\n')
  if(/^(?:[ \t]*\n)+/.test(text)){
    text=text.replace(/^(?:[ \t]*\n)+/,'');counts.blank++
  }
  function lookup(key:string,explicit:boolean){
    const candidates=people.get(key)
    if(!candidates?.length)return null
    if(!explicit&&(key.length<2||! /^[a-z]+$/.test(key)))return null
    if(candidates.length!==1||!candidates[0].ref){ambiguity.add(key);return null}
    counts.person++;return candidates[0].ref
  }
  function inline(s:string,split:boolean){
    if(s.includes('<') && md.parseInline(s,{})[0]?.children?.some(t=>t.type==='html_inline'))return s
    const parts:Part[]=[]
    const add=(value:string,kind:Part['kind'])=>{
      if(!value)return
      const last=parts.at(-1)
      if(kind==='plain'&&last?.kind==='plain')last.text+=value
      else parts.push({text:value,kind})
    }
    for(let i=0;i<s.length;){
      const tail=s.slice(i),ch=s[i]
      let m:RegExpExecArray|null
      // A decimal or date is prose, not a filename. Keep its internal spelling.
      if((m=/^\d+(?:[.,:/-]\d+)*(?![a-zA-Z0-9_./-])/.exec(tail))){
        add(m[0],'plain');i+=m[0].length;continue
      }
      if((m=/^(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:|tel:|data:)[^\s<>]+/i.exec(tail))||
         (m=/^(?:@[0-9a-zA-Z_-]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|:[a-zA-Z0-9_+-]+:|&(?:#x?[0-9a-f]+|[a-z][a-z0-9]+);)/i.exec(tail))||
         (m=/^(?:[a-zA-Z0-9_.-]+\/[^\s<>\[\]]+|[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)/.exec(tail))){
        add(m[0],'protected');i+=m[0].length;continue
      }
      if(ch===tick){
        let end=i;while(s[end]===tick)end++
        const len=end-i
        while(end<s.length){
          const p=s.indexOf(tick,end);if(p<0){end=s.length;break}
          end=p;while(s[end]===tick)end++
          if(end-p===len)break
        }
        add(s.slice(i,end),'protected');i=end;continue
      }
      if(ch==='$'||tail.startsWith('\\(')||tail.startsWith('\\[')){
        const open=tail.startsWith('$$')?'$$':ch==='$'?'$':tail.slice(0,2)
        const close=open==='\\('? '\\)':open==='\\['?'\\]':open
        const end=findClose(s,close,i+open.length)
        if(end>=i+open.length && !(open==='$'&&s[end+1]==='$')){
          const body=s.slice(i+open.length,end)
          const legacy=open.startsWith('\\')
          const delim=open==='\\('? '$':open==='\\['?'$$':open
          if(legacy&&body.includes('$'))add(s.slice(i,end+close.length),'protected')
          else{if(legacy)counts.math++;add(delim+body+delim,'math')}
          i=end+close.length;continue
        }
        const e=s.indexOf('\n',i),stop=e<0?s.length:e
        add(s.slice(i,stop),'protected');i=stop;continue
      }
      if(ch==='\\'){
        if(tail.startsWith('\\[[')){
          const end=s.indexOf(']]',i+3);if(end>=0){add(s.slice(i,end+2),'protected');i=end+2;continue}
        }
        add(s.slice(i,i+2),'protected');i+=2;continue
      }
      if(tail.startsWith('[[')){
        const end=s.indexOf(']]',i+2)
        if(end>=0){
          const label=s.slice(i+2,end)
          const ref=!label.includes('|')?lookup(label.trim(),true):null
          add(ref??s.slice(i,end+2),ref?'person':'protected');i=end+2;continue
        }
        add(tail,'protected');break
      }
      if(ch==='['||(ch==='!'&&s[i+1]==='[')){
        const start=ch==='!'?i+1:i
        let end=balanced(s,start,'[',']')
        if(end<0){add(tail,'protected');break}
        if(s[end]==='('){const p=balanced(s,end,'(',')');end=p<0?s.length:p}
        else if(s[end]==='['){const p=balanced(s,end,'[',']');end=p<0?s.length:p}
        else if(s[end]===':'){const p=s.indexOf('\n',end);end=p<0?s.length:p}
        const atom=s.slice(i,end)
        add(atom,/^\[(?:stu|tch):[^\]\n]+\]$/.test(atom)?'person':'protected');i=end;continue
      }
      if(ch==='<'&&/^<(?:\/?[a-zA-Z]|!|\?)/.test(tail)){
        const tag=/^<([a-zA-Z][\w:-]*)\b[^>]*>/.exec(tail)
        const end=tag?new RegExp('</'+tag[1]+'\\s*>','i').exec(tail.slice(tag[0].length)):null
        const stop=tag&&end?i+tag[0].length+end.index+end[0].length:s.indexOf('>',i)+1
        if(stop>i){add(s.slice(i,stop),'protected');i=stop;continue}
        add(tail,'protected');break
      }
      if((m=/^[a-zA-Z0-9_+-]+/.exec(tail))){
        const ref=lookup(m[0],false)
        add(ref??m[0],ref?'person':'plain');i+=m[0].length;continue
      }
      add(ch,'plain');i++
    }
    // Cross-line emphasis and inline HTML have meaningful structure. A
    // conservative formatter does not invent paragraph boundaries there.
    if(split && /[*_~<>]/.test(s)){
      const children=md.parseInline(s,{})[0]?.children??[]
      let depth=0
      for(const t of children){
        if(t.type==='softbreak'&&depth>0)split=false
        if(t.type==='html_inline')split=false
        if(['em_open','strong_open','s_open'].includes(t.type))depth++
        if(['em_close','strong_close','s_close'].includes(t.type))depth--
      }
    }
    let lineTail=''
    for(const part of parts){
      if(part.kind==='plain'){
        part.text=part.text.replace(/C(?:\+\+|#)(?=\p{Script=Han})/gu,match=>{counts.spacing++;return match+' '}).replace(/(\p{Script=Han})(?=[a-zA-Z0-9])|([a-zA-Z0-9])(?=\p{Script=Han})/gu,match=>{counts.spacing++;return match+' '})
        if(split){
          const chunks=part.text.split('\n')
          let next=chunks[0]
          lineTail+=chunks[0]
          for(let i=1;i<chunks.length;i++){
            const hard=/(?: {2,}|\\)$/.test(lineTail)||!lineTail.trim()||/^(?: {4}|\t)/.test(chunks[i])
            next+=(hard?'\n':'\n\n')+chunks[i]
            if(!hard)counts.paragraph++
            lineTail=chunks[i]
          }
          part.text=next
        }
      }
      if(!split||part.kind!=='plain')lineTail=part.text.includes('\n')?part.text.slice(part.text.lastIndexOf('\n')+1):lineTail+part.text
    }
    for(let i=1;i<parts.length;i++){
      const prev=parts[i-1],next=parts[i]
      const a=Array.from(prev.text).at(-1)??'',b=Array.from(next.text)[0]??''
      const boundary=(atom:Part)=>atom.kind==='math'||atom.kind==='person'
      if((prev.kind==='plain'&&han.test(a)&&boundary(next))||(boundary(prev)&&next.kind==='plain'&&han.test(b))){
        prev.text+=' ';counts.spacing++
      }
    }
    return parts.map(p=>p.text).join('')
  }
  const lines=text.split('\n'), tokens=md.parse(text,{})
  type Edit={from:number;to:number;lines:string[]}
  const edits:Edit[]=[]
  const protectedLines=new Set<number>()
  for(const token of tokens){
    if(!token.map)continue
    const [from,to]=token.map
    if(opaqueBlocks.has(token.type))for(let i=from;i<to;i++)protectedLines.add(i)
    if(token.type==='formatter_math'&&token.meta?.legacy&&token.meta?.found){
      const raw=lines.slice(from,to).join('\n')
      const begin=raw.indexOf('\\['),end=raw.lastIndexOf('\\]')
      if(begin>=0&&end>begin&&!raw.slice(begin+2,end).includes('$')){
        edits.push({from,to,lines:(raw.slice(0,begin)+'$$'+raw.slice(begin+2,end)+'$$'+raw.slice(end+2)).split('\n')});counts.math++
      }
    }
  }
  for(const token of tokens){
    if(!token.map||!['paragraph_open','heading_open'].includes(token.type))continue
    const [from,to]=token.map
    if(Array.from({length:to-from},(_,i)=>from+i).some(i=>protectedLines.has(i)))continue
    const end=token.type==='heading_open'&&['=','-'].includes(token.markup)?to-1:to
    if(end<=from)continue
    const raw=lines.slice(from,end).join('\n')
    const next=inline(raw,token.type==='paragraph_open'&&token.level===0)
    if(raw!==next)edits.push({from,to:end,lines:next.split('\n')})
  }
  for(const e of edits.sort((a,b)=>b.from-a.from))lines.splice(e.from,e.to-e.from,...e.lines)
  text=lines.join('\n')
  const after=text.split('\n'), blocks=md.parse(text,{})
  const blocked=new Set<number>()
  for(const t of blocks)if(t.map&&layoutBlocks.has(t.type))for(let i=t.map[0];i<t.map[1];i++)blocked.add(i)
  const hrEdits:Edit[]=[]
  const rules=new Set(blocks.filter(t=>t.type==="hr"&&t.level===0&&t.map).map(t=>t.map![0]))
  for(const t of blocks){
    if(t.type!=='hr'||t.level!==0||!t.map)continue
    const i=t.map[0]
    if(blocked.has(i))continue
    let next=i+1;while(next<after.length&&(!after[next].trim()||rules.has(next)))next++
    if(blocks.some(b=>b.type==='heading_open'&&b.level===0&&b.map?.[0]===next)){
      hrEdits.push({from:i,to:i+1,lines:[]});counts.separator++;continue
    }
    if(i>0&&after[i-1].trim()){hrEdits.push({from:i,to:i,lines:['']});counts.separator++}
    if(i+1<after.length&&after[i+1].trim()){hrEdits.push({from:i+1,to:i+1,lines:['']});counts.separator++}
  }
  for(const e of hrEdits.sort((a,b)=>b.from-a.from))after.splice(e.from,e.to-e.from,...e.lines)
  text=after.join('\n')
  const final=text.split('\n'), protect=new Set<number>()
  for(const t of md.parse(text,{}))if(t.map&&layoutBlocks.has(t.type))for(let i=t.map[0];i<t.map[1];i++)protect.add(i)
  const out:string[]=[]
  for(let i=0;i<final.length;){
    if(final[i].trim()||protect.has(i)){out.push(final[i++]);continue}
    let j=i+1;while(j<final.length&&!final[j].trim()&&!protect.has(j))j++
    if(j===final.length)out.push(...final.slice(i,j))
    else if(out.length===0){counts.blank++}
    else{out.push(final[i]);if(j-i>1)counts.blank++}
    i=j
  }
  const result=out.join('\n')
  return {text:crlf?result.replace(/\n/g,'\r\n'):result,counts,ambiguous:[...ambiguity]}
}
