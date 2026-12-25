/** In-memory validators. Never serve a hit without an authorized server reply. */
export type ConditionalKind = 'forum_cards'|'forum_search'|'forum_post'|'article'|'wiki_assets'|'wiki_nav'|'wiki_docs'|'registry'|'pinyin'|'users'|'comments'|'conversations'
export type ConditionalReply = {data:unknown;error:{code?:string;message:string}|null}
type Transport = (kind:ConditionalKind,arg:string|null,validator:string|null,signal?:AbortSignal,rows?:Record<string,string>)=>PromiseLike<ConditionalReply>
const record = (v: unknown): v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v)
const validHash = (v: unknown): v is string => typeof v==='string' && /^[a-f0-9]{64}$/.test(v)
const invalid = {data:null,error:{message:'云端校验响应格式不正确'}}
const changedSession = {data:null,error:{message:'登录状态已变化，请重试'}}
const rowKey=(kind:ConditionalKind)=>kind==='comments'?'id':kind==='conversations'?'conversation_id':null
const MAX_BYTES = 8*1024*1024

export function createConditionalReads(transport:Transport,identity:()=>string,online:()=>boolean) {
  const cache=new Map<string,{v:string;d:unknown;size:number;rows?:Record<string,string>}>()
  const inflight = new Map<string,Promise<ConditionalReply>>()
  let owner=''
  let generation=0
  let used=0
  let missingUntil=0
  let inboxMissingUntil=0
  const clear=()=>{ cache.clear();inflight.clear();used=0;generation++ }
  function remove(k:string) {
    const hit=cache.get(k)
    if (hit) {cache.delete(k);used-=hit.size}
  }
  function save(k:string,v:string,d:unknown,rows?:Record<string,string>) {
    const size=((JSON.stringify(d)?.length??0)+(rows?JSON.stringify(rows).length:0))*2
    remove(k)
    if (size>MAX_BYTES) return
    while (cache.size && (used+size>MAX_BYTES || cache.size>=40)) remove(cache.keys().next().value!)
    used+=size
    cache.set(k,{v,d,size,rows})
  }
  async function readOnce(kind:ConditionalKind,arg:string|null,legacy:()=>PromiseLike<ConditionalReply>,signal?:AbortSignal):Promise<ConditionalReply> {
    signal?.throwIfAborted()
    const who=identity()
    if (who!==owner) {clear();owner=who}
    if (!who || !online()) return legacy()
    const field=rowKey(kind)
    if (Date.now()<(field?inboxMissingUntil:missingUntil)) {
      const result=await legacy()
      signal?.throwIfAborted()
      return identity()===who?result:changedSession
    }
    const key=JSON.stringify([kind,arg])
    const gen=generation
    const memo=cache.get(key)
    const current=()=>identity()===who && generation===gen
    let response=await transport(kind,arg,memo?.v??null,signal)
    signal?.throwIfAborted()
    if (!current()) return changedSession
    // A root validator is enough for the common unchanged case. Only transmit row
    // hashes when the authorized server reports a changed snapshot.
    if(field&&!response.error&&record(response.data)&&response.data.need_rows===true) {
      if(!memo?.rows||!validHash(response.data.v)) {remove(key);return invalid}
      response=await transport(kind,arg,memo.v,signal,memo.rows)
      signal?.throwIfAborted()
      if(!current())return changedSession
      if(record(response.data)&&response.data.need_rows===true) {remove(key);return invalid}
    }
    if (response.error) {
      if (response.error.code==='PGRST202') {
        if(field) inboxMissingUntil=Date.now()+60_000
        else missingUntil=Date.now()+60_000
        const old=await legacy()
        signal?.throwIfAborted()
        return current()?old:changedSession
      }
      remove(key)
      return response
    }
    const body=response.data
    if (body===true) {
      if (!memo || kind==='article' || (field&&!memo.rows)) return invalid
      return {data:structuredClone(memo.d),error:null}
    }
    if (!record(body)) return invalid
    if (kind==='article' && body.missing===true) {
      remove(key)
      return {data:[],error:null}
    }
    if (!validHash(body.v)) return invalid
    if(field) {
      // Ordered row patches contain only changed authorized records. Reject incomplete or
      // ambiguous replies; never guess the missing row or use a stale cache hit.
      if(!Array.isArray(body.p)) {remove(key);return invalid}
      const rows=Object.create(null) as Record<string,string>
      const entries=new Map<string,unknown>()
      if(Object.hasOwn(body,'o')) {
        if(!memo?.rows || !Array.isArray(memo.d) || !Array.isArray(body.o)) {remove(key);return invalid}
        for(const row of memo.d) if(record(row) && typeof row[field]==='string') {
          const id=row[field] as string
          const h=memo.rows[id]
          if(validHash(h)) {entries.set(id,row);rows[id]=h}
        }
      }
      const changed=new Set<string>()
      for(const pair of body.p) {
        if(!Array.isArray(pair)||pair.length!==2||!validHash(pair[0])||!record(pair[1])||typeof pair[1][field]!=='string') {remove(key);return invalid}
        const id=pair[1][field] as string
        if(changed.has(id)) {remove(key);return invalid}
        changed.add(id);entries.set(id,pair[1]);rows[id]=pair[0]
      }
      const order=Object.hasOwn(body,'o')?body.o:[...changed]
      const ordered=new Set(Array.isArray(order)?order:[])
      if(!Array.isArray(order)||ordered.size!==order.length||order.some(id=>typeof id!=='string'||!entries.has(id))||
        [...changed].some(id=>!ordered.has(id))) {remove(key);return invalid}
      const d=order.map(id=>entries.get(id))
      const next=Object.create(null) as Record<string,string>
      for(const id of order) next[id]=rows[id]
      save(key,body.v,structuredClone(d),next)
      return {data:structuredClone(d),error:null}
    }
    let d:unknown
    if (Object.hasOwn(body,'d')) d=body.d
    else if (kind==='article' && memo?.v===body.v) d=memo.d
    else return invalid
    if (kind==='article' && (!record(body.m) || (typeof d!=='string' && d!==null))) return invalid
    save(key,body.v,structuredClone(d))
    return {data:kind==='article'?[{...(body.m as Record<string,unknown>),content:d}]:d,error:null}
  }
  async function read(kind:ConditionalKind,arg:string|null,legacy:()=>PromiseLike<ConditionalReply>,signal?:AbortSignal) {
    const who=identity()
    if (who!==owner) {clear();owner=who}
    if (signal || !who || !online() || inflight.size>=40) return readOnce(kind,arg,legacy,signal)
    const key=JSON.stringify([who,kind,arg])
    let pending=inflight.get(key)
    if(!pending) {
      pending=readOnce(kind,arg,legacy)
      inflight.set(key,pending)
      const alsoDelete=()=>{if(inflight.get(key)===pending)inflight.delete(key)}
      void pending.then(alsoDelete,alsoDelete)
    }
    const reply=await pending
    return {data:structuredClone(reply.data),error:reply.error}
  }
  return {read,clear}
}
