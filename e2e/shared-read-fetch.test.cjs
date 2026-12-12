const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createSharedReadFetch}=require('../src/lib/shared-read-fetch.ts')
const base='https://fixture.invalid/rest/v1/rpc/'
const options=(token='a',body='{}')=>({method:'POST',headers:{authorization:'Bearer '+token},body})
test('only reviewed reads are merged; response bodies independent and token-scoped',async()=>{
 let calls=0
 const c=createSharedReadFetch(async()=>{calls++;return new Response(JSON.stringify({calls}))})
 const [a,b]=await Promise.all([c.fetch(base+'get_all_users',options()),c.fetch(base+'get_all_users',options())])
 assert.deepEqual(await a.json(),await b.json());assert.equal(calls,1)
 assert.equal((await (await c.fetch(base+'get_all_users',options('b'))).json()).calls,2)
 assert.equal((await (await c.fetch(base+'get_all_users',options('a','{"p":1}'))).json()).calls,3)
 c.invalidate();await c.fetch(base+'get_all_users',options());assert.equal(calls,4)
 await Promise.all([c.fetch(base+'get_current_session_state_v2',options()),c.fetch(base+'get_current_session_state_v2',options())]);assert.equal(calls,6)
 await Promise.all([c.fetch(base+'submit_wiki_revision',options()),c.fetch(base+'submit_wiki_revision',options())]);assert.equal(calls,8)
})
test('errors not retained, unread results only in-flight, abort/offline bypass',async()=>{
 let calls=0,enabled=true
 const c=createSharedReadFetch(async()=>{calls++;return new Response('{}',{status:calls===1?503:200})},()=>enabled)
 assert.equal((await c.fetch(base+'get_person_registry',options())).status,503)
 assert.equal((await c.fetch(base+'get_person_registry',options())).status,200)
 await c.fetch(base+'get_unread_count',options());await c.fetch(base+'get_unread_count',options());assert.equal(calls,4)
 const signal=new AbortController().signal
 await c.fetch(base+'get_person_registry',{...options(),signal});assert.equal(calls,5)
 enabled=false;await c.fetch(base+'get_person_registry',options());assert.equal(calls,6)
})
test('clearing an in-flight request never restores the old cache generation',async()=>{
 let release;let calls=0
 const c=createSharedReadFetch(async()=>{const n=++calls;if(n===1)await new Promise(r=>release=r);return new Response(String(n))})
 const old=c.fetch(base+'get_all_users',options())
 await Promise.resolve();c.invalidate()
 const fresh=await c.fetch(base+'get_all_users',options());assert.equal(await fresh.text(),'2')
 release();assert.equal(await (await old).text(),'1')
 assert.equal(await (await c.fetch(base+'get_all_users',options())).text(),'2')
})
