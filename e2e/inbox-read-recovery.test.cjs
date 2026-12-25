const {test}=require('node:test')
const assert=require('node:assert/strict')
const {awaitCommunitySignal,COMMUNITY_REQUEST_TIMEOUT_MS,INBOX_RECONCILIATION_INTERVAL_MS}=require('../src/lib/network-policy.ts')
const {readLegacyUnreadCounts}=require('../src/lib/unread-count-fallback.ts')

test('inbox deadline rejects hung SDK operation even before fetch and late result is ignored',async()=>{
 const controller=new AbortController()
 let resolve
 const hanging=new Promise(r=>{resolve=r})
 const request=awaitCommunitySignal(hanging,controller.signal)
 controller.abort()
 await assert.rejects(request,{name:'AbortError'})
 resolve(12)
 assert.equal(await awaitCommunitySignal(Promise.resolve(7),new AbortController().signal),7)
 assert.equal(COMMUNITY_REQUEST_TIMEOUT_MS,45000)
})
test('old server independent count results publish before a hung sibling is cancelled, next check recovers',async()=>{
 const controller=new AbortController(),received=[]
 const read=readLegacyUnreadCounts(
   ()=>awaitCommunitySignal(new Promise(()=>{}),controller.signal),
   ()=>Promise.resolve(8),
   value=>received.push(value),
 )
 await new Promise(r=>setImmediate(r))
 assert.deepEqual(received,[{notice:8}])
 controller.abort()
 await read
 await readLegacyUnreadCounts(()=>Promise.resolve(4),()=>Promise.resolve(9),value=>received.push(value))
 assert.deepEqual(received,[{notice:8},{dm:4},{notice:9}])
})
test('60s read status reconciliation stays active even with Realtime',()=>{
 const fs=require('node:fs'),path=require('node:path')
 assert.equal(INBOX_RECONCILIATION_INTERVAL_MS,60000)
 for(const file of ['src/lib/unread-store.ts','src/components/filepad/DmFilePad.tsx']){
  const source=fs.readFileSync(path.join(__dirname,'..',file),'utf8')
  assert.match(source,/INBOX_RECONCILIATION_INTERVAL_MS/)
  assert.doesNotMatch(source,/inboxRealtimeReady/)
  assert.match(source,/document.hidden/)
 }
})
