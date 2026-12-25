const {test}=require('node:test')
const assert=require('node:assert/strict')
const {chromium}=require('@playwright/test')
const {createHash}=require('node:crypto')
const path=require('node:path')
const {createServer,listen}=require('../electron/static-server')
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const uid=uuid(1),now=new Date().toISOString()
const user={id:uid,username:'同步测试用户',name:'测试',student_id:'mock',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:now}
const sections=Object.fromEntries(['users','profiles','posts','articles','wiki','wishes','comments','categories','tags','benben','agreements','emojiLibraries','wikiAssets','collections','wikiVersions'].map(k=>[k,[]]))
const other=uuid(2)
const profile={id:uid,username:user.username,name:user.name,role:'user',motto:'离线座右铭测试',bio:'**离线个人介绍测试**',color:null,equipped_tags:[],privacy_heatmap:'public',privacy_stats:'public',privacy_posts:'public',privacy_articles:'public',privacy_follows:'public'}
sections.users=[{id:uid,username:user.username,name:user.name},{id:other,username:'隐私测试用户',name:'另一位用户'}]
sections.profiles=[profile,{...profile,id:other,username:'隐私测试用户',name:'另一位用户',motto:'另一位用户座右铭',bio:'另一位用户介绍',privacy_posts:'private',privacy_articles:'friends'}]
sections.posts=Array.from({length:51},(_,i)=>({id:uuid(300+i),author_id:uid,author_username:user.username,title:'离线帖子 '+i,content:'离线帖子正文 '+i,created_at:now,updated_at:now,upvotes:2,downvotes:0,comment_count:0,is_pinned:false}))
sections.posts.push({...sections.posts[0],id:uuid(399),author_id:other,author_username:'隐私测试用户',title:'不在主页公开展示的帖子'})
sections.articles=Array.from({length:51},(_,i)=>({id:uuid(400+i),slug:'offline-article-'+i,author_id:uid,author_username:user.username,title:'离线文章 '+i,content:'离线文章正文 '+i,created_at:now,updated_at:now,is_public:true,has_js:false,upvote_count:2,downvote_count:0,comment_count:0,category_id:uuid(3)}))
sections.articles.push({...sections.articles[0],id:uuid(499),slug:'privacy-article',author_id:other,author_username:'隐私测试用户',title:'不在主页公开展示的文章'})
sections.comments=[{source:'user_page',target:uid,id:uuid(500),author_id:other,author_username:'隐私测试用户',parent_id:null,content:'离线留言板评论',created_at:now,deleted:false}]
sections.benben=Array.from({length:43},(_,i)=>({id:uuid(100+i),author_id:uid,author_username:user.username,created_at:now,content:'离线犇犇 '+i,like_count:2,liked_by_me:false,is_mine:false,can_delete:false}))
sections.agreements=[{slug:'notice',title:'测试公告',content:'**离线公告正文**',updated_at:now}]
const hashes=Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,createHash('sha256').update(JSON.stringify(v)).digest('hex')]))
const old={version:1,syncedAt:now,...sections,syncHashes:hashes}
delete old.benben;delete old.agreements

