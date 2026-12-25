const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file)
const {IntentQueue,voteCounts}=require('../src/lib/intent-queue.ts')
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return {promise,resolve,reject}}
const flush=()=>new Promise(r=>setImmediate(r))

test('同一目标的连续操作立即更新，串行写入并合并过时意图',async()=>{
 const q=new IntentQueue(), calls=[], views=[]
 let state=null
 const first=deferred()
 const opts={commit:async(_,target)=>{calls.push(target);if(calls.length===1)await first.promise;state=target;return state},read:async()=>state,publish:(...v)=>views.push(v),onError:()=>assert.fail('unexpected error')}
 const click=type=>q.change('post',null,current=>current===type?null:type,opts)
 click('up');click('down');click('up');click('up')
 assert.deepEqual(calls,['up'])
 assert.equal(views.at(-1)[0],null)
 first.resolve();await flush()
 assert.deepEqual(calls,['up',null]);assert.deepEqual(views.at(-1),[null,null,false]);assert.equal(q.pending('post'),false)
})
test('失败立即回滚且保留错误反馈，其他目标独立执行',async()=>{
 const q=new IntentQueue(),gate=deferred(),views=[],errors=[]
 q.change('a','up',()=> 'down',{commit:()=>gate.promise,read:async()=> 'up',publish:(...v)=>views.push(v),onError:e=>errors.push(e.message)})
 q.change('b',false,()=>true,{commit:async()=>true,publish:()=>{},onError:()=>assert.fail()})
 await flush();assert.equal(q.pending('b'),false);assert.equal(q.pending('a'),true)
 gate.reject(new Error('失败'));await flush()
 assert.deepEqual(views.at(-1),['up','up',false]);assert.deepEqual(errors,['失败'])
 assert.deepEqual(voteCounts({up:8,down:3},'up','down'),{up:7,down:4})
 assert.deepEqual(voteCounts({up:8,down:3},'up','up'),{up:8,down:3})
})
test('旧请求失败后不覆盖新意图；账号切换后不继续写入',async()=>{
 const q=new IntentQueue(),gate=deferred(),calls=[],views=[]
 let actual='none',allowed=true
 const opts={commit:async(_,target)=>{calls.push(target);if(calls.length===1)await gate.promise;actual=target;return actual},read:async()=>actual,publish:(...v)=>views.push(v),onError:()=>{},canContinue:()=>allowed}
 q.change('a','none',()=> 'all',opts);q.change('a','none',()=> 'important',opts)
 gate.reject(new Error('network'));await flush()
 assert.deepEqual(calls,['all','important']);assert.deepEqual(views.at(-1),['important','important',false])
 const second=deferred()
 q.change('b',false,()=>true,{commit:()=>second.promise, publish:()=>{},onError:()=>{},canContinue:()=>allowed})
 q.change('b',false,()=>false,{commit:()=>assert.fail(),publish:()=>{},onError:()=>{}})
 allowed=false;second.resolve(true);await flush();assert.equal(q.pending('b'),false)
})

test('跨页面组件共享账号及资源队列，较早请求不能覆盖较新意图',async()=>{
 const {sharedIntentQueue}=require('../src/lib/intent-queue.ts')
 const first=sharedIntentQueue('wiki-watch','audit-owner'),second=sharedIntentQueue('wiki-watch','audit-owner')
 assert.equal(first,second)
 assert.notEqual(first,sharedIntentQueue('wiki-watch','other-owner'))
 assert.notEqual(first,sharedIntentQueue('follow','audit-owner'))
 let state='none';const gate=deferred(),calls=[],views=[]
 const opts={commit:async(_,target)=>{calls.push(target);if(target==='all')await gate.promise;state=target;return state},read:async()=>state,publish:()=>{},onError:()=>assert.fail()}
 first.change('slug',state,()=> 'all',opts)
 const stop=second.observe('slug',(...v)=>views.push(v))
 assert.deepEqual(views.at(-1),['all','none',true])
 second.change('slug','none',()=> 'important',opts)
 assert.deepEqual(calls,['all'])
 gate.resolve();await flush()
 assert.deepEqual(calls,['all','important'])
 assert.equal(state,'important')
 assert.deepEqual(views.at(-1),['important','important',false])
 stop()
})

test('同一账号重新登录独立于旧会话操作，例行校验不改变队列',async()=>{
 const {sharedIntentQueue}=require('../src/lib/intent-queue.ts')
 const first=sharedIntentQueue('forum-vote','owner','old-session')
 const next=sharedIntentQueue('forum-vote','owner','new-session')
 assert.notEqual(first,next)
 assert.equal(next,sharedIntentQueue('forum-vote','owner','new-session'))
 let session='old-session',actual=null,writes=0
 const old=deferred()
 first.change('post',null,v=>v==='up'?null:'up',{commit:()=>old.promise,publish:()=>{},onError:()=>{},canContinue:()=>session==='old-session'})
 session='new-session'
 next.change('post',null,v=>v==='up'?null:'up',{commit:async(_,v)=>{writes++;actual=v;return v},publish:()=>{},onError:()=>{},canContinue:()=>session==='new-session'})
 old.reject(new Error('revoked'));await flush()
 assert.equal(actual,'up');assert.equal(writes,1)
})

test('过期的独立读取不会覆盖期间已确认的新操作',async()=>{
 const q=new IntentQueue(),gate=deferred()
 let actual='none',reads=0
 const read=q.readConsistent('target',async()=>{reads++;const v=actual;if(reads===1)await gate.promise;return v})
 q.change('target','none',()=> 'all',{commit:async(_,v)=>{actual=v;return v},publish:()=>{},onError:()=>{}})
 await flush();gate.resolve()
 assert.equal(await read,'all');assert.equal(reads,2)
})
