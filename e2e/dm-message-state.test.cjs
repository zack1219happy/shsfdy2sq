const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),Module=require('node:module'),ts=require('typescript'),path=require('node:path')
const flush=()=>new Promise(resolve=>setImmediate(resolve))

function fixture(sendMessage,confirm=async()=>[]){
 const file=path.resolve(__dirname,'../src/app/dm/_components/useDmOutbox.ts')
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file))
 const owner='owner',recipient='recipient',session={userId:owner,username:'mine'}
 const events=new EventTarget()
 const data=new Map();let storageFailure=false
 const oldWindow=global.window,oldStorage=global.sessionStorage
 global.window=events
 global.sessionStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>{if(storageFailure)throw new Error('quota');data.set(k,v)},removeItem:k=>data.delete(k)}
 const realRequire=m.require.bind(m)
 m.require=id=>{
  if(id==='react')return {useSyncExternalStore:(_,snapshot)=>snapshot(),useCallback:fn=>fn,useEffect:()=>{}}
  if(id==='@/lib/auth')return {getSession:()=>session,getSessionIdentity:()=>session.userId}
  if(id==='@/lib/api/dm')return {sendMessage,getDmSendConfirmations:confirm}
  if(id==='@/lib/toast')return {errorMessage:e=>e.message,showErrorToast:()=>{}}
  if(id==='@/lib/private-client-data')return {PRIVATE_DATA_CLEARED:'clear'}
  return realRequire(id)
 }
 m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file)
 const api=m.exports
 return {...api,view:()=>api.useDmOutbox(owner,recipient),owner,recipient,events,data,failStorage:()=>{storageFailure=true},restore:()=>{global.window=oldWindow;global.sessionStorage=oldStorage}}
}
test('撤回早于发送确认到达时不会恢复原文，确认后队列只保留未发送任务',async()=>{
 let resolve
 const gate=new Promise(r=>resolve=r)
 const f=fixture(()=>gate)
 try{
  assert.equal(f.view().enqueue('原始私信'),true)
  assert.equal(f.view().entries.length,1)
  f.ingestDmRecall(f.owner,f.recipient,'server-id','2026-12-12T10:00:00Z')
  resolve({...f.view().entries[0].message,id:'server-id',client_request_id:f.view().entries[0].key});await flush()
  assert.equal(f.view().entries.length,0)
  assert.equal(f.view().messages.length,1)
  assert.equal(f.view().messages[0].content,'【消息已撤回】')
  assert.equal(f.view().displayed.length,1)
  assert.equal(f.data.size,0)
 }finally{f.restore()}
})
test('重新进入会话替换陈旧分页，但不覆盖更新的实时撤回；退出会话不会被在途发送恢复',async()=>{
 let resolve
 const gate=new Promise(r=>resolve=r)
 const f=fixture(()=>gate)
 try{
  const row={id:'old',sender_id:f.owner,sender_username:'mine',content:'旧消息',created_at:'2026-12-12T09:00:00Z',recalled_at:null,is_mine:true}
  f.ingestDmMessages(f.owner,f.recipient,[row])
  const started=f.dmReadRevision()
  f.ingestDmRecall(f.owner,f.recipient,row.id,'2026-12-12T10:00:00Z')
  f.ingestDmMessages(f.owner,f.recipient,[row],started)
  assert.equal(f.view().messages[0].content,'【消息已撤回】')
  f.ingestDmMessages(f.owner,f.recipient,[],f.dmReadRevision())
  assert.equal(f.view().messages.length,0)
  f.view().enqueue('等待发送');const task=f.view().entries[0];f.events.dispatchEvent(new Event('clear'));f.data.clear()
  resolve({...task.message,id:'after-logout',client_request_id:task.key});await flush()
  assert.equal(f.view().messages.length,0)
  assert.equal(f.view().entries.length,0)
  assert.equal(f.data.size,0)
 }finally{f.restore()}
})

test('自己的实时 INSERT 在发送响应前到达，立即合并且响应丢失不会复活失败气泡',async()=>{
 let reject
 const f=fixture(()=>new Promise((_,r)=>reject=r))
 try{
  f.view().enqueue('同一消息')
  const task=f.view().entries[0]
  const row={...task.message,id:'real',client_request_id:task.key,created_at:'2026-12-12T10:00:00.123456Z'}
  f.ingestDmMessages(f.owner,f.recipient,[row])
  assert.equal(f.view().displayed.length,1)
  assert.equal(f.view().displayed[0].key,task.key)
  assert.equal(f.view().messages[0].created_at,row.created_at)
  assert.equal(f.data.size,0)
  reject(new Error('lost response'));await flush()
  assert.equal(f.view().entries.length,0)
  assert.equal(f.view().displayed.length,1)
 }finally{f.restore()}
})

test('响应丢失且没有实时事件时，以服务端请求键查询确认；持久化失败时不接受发送',async()=>{
 let row,sends=0
 const f=fixture(async(_peer,content,key)=>{
  sends++;row={id:'real',sender_id:'owner',sender_username:'mine',content,created_at:'2026-12-12T10:00:00.123456Z',recalled_at:null,is_mine:true,client_request_id:key}
  throw new Error('lost response')
 },async(_peer,keys)=>row&&keys.includes(row.client_request_id)?[row]:[])
 try{
  assert.equal(f.view().enqueue('自动确认'),true)
  await flush()
  assert.equal(f.view().entries.length,0)
  assert.equal(f.view().messages.length,1)
  assert.equal(f.view().messages[0].created_at,row.created_at)
  f.failStorage()
  assert.equal(f.view().enqueue('不可丢失的输入'),false)
  assert.equal(sends,1)
  assert.equal(f.view().entries.length,0)
 }finally{f.restore()}
})
