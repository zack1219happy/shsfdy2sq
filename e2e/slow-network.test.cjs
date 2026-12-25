const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('@playwright/test')
const {createServer,listen}=require('../electron/static-server')
const uid='00000000-0000-4000-8000-000000000001',peer='00000000-0000-4000-8000-000000000002',conv='00000000-0000-4000-8000-000000000003'
const now=new Date().toISOString(), oldLogin='2026-12-10T00:00:00Z'
const me={id:uid,username:'mine',name:'我',student_id:'mock',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:now}
const token=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url'),'fixture'].join('.')
const wait={timeout:80000}, delay=()=>new Promise(r=>setTimeout(r,15000))
const key='sb-iiiyoafpzfqxpaqheojg-auth-token'
const post={id:conv,title:'慢网络测试帖子',content:'慢网络正文',author_id:uid,author_username:'mine',created_at:now,upvotes:0,downvotes:0,comment_count:0,excluded_visibility:[],agent_visible:true}
const snapshot={version:1,syncedAt:now,...Object.fromEntries(['users','profiles','posts','articles','wiki','wishes','comments','categories','tags','benben','agreements','emojiLibraries','wikiAssets','collections','wikiVersions'].map(x=>[x,[]]))}

test('15 秒响应延迟：会话、离线探测、搜索、发帖和私信', {timeout:115000}, async()=>{
 const server=createServer(path.resolve(__dirname,'../out')),base='http://localhost:'+await listen(server,19558)
 let browser
 try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
  async function fixture(kind){
   const ctx=await browser.newContext({viewport:{width:1280,height:900}})
   ctx.setDefaultTimeout(80000)
   await ctx.addInitScript(({me,token,key,oldLogin,kind,snapshot})=>{
    if(kind!=='login'&&!localStorage.getItem('slow-seeded')){
     localStorage.setItem('slow-seeded','1')
     localStorage.setItem('wiki_session',JSON.stringify({userId:me.id,username:me.username,studentId:'mock',name:me.name,role:me.role,loginTime:oldLogin,sessionEpoch:'slow-fixture'}))
     localStorage.setItem(key,JSON.stringify({access_token:token,refresh_token:'fixture',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:me}))
    }
    if(kind==='desktop')window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})}
   },{me,token,key,oldLogin,kind,snapshot})
   const calls={},sent=[]
   let dmJoins=0
   // No external network or production writes. Emulate a slow successful service.
   await ctx.routeWebSocket('**/realtime/v1/websocket**',ws=>{
    ws.onMessage(async message=>{
     if(typeof message!=='string')return
     const packet=JSON.parse(message)
     if(!Array.isArray(packet))return
     const [joinRef,ref,topic,event,payload]=packet
     if(event==='phx_join'||event==='heartbeat'||event==='phx_leave'){
      const dmJoin=event==='phx_join'&&topic==='realtime:dm-'+conv
      if(dmJoin){dmJoins++;await delay()}
      const changes=payload?.config?.postgres_changes
      try{ws.send(JSON.stringify([joinRef,ref,topic,'phx_reply',{status:'ok',response:changes?{postgres_changes:changes.map((c,i)=>({...c,id:i+1}))}:{}}]))}catch{}
     }
    })
   })
   await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url())
    if(u.origin===base)return r.continue()
    const headers={'access-control-allow-origin':base,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'}
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
    const n=u.pathname.split('/').at(-1)
    calls[n]=(calls[n]||0)+1
    let data=[]
    if(u.hostname==='api.ipify.org')data={ip:'203.0.113.1'}
    else if(n==='login_v2'){await delay();data=[{...me,login_status:'success',has_password:true}]}
    else if(u.pathname==='/auth/v1/token'){await delay();data={access_token:token,refresh_token:'fixture',token_type:'bearer',expires_in:3600,user:me}}
    else if(u.pathname==='/auth/v1/user'){if(kind==='auth'||kind==='revoked')await delay();data=me}
    else if(u.pathname==='/auth/v1/health'){await delay();data={status:'ok'}}
    else if(n==='get_current_session_state_v2'){if(kind==='auth'||kind==='revoked')await delay();data=kind==='revoked'?[]:[me]}
    else if(n==='get_all_users')data=[me,{id:peer,username:'friend',name:'朋友'}]
    else if(n==='get_forum_posts'||n==='get_forum_post')data=[post]
    else if(n==='get_user_forum_vote'){return r.fulfill({status:200,headers,body:'null'})}
    else if(n==='create_forum_post'){await delay();data=conv}
    else if(n==='wiki-discovery'){
     const body=r.request().postDataJSON()
     if(body.value)await delay()
     data={version:1,pageCount:1,results:body.value?[{slug:'slow-wiki',title:'延迟搜索结果',snippet:'找到正文',score:10}]:[]}
    }
    else if(n==='get_conversations')data=[{conversation_id:conv,other_user_id:peer,other_username:'friend',other_name:'朋友',unread_count:0}]
    else if(n==='get_messages_page_v2')data=[{id:'received',sender_id:peer,sender_username:'friend',content:'初始消息',created_at:now,recalled_at:null,is_mine:false},...sent]
    else if(n==='send_message_v2'){
     const p=r.request().postDataJSON();await delay()
     data={id:'slow-confirmed',sender_id:uid,sender_username:'mine',content:p.p_content,created_at:new Date().toISOString(),recalled_at:null,is_mine:true,client_request_id:p.p_request_id}
     sent.push(data)
    }else if(u.pathname==='/auth/v1/logout')return r.fulfill({status:204,headers})
    try{return await r.fulfill({status:200,headers,json:data})}catch{ /* Navigation may cancel an obsolete request. */ }
   })
   return {ctx,page:await ctx.newPage(),calls,sent,dmJoins:()=>dmJoins}
  }
  await Promise.all([
   (async()=>{const {ctx,page,calls}=await fixture('login');try{
    await page.goto(base+'/forum/')
    await page.locator('#auth-name').fill('mine')
    await page.locator('input[type=password]').fill('fixture-password')
    await page.locator('button[type=submit]').click()
    await page.getByText('慢网络测试帖子',{exact:true}).waitFor(wait)
    assert.equal(calls.login_v2,1)
    assert.equal(calls.token,1)
   }finally{await ctx.close()}})(),
   (async()=>{const {ctx,page,calls}=await fixture('auth');try{
    await page.goto(base+'/forum/')
    await page.getByText('慢网络测试帖子',{exact:true}).waitFor(wait)
    assert.ok(calls.get_current_session_state_v2>=1)
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('wiki_session')).sessionEpoch),'slow-fixture')
    assert.notEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('wiki_session')).loginTime),oldLogin)
   }finally{await ctx.close()}})(),
   (async()=>{const {ctx,page}=await fixture('revoked');try{
    await page.goto(base+'/forum/')
    await page.locator('#auth-name').waitFor(wait)
    assert.equal(await page.evaluate(()=>localStorage.getItem('wiki_session')),null)
   }finally{await ctx.close()}})(),
   (async()=>{const {ctx,page,calls}=await fixture('desktop');try{
    await page.goto(base+'/forum/')
    await page.getByText('慢网络测试帖子',{exact:true}).waitFor(wait)
    assert.ok(calls.health>=1)
    assert.equal(await page.getByText('离线展示 · 仅查看已同步内容，无需登录',{exact:true}).count(),0)
   }finally{await ctx.close()}})(),
   (async()=>{const {ctx,page,calls}=await fixture('search');try{
    await page.goto(base+'/wiki/search/')
    await page.getByRole('searchbox').fill('延迟')
    await page.getByRole('link',{name:/延迟搜索结果/}).waitFor(wait)
    assert.ok(calls['wiki-discovery']>=1)
    assert.equal(await page.getByText('没有找到相关页面',{exact:false}).count(),0)
   }finally{await ctx.close()}})(),
   (async()=>{const {ctx,page,calls}=await fixture('post');try{
    await page.goto(base+'/forum/new/')
    await page.getByPlaceholder('帖子标题').fill(post.title)
    await page.locator('.cm-content').first().fill(post.content)
    await page.getByRole('button',{name:'发布帖子',exact:true}).click()
    await page.waitForURL(/forum\/post/,wait)
    assert.equal(calls.create_forum_post,1)
   }finally{await ctx.close()}})(),
   (async()=>{const {ctx,page,calls,sent,dmJoins}=await fixture('dm');try{
    const states=[];page.on('console',msg=>{if(msg.text().includes('[DM] sub:'))states.push(msg.text())})
    await page.goto(base+'/dm/?conv='+conv)
    await page.getByText('初始消息',{exact:true}).waitFor(wait)
    const editor=page.locator('.cm-content').first()
    await editor.fill('延迟私信')
    await editor.press('Control+Enter')
    await page.locator('[data-message-id="slow-confirmed"]').waitFor(wait)
    assert.equal(sent.length,1)
    assert.equal(calls.send_message_v2,1)
    assert.equal(await page.getByText('延迟私信',{exact:true}).count(),1)
    assert.equal(await page.getByRole('button',{name:'重试',exact:true}).count(),0)
    for(let i=0;i<150&&!states.some(s=>s.includes('SUBSCRIBED'));i++)await page.waitForTimeout(100)
    assert.ok(states.some(s=>s.includes('SUBSCRIBED')),JSON.stringify(states))
    assert.equal(dmJoins(),1)
    assert.ok(!states.some(s=>s.includes('TIMED_OUT')),JSON.stringify(states))
   }finally{await ctx.close()}})(),
  ])
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
})