for (const protocol of ['row','legacy']) test(`Old desktop snapshot upgrades via ${protocol}; public content works without a session or network`,async()=>{
 const server=process.env.COMMUNITY_TEST_BASE_URL?null:createServer(path.resolve(__dirname,'../out'))
 const base=process.env.COMMUNITY_TEST_BASE_URL||'http://localhost:'+await listen(server,19549)
 let browser
 try{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
 const ctx=await browser.newContext({viewport:{width:1280,height:900}})
 const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url'),'fixture'].join('.')
 await ctx.addInitScript(({old,user,jwt})=>{
  if(window!==window.top)return
  const offline=localStorage.getItem('test-disconnected')==='1'
  Object.defineProperty(navigator,'onLine',{get:()=>!offline,configurable:true})
  if(!offline){
   localStorage.setItem('wiki_session',JSON.stringify({userId:user.id,username:user.username,studentId:'mock',name:user.name,role:user.role,loginTime:new Date().toISOString()}))
   localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user}))
  }
  const read=()=>({enabled:true,snapshot:JSON.parse(localStorage.getItem('test-snapshot')||JSON.stringify(old))})
  const resources={entries:[],total:0,skipped:0}
  window.electronAPI={isElectron:true,offlineRead:async()=>read(),offlineSave:async snapshot=>{localStorage.setItem('test-snapshot',JSON.stringify(snapshot));return read()},offlineAssetsRead:async()=>resources,offlineAssetsPlan:async()=>resources}
 },{old,user,jwt})
 let disconnected=false,manifest,editFeed=false,roots=0,probes=0,deltaRequests=0
 let outbound=0
 const forumKinds=[]
 const searchQueries=[]
 await ctx.route('**/*',async r=>{
  if(new URL(r.request().url()).origin===base)return r.continue()
  if(disconnected){outbound++;return r.abort()}
  const headers={'access-control-allow-origin':base,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'}
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
  const url=new URL(r.request().url())
  let data=[]
  if(url.pathname==='/auth/v1/user')data=user
  if(url.pathname==='/auth/v1/health')data={status:'ok'}
  switch(url.pathname.split('/').at(-1)){
   case 'get_current_session_state_v2':case 'get_current_session_state':data=[user];break
   case 'get_offline_public_snapshot_row_delta':{
    if(protocol==='legacy')return r.fulfill({status:404,headers,json:{code:'PGRST202',message:'Missing RPC in legacy deployment'}})
    const {p_hashes,p_rows,p_root}=r.request().postDataJSON()
    if(p_root){
     roots++
     assert.match(p_root,/^[A-Za-z0-9+/]{43}$/)
     assert.equal(Buffer.byteLength(r.request().postData()),56)
     data=!editFeed
     break
    }
    const t=Math.floor(Date.parse(now)/1000)
    if(editFeed){
     const updated={...sections.benben[20],content:'断网前增量同步的新内容'}
     const changedHash=createHash('sha256').update(JSON.stringify(updated)).digest('hex')
     if(p_rows===null){probes++;data={t,c:['benben']}}
     else{
      deltaRequests++
      assert.deepEqual(Object.keys(p_rows),['benben'])
      assert.equal(p_rows.benben.length,43)
      data={t,h:{benben:changedHash},s:{},p:{benben:[43,[0,20],JSON.stringify(updated),[21,22]]}}
     }
    }else{
     manifest=p_hashes
     const changed=Object.fromEntries(Object.entries(sections).filter(([k])=>manifest[k]!==hashes[k]))
     const patches=changed.benben?{benben:[changed.benben.length,...changed.benben.map(row=>JSON.stringify(row))]}:{}
     delete changed.benben
     data={t,h:hashes,s:changed,p:patches}
    }
    break
   }
   case 'get_offline_public_snapshot_delta':{
    manifest=r.request().postDataJSON().p_hashes
    data={version:1,syncedAt:now,hashes,sections:Object.fromEntries(Object.entries(sections).filter(([k])=>manifest[k]!==hashes[k]))}
    break
   }
   case 'get_community_read_if_changed':{
    if(protocol==='legacy')return r.fulfill({status:404,headers,json:{code:'PGRST202',message:'Legacy fixture'}})
    const {p_kind,p_known}=r.request().postDataJSON()
    let payload=[]
    if(p_kind==='users')payload=sections.users
    if(p_kind==='forum_cards'||p_kind==='forum_search'){
      forumKinds.push(p_kind)
      payload=p_kind==='forum_cards'?sections.posts.map(({content,...row})=>row):sections.posts
    }
    const v=createHash('sha256').update(JSON.stringify(payload)).digest('hex')
    data=p_known===v?true:{v,d:payload}
    break
   }
   case 'search_forum_posts_v2':{
    const {p_query}=r.request().postDataJSON()
    searchQueries.push(p_query)
    data=sections.posts.filter(post=>post.content.toLowerCase().includes(p_query)).map(({content,...post})=>post)
    break
   }
   case 'get_forum_posts':data=sections.posts;break
   case 'get_all_users':data=sections.users;break
  }
  return r.fulfill({status:200,headers,json:data})
 })
 const page=await ctx.newPage(),wait={timeout:20000}
 await page.goto(base+'/user/offline/')
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('test-snapshot')||'null')?.benben?.length===43,null,wait)
 await page.getByRole('heading',{name:'离线内容已就绪'}).waitFor(wait)
 assert.ok(manifest&&!Object.hasOwn(manifest,'benben')&&!Object.hasOwn(manifest,'agreements'))
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('test-snapshot')).agreements[0].slug),'notice')
 if(protocol==='row'){
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('test-snapshot')).syncRows.benben.length),43)
  const unchanged=page.waitForResponse(r=>r.url().endsWith('/get_offline_public_snapshot_row_delta') && !!r.request().postDataJSON().p_root)
  await page.getByRole('button',{name:'立即同步'}).click()
  assert.equal(await (await unchanged).json(),true)
  await page.getByRole('heading',{name:'离线内容已就绪'}).waitFor(wait)
  assert.equal(roots,1)
  assert.equal(probes,0)
  editFeed=true
  await page.getByRole('button',{name:'立即同步'}).click()
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('test-snapshot')).benben[20].content==='断网前增量同步的新内容',null,wait)
  await page.getByRole('heading',{name:'离线内容已就绪'}).waitFor(wait)
  assert.equal(roots,2)
  assert.equal(probes,1)
  assert.equal(deltaRequests,1)
 }
 await page.goto(base+'/forum/')
 await page.getByRole('link',{name:'离线帖子 0',exact:true}).waitFor(wait)
 await page.goto(base+'/forum/?q='+encodeURIComponent('离线帖子正文 50'))
 await page.getByRole('link',{name:'离线帖子 50',exact:true}).waitFor(wait)
 assert.equal(await page.getByRole('link',{name:'离线帖子 0',exact:true}).count(),0)
 if(protocol==='row')assert.deepEqual(forumKinds,['forum_cards'])
 assert.deepEqual(searchQueries,['离线帖子正文 50'])
 await page.evaluate(()=>{localStorage.setItem('test-disconnected','1');localStorage.removeItem('wiki_session');localStorage.removeItem('sb-iiiyoafpzfqxpaqheojg-auth-token')})
 disconnected=true
 await page.goto(base+'/forum/?q='+encodeURIComponent('离线帖子正文 50'))
 await page.getByRole('link',{name:'离线帖子 50',exact:true}).waitFor(wait)
 assert.equal(await page.getByRole('link',{name:'离线帖子 0',exact:true}).count(),0)
 assert.deepEqual(searchQueries,['离线帖子正文 50'])
 await page.goto(base+'/')
 await page.getByText('离线展示 · 仅查看已同步内容，无需登录',{exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'犇犇',exact:true}).click(wait)
 await page.locator('#benben-'+uuid(142)).waitFor(wait)
 assert.equal(await page.locator('article[id^="benben-"]').count(),20)
 for(let i=0;i<2;i++)await page.getByRole('button',{name:'加载更多犇犇',exact:true}).click(wait)
 await page.locator('#benben-'+uuid(100)).waitFor(wait)
 assert.equal(await page.locator('article[id^="benben-"]').count(),43)
 assert.equal(await page.getByRole('button',{name:'发射犇犇'}).count(),0)
 assert.equal(await page.locator('#benben-'+uuid(142)).getByTitle('赞',{exact:true}).isEnabled(),false)
 await page.locator('#home-announcement').getByText('离线公告正文',{exact:true}).waitFor(wait)
 await page.goto(base+'/?benben='+uuid(100))
 await page.locator('#benben-'+uuid(100)).getByText('离线犇犇 0',{exact:true}).waitFor(wait)
 await page.goto(base+'/agreement/notice/')
 await page.getByText('离线公告正文',{exact:true}).waitFor(wait)
 await page.goto(base+'/user/mypage/?user='+uid)
 await page.getByText('离线座右铭测试',{exact:true}).waitFor(wait)
 await page.getByText('离线个人介绍测试',{exact:true}).waitFor(wait)
 await page.getByText('离线留言板评论',{exact:true}).waitFor(wait)
 assert.equal(await page.getByRole('button',{name:'关注',exact:true}).count(),0)
 assert.equal(await page.getByRole('button',{name:'私信',exact:true}).count(),0)
 assert.equal(await page.getByTitle('编辑座右铭').count(),0)
 assert.equal(await page.getByText('最近两周积分',{exact:true}).count(),0)
 assert.equal(await page.getByRole('button',{name:'发表评论',exact:true}).count(),0)
 for(const [tab,prefix] of [['帖子','离线帖子 '],['文章','离线文章 ']]){
   await page.getByRole('button',{name:tab,exact:true}).click()
   await page.getByText(prefix+'0',{exact:true}).waitFor(wait)
   assert.equal(await page.getByText(prefix+'50',{exact:true}).count(),0)
   await page.getByRole('button',{name:'加载更多',exact:true}).click(wait)
   await page.getByText(prefix+'50',{exact:true}).waitFor(wait)
   assert.equal(await page.getByRole('button',{name:'加载更多',exact:true}).count(),0)
 }
 await page.getByRole('button',{name:'犇犇',exact:true}).click()
 await page.getByText('离线犇犇 0',{exact:true}).waitFor(wait)
 await page.goto(base+'/user/mypage/?user='+encodeURIComponent(user.username))
 await page.getByText('离线座右铭测试',{exact:true}).waitFor(wait)
 await page.goto(base+'/user/mypage/?user='+other)
 await page.getByText('另一位用户座右铭',{exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'帖子',exact:true}).click()
 await page.getByText('对方未公开帖子列表',{exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'文章',exact:true}).click()
 await page.getByText('对方未公开文章列表',{exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'犇犇',exact:true}).click()
 await page.getByText('对方未公开犇犇列表',{exact:true}).waitFor(wait)
 assert.equal(outbound,0,'offline profile must not request any remote service')
 console.log('Offline upgrade, 43 benben, notice, profile, public content pagination and privacy verified')
 await ctx.close()
 }finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve))}
})
