const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createConditionalReads}=require('../src/lib/conditional-read-cache.ts')
const h=n=>String(n).repeat(64)
const ok=data=>({data,error:null})
const legacy=()=>Promise.resolve(ok(['old']))
test('unchanged data needs server approval; article metadata stays live and revocation never serves a hit',async()=>{
 let identity='A',p=0
 const seen=[]
 const payload=[{v:h(1),d:'first',m:{count:1}},{v:h(1),m:{count:2}},{v:h(2),d:'edit',m:{count:3}}]
 const cache=createConditionalReads(async(_kind,_arg,tag)=>{
   seen.push(tag)
   if(p>=payload.length)return {data:null,error:{code:'42501',message:'revoked'}}
   return ok(payload[p++])
 },()=>identity,()=>true)
 assert.deepEqual((await cache.read('article','a',legacy)).data,[{count:1,content:'first'}])
 assert.deepEqual((await cache.read('article','a',legacy)).data,[{count:2,content:'first'}])
 assert.deepEqual((await cache.read('article','a',legacy)).data,[{count:3,content:'edit'}])
 assert.equal((await cache.read('article','a',legacy)).error.code,'42501')
 identity='B'
 assert.equal((await cache.read('article','a',legacy)).data,null)
 assert.deepEqual(seen,[null,h(1),h(1),h(2),null])
})
test('same-session requests coalesce, payloads are isolated and a login switch clears pending hits',async()=>{
 let who='A', resolve, calls=0
 const cache=createConditionalReads(()=>{calls++;return new Promise(r=>{resolve=r})},()=>who,()=>true)
 const a=cache.read('forum_cards',null,legacy),b=cache.read('forum_cards',null,legacy)
 assert.equal(calls,1)
 resolve(ok({v:h(1),d:[{id:'x'}]}))
 const [aa,bb]=await Promise.all([a,b])
 aa.data[0].id='changed'
 assert.equal(bb.data[0].id,'x')
 const pending=cache.read('forum_cards',null,legacy)
 who='B'
 resolve(ok(true))
 assert.match((await pending).error.message,/登录状态/)
 const next=cache.read('forum_cards',null,legacy)
 resolve(ok(true))
 assert.match((await next).error.message,/格式/)
})
test('legacy fallback is restricted to missing RPC or offline mode',async()=>{
 let offline=false, network=0
 const cache=createConditionalReads(async()=>{
   network++;return {data:null,error:{code:'PGRST202',message:'missing'}}
 },()=> 'A',()=>!offline)
 assert.deepEqual((await cache.read('wiki_assets','x',legacy)).data,['old'])
 offline=true
 assert.deepEqual((await cache.read('wiki_assets','x',legacy)).data,['old'])
 assert.equal(network,1)
})
test('inbox root-only checks, then authorized ordered patch/insert/deletion',async()=>{
 const a={id:'a',content:'private',deleted:false}, b={id:'b',parent_id:'a'}, c={id:'c',parent_id:'a'}
 let who='A',i=0
 const replies=[{v:h(1),p:[[h(2),a],[h(3),b]]},true,{v:h(4),need_rows:true},
   {v:h(5),p:[[h(5),{...a,content:'',deleted:true}],[h(6),c]],o:['c','a']},
   {v:h(7),need_rows:true},{v:h(8),p:[],o:['c','unknown']}]
 const cache=createConditionalReads(async(_kind,_arg,tag,_signal,rows)=>{
   if([0,1,2,4].includes(i))assert.equal(rows,undefined)
   if(i===1||i===2||i===3)assert.equal(tag,h(1))
   if(i===3)assert.equal(rows.a,h(2))
   if(i===5){assert.equal(tag,h(5));assert.equal(rows.c,h(6))}
   return ok(replies[i++])
 },()=>who,()=>true)
 assert.deepEqual((await cache.read('comments','target',legacy)).data,[a,b])
 assert.deepEqual((await cache.read('comments','target',legacy)).data,[a,b])
 assert.deepEqual((await cache.read('comments','target',legacy)).data,[c,{...a,content:'',deleted:true}])
 assert.match((await cache.read('comments','target',legacy)).error.message,/格式/)
})
test('session switch during an inbox second-phase request cannot leak previous rows',async()=>{
 let who='A',i=0,resolve
 const cache=createConditionalReads(async(_kind,_arg,_tag,_signal,rows)=>{
   i++
   if(i===1)return ok({v:h(1),p:[[h(2),{conversation_id:'x'}]]})
   if(i===2){assert.equal(rows,undefined);return ok({v:h(3),need_rows:true})}
   return new Promise(r=>{resolve=r})
 },()=>who,()=>true)
 await cache.read('conversations',null,legacy)
 const pending=cache.read('conversations',null,legacy)
 await Promise.resolve()
 assert.equal(typeof resolve,'function')
 who='B'
 resolve(ok({v:h(3),p:[],o:['x']}))
 assert.match((await pending).error.message,/登录状态/)
})
test('inbox RPC compatibility fallback is independent of existing conditional reads',async()=>{
 const cache=createConditionalReads(async kind=>kind==='conversations'?{data:null,error:{code:'PGRST202',message:'missing'}}:ok({v:h(1),d:['new']}),()=> 'A',()=>true)
 assert.deepEqual((await cache.read('conversations',null,legacy)).data,['old'])
 assert.deepEqual((await cache.read('forum_cards',null,legacy)).data,['new'])
})
test('cancelled second phase cannot overwrite cache with a late result',async()=>{
 let i=0,resolve
 const cache=createConditionalReads(async(_kind,_arg,_tag,_signal,rows)=>{
   i++
   if(i===1)return ok({v:h(1),p:[[h(2),{conversation_id:'x'}]]})
   if(i===2)return ok({v:h(3),need_rows:true})
   if(i===3)return new Promise(r=>{resolve=r})
   assert.equal(rows,undefined)
   return ok(true)
 },()=> 'A',()=>true)
 await cache.read('conversations',null,legacy)
 const controller=new AbortController()
 const pending=cache.read('conversations',null,legacy,controller.signal)
 await Promise.resolve()
 controller.abort()
 resolve(ok({v:h(3),p:[[h(4),{conversation_id:'y'}]],o:['y']}))
 await assert.rejects(pending,{name:'AbortError'})
 assert.deepEqual((await cache.read('conversations',null,legacy)).data,[{conversation_id:'x'}])
})
