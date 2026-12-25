const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('@playwright/test')
const {createServer,listen}=require('../electron/static-server')
const uid='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002',conv='00000000-0000-4000-8000-000000000003'
const me={id:uid,username:'mine',name:'我',student_id:'mock',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-11T00:00:00Z'}
const storageKey='sb-iiiyoafpzfqxpaqheojg-auth-token'
const wait={timeout:8000}
async function run(fn){
 const server=createServer(path.resolve(__dirname,'../out'))
 const base='http://localhost:'+await listen(server,19546)
 let browser
 try{browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});await fn(browser,base)}
 finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
}
async function client(browser,base,handler,token='fixture',account=me){
 const context=await browser.newContext({viewport:{width:1200,height:900}})
 context.setDefaultTimeout(8000)
 await context.addInitScript(({me,token,storageKey})=>{
  if(localStorage.getItem('test-seeded'))return
  localStorage.setItem('test-seeded','yes')
  localStorage.setItem('wiki_session',JSON.stringify({userId:me.id,username:me.username,studentId:'mock',name:me.name,role:me.role,loginTime:new Date().toISOString()}))
  localStorage.setItem(storageKey,JSON.stringify({access_token:token,refresh_token:token,token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:me}))
 },{me:account,token,storageKey})
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url())
  if(u.origin===base)return r.continue()
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}})
  if(u.pathname==='/auth/v1/user')return r.fulfill({json:account})
  const data=await handler(u,r)
  if(data===null)return
  if(data===undefined)return r.abort()
  return r.fulfill({json:data})
 })
 return context
}
test('全设备退登：活跃设备 1 分钟复核、恢复前台立即复核、关闭设备再打开清除凭据',async()=>run(async(browser,base)=>{
 let revoked=false,globalCalls=0,failed=true,checks=0
 const handler=async(u,r)=>{
  if(u.pathname==='/auth/v1/logout'){
   if(u.searchParams.get('scope')==='global'){
    globalCalls++
    if(failed){await r.fulfill({status:403,json:{message:'temporary network error',msg:'temporary network error',code:'validation_failed'}});return null}
    revoked=true
   }
   await r.fulfill({status:204});return null
  }
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2'){checks++;return revoked?[]:[me]}
  if(n==='get_all_users')return [me]
  return n?[]:undefined
 }
 // Separate persistent browser contexts model three independent devices.
 const a=await client(browser,base,handler,'device-a'),b=await client(browser,base,handler,'device-b'),c=await client(browser,base,handler,'device-c')
 const pa=await a.newPage(),pb=await b.newPage(),pc=await c.newPage()
 await pb.clock.install()
 for(const p of [pa,pb,pc]){await p.goto(base+'/user/');await p.getByRole('heading',{name:'账号设置'}).waitFor(wait)}
 // Inactive device retains its storage when closed.
 await pc.close()
 await pa.getByRole('button',{name:'从所有设备退出登录',exact:true}).click()
 const confirm=pa.getByRole('dialog',{name:'从所有设备退出登录？'})
 await confirm.waitFor(wait)
 await confirm.getByRole('button',{name:'取消',exact:true}).click()
 await confirm.waitFor({state:'hidden',...wait})
 assert.equal(globalCalls,0)
 await pa.getByRole('button',{name:'从所有设备退出登录',exact:true}).click()
 await pa.getByRole('dialog',{name:'从所有设备退出登录？'}).getByRole('button',{name:'退出所有设备',exact:true}).click()
 await pa.getByRole('alert').filter({hasText:'temporary network error'}).waitFor(wait)
 assert.ok(await pa.evaluate(k=>localStorage.getItem(k),storageKey))
 failed=false
 await pa.getByRole('button',{name:'从所有设备退出登录',exact:true}).click()
 await pa.getByRole('dialog',{name:'从所有设备退出登录？'}).getByRole('button',{name:'退出所有设备',exact:true}).click()
 await pa.locator('#auth-name').waitFor(wait)
 assert.equal(globalCalls,2)
 assert.equal(await pa.evaluate(k=>localStorage.getItem(k),storageKey),null)
 // Active device's timer must detect revocation within the deadline.
 await pb.clock.fastForward(61000)
 await pb.locator('#auth-name').waitFor(wait)
 assert.equal(await pb.evaluate(k=>localStorage.getItem(k),storageKey),null)
 assert.equal(await pb.evaluate(()=>localStorage.getItem('wiki_session')),null)
 const resumed=await c.newPage()
 await resumed.goto(base+'/user/')
 await resumed.locator('#auth-name').waitFor(wait)
 assert.equal(await resumed.evaluate(k=>localStorage.getItem(k),storageKey),null)
 assert.ok(checks>=5)
 await Promise.all([a.close(),b.close(),c.close()])
}))
test('私信连续 Ctrl+Enter 保持原 CodeMirror 节点及焦点，消息尾部无额外空白行',async()=>run(async(browser,base)=>{
 const sent=[];let releaseFirst,failThird=true;const firstGate=new Promise(r=>{releaseFirst=r})
 const old={id:'old',sender_id:other,sender_username:'friend',content:'**末尾测试**',created_at:new Date().toISOString(),recalled_at:null,is_mine:false}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_conversations')return [{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]
  if(n==='get_messages_page_v2')return [old,...sent]
  if(n==='send_message_v2'){
   const body=r.request().postDataJSON()
   if(body.p_content==='第一条')await firstGate
   if(body.p_content==='第三条' && failThird){failThird=false;await r.fulfill({status:400,json:{message:'模拟发送失败'}});return null}
   const id='sent-'+(sent.length+1);sent.push({id,sender_id:uid,sender_username:'mine',content:body.p_content,created_at:new Date().toISOString(),recalled_at:null,is_mine:true,client_request_id:body.p_request_id});return sent.at(-1)
  }
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/dm/?conv='+conv)
 const oldText=page.getByText('末尾测试',{exact:true})
 await oldText.waitFor(wait)
 const layout=await oldText.evaluate(el=>{const p=el.closest('p'),box=p.parentElement;return {whiteSpace:getComputedStyle(box).whiteSpace,extra:box.getBoundingClientRect().height-p.getBoundingClientRect().height,margin:getComputedStyle(p).marginBottom}})
 assert.equal(layout.whiteSpace,'normal');assert.ok(layout.extra<3,JSON.stringify(layout));assert.equal(layout.margin,'0px')
 const editor=page.locator('.cm-content').first()
 await editor.waitFor(wait);await editor.fill('第一条')
 await page.evaluate(()=>{window.__editor=document.querySelector('.cm-content')})
 await page.getByRole('button',{name:'发送',exact:true}).waitFor(wait)
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(x=>x.textContent==='发送'&&!x.disabled))
 // Assert inside the very same event dispatch, not after Playwright polls.
 const immediatelyCleared=await editor.evaluate(el=>{
   el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}))
   return el.querySelector('.cm-placeholder')!==null && document.activeElement===el
 })
 assert.equal(immediatelyCleared,true,'快捷发送必须同步清空 CodeMirror 文档')
 await page.waitForFunction(()=>window.__editor===document.querySelector('.cm-content')&&document.activeElement===window.__editor&&window.__editor.querySelector('.cm-placeholder')!==null)
 await page.getByText('第一条',{exact:true}).waitFor(wait)
 await editor.fill('第二条')
 const clickedClear=await page.getByRole('button',{name:'发送',exact:true}).evaluate(button=>{
   button.click()
   const el=document.querySelector('.cm-content')
   return el.querySelector('.cm-placeholder')!==null && document.activeElement===el
 })
 assert.equal(clickedClear,true,'鼠标发送也必须同步清空并恢复焦点')
 await page.locator('p').filter({hasText:'第二条'}).waitFor(wait)
 await page.waitForFunction(()=>document.activeElement===window.__editor&&window.__editor.querySelector('.cm-placeholder')!==null)
 assert.equal(sent.length,0,'两条消息均不等待第一条网络请求')
 releaseFirst()
 await page.getByText('发送中…',{exact:false}).first().waitFor({state:'hidden',...wait})
 assert.deepEqual(sent.map(m=>m.content),['第一条','第二条'])
 await editor.fill('第三条');await editor.press('Control+Enter')
 await page.getByRole('button',{name:'重试',exact:true}).waitFor(wait)
 assert.equal(await page.locator('[class*="messageList"] p').filter({hasText:/^第三条$/}).count(),1)
 await page.reload()
 await page.getByRole('button',{name:'重试',exact:true}).waitFor(wait)
 await page.locator('[class*="messageList"] p').filter({hasText:/^第三条$/}).waitFor(wait)
 assert.equal(await page.locator('[class*="messageList"] p').filter({hasText:/^第三条$/}).count(),1)
 await page.getByRole('button',{name:'重试',exact:true}).click()
 await page.getByRole('button',{name:'重试',exact:true}).waitFor({state:'hidden',...wait})
 await page.getByText('发送中…',{exact:false}).first().waitFor({state:'hidden',...wait})
 assert.deepEqual(sent.map(m=>m.content),['第一条','第二条','第三条'])
 assert.equal(await page.locator('[class*="messageList"] p').filter({hasText:/^第三条$/}).count(),1)
 await ctx.close()
}))
test('论坛赞踩在慢请求下立即更新，失败恢复计数，关注以服务端互关为准',async()=>run(async(browser,base)=>{
 let vote=null, follow='none', voteCalls=[], followCalls=[], releaseVote, releaseFollow, failVote=false, statsCalls=0
 const voteGate=new Promise(r=>{releaseVote=r}), followGate=new Promise(r=>{releaseFollow=r})
 const post={id:conv,title:'投票测试',content:'正文',author_id:other,author_username:'friend',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),upvotes:7,downvotes:3,comment_count:0,excluded_visibility:[],agent_visible:true}
 const profile={id:other,username:'friend',name:'朋友',role:'user',motto:'',bio:'',color:null,equipped_tags:[],privacy_heatmap:'public',privacy_stats:'friends',privacy_posts:'public',privacy_articles:'public',privacy_follows:'public'}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1], p=r.request().postDataJSON()||{}
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_forum_post')return [{...post,upvotes:7+Number(vote==='up'),downvotes:3+Number(vote==='down')}]
  if(n==='get_user_forum_vote'){if(vote===null){await r.fulfill({status:200,contentType:'application/json',body:'null'});return null}return vote}
  if(n==='vote_forum_post'||n==='remove_forum_vote'){
   const target=n==='remove_forum_vote'?null:p.p_vote_type;voteCalls.push(target)
   if(voteCalls.length===1)await voteGate
   if(failVote){failVote=false;await r.fulfill({status:400,json:{message:'模拟投票失败'}});return null}
   vote=target;return true
  }
  if(n==='get_user_profile_by_id'||n==='get_user_profile')return profile
  if(n==='get_follow_state')return {state:follow}
  if(n==='follow_user'||n==='unfollow_user'){
   followCalls.push(n)
   if(followCalls.length===1)await followGate
   follow=n==='follow_user'?'mutual':'none';return {success:true}
  }
  if(n==='get_user_stats'){statsCalls++;assert.equal(follow,'mutual');return {total_points:321}}
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/forum/post/?id='+conv)
 const up=page.getByTitle('赞',{exact:true}),down=page.getByTitle('踩',{exact:true})
 await up.waitFor(wait);await up.click();assert.equal(await up.getAttribute('aria-pressed'),'true')
 await down.click();assert.equal(await down.getAttribute('aria-pressed'),'true')
 await down.click();assert.equal(await down.getAttribute('aria-pressed'),'false')
 releaseVote()
 await page.waitForTimeout(350)
 assert.deepEqual(voteCalls,['up',null]);assert.equal(vote,null)
 failVote=true;await down.click();assert.equal(await down.getAttribute('aria-pressed'),'true')
 await page.getByRole('alert').filter({hasText:'模拟投票失败'}).waitFor(wait)
 await page.waitForFunction(()=>document.querySelector('button[title="踩"]')?.getAttribute('aria-pressed')==='false')
 assert.equal(await down.evaluate(el=>el.nextElementSibling.textContent),'3')
 await page.goto(base+'/user/mypage/?user='+other)
 await page.getByRole('button',{name:'+ 关注',exact:true}).click(wait)
 await page.getByRole('button',{name:'已关注',exact:true}).waitFor(wait)
 assert.equal(follow,'none')
 await page.getByRole('button',{name:'已关注',exact:true}).click()
 await page.getByRole('button',{name:'+ 关注',exact:true}).waitFor(wait)
 releaseFollow();await page.waitForTimeout(350)
 assert.deepEqual(followCalls,['follow_user','unfollow_user']);assert.equal(follow,'none')
 await page.getByRole('button',{name:'+ 关注',exact:true}).click()
 await page.getByRole('button',{name:'互相关注',exact:true}).waitFor(wait)
 assert.equal(follow,'mutual')
 await page.waitForFunction(()=>document.body.innerText.includes('321'))
 assert.ok(statsCalls>0)
 await ctx.close()
}))
test('新建私信立即显示气泡，收到确认后切换真实会话且不重复显示',async()=>run(async(browser,base)=>{
 let release;const gate=new Promise(r=>{release=r});const sent=[]
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_conversations')return sent.length?[{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]:[]
  if(n==='get_messages_page_v2')return sent
  if(n==='send_message_v2'){await gate;const msg={id:'first-real',sender_id:uid,sender_username:'mine',content:r.request().postDataJSON().p_content,created_at:new Date().toISOString(),recalled_at:null,is_mine:true};msg.client_request_id=r.request().postDataJSON().p_request_id;sent.push(msg);return msg}
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/dm/?user='+other)
 const editor=page.locator('.cm-content').first()
 await editor.waitFor(wait);await editor.fill('新对话消息');await editor.press('Control+Enter')
 await page.locator('[class*="messageList"] p').filter({hasText:/^新对话消息$/}).waitFor(wait)
 assert.equal(sent.length,0)
 release()
 await page.waitForURL(/conv=/,wait)
 await page.locator('[class*="messageList"] p').filter({hasText:/^新对话消息$/}).waitFor(wait)
 assert.equal(await page.locator('[class*="messageList"] p').filter({hasText:/^新对话消息$/}).count(),1)
 assert.equal(sent.length,1)
 await ctx.close()
}))
test('列表返回保留搜索、排序、展开集锦、分页及滚动位置，分页失败可重试',async()=>run(async(browser,base)=>{
 const rows=Array.from({length:115},(_,i)=>({result_type:'article',id:'article-'+i,slug:'article-'+i,title:'关键字文章 '+i,author_id:other,author_username:'friend',category_id:'c',is_public:true,created_at:new Date(Date.now()-i*60000).toISOString(),updated_at:new Date().toISOString(),upvote_count:0,downvote_count:0,comment_count:0}))
 const requests=[];let failMore=true
 const post={id:conv,title:'关键字论坛帖',content:'论坛正文',author_id:other,author_username:'friend',created_at:new Date().toISOString(),upvotes:0,downvotes:0,comment_count:0,excluded_visibility:[],agent_visible:true}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1],p=r.request().postDataJSON()||{}
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_plaza_feed_options'){
   requests.push(p)
   if(p.p_offset===50 && p.p_search==='关键字' && failMore){failMore=false;await r.fulfill({status:400,json:{message:'模拟分页失败'}});return null}
   const filtered=p.p_search?rows.filter(row=>row.title.includes(p.p_search)):rows
   return filtered.slice(p.p_offset,p.p_offset+p.p_limit)
  }
  if(n==='get_plaza_article')return [{...rows.find(row=>row.slug===p.p_slug),content:'正文',has_js:false}]
  if(n==='get_forum_posts'||n==='get_forum_post')return [post]
  if(n==='get_user_plaza_vote'||n==='get_user_forum_vote'){await r.fulfill({status:200,contentType:'application/json',body:'null'});return null}
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/plaza/')
 const cards=page.locator('[data-plaza-result-type="article"]')
 await page.waitForFunction(()=>document.querySelectorAll('[data-plaza-result-type="article"]').length===50)
 const initialHistory=await page.evaluate(()=>history.length)
 await page.getByTitle('搜索文章',{exact:true}).click()
 const search=page.getByPlaceholder('搜索标题、内容或作者…')
 await search.fill('关键字')
 await page.waitForURL(/q=/)
 await page.getByLabel('文章排序方式').selectOption('likes:desc')
 await page.getByRole('button',{name:'全部展开',exact:true}).click()
 await page.waitForFunction(()=>new URLSearchParams(location.search).get('expanded')==='1'&&document.querySelectorAll('[data-plaza-result-type="article"]').length===50)
 assert.equal(await page.evaluate(()=>history.length),initialHistory)
 await page.getByRole('button',{name:'加载更多',exact:true}).click()
 await page.getByRole('alert').filter({hasText:'模拟分页失败'}).getByRole('button',{name:'重试'}).click()
 await page.waitForFunction(()=>document.querySelectorAll('[data-plaza-result-type="article"]').length===100)
 const detail=cards.nth(70)
 await detail.scrollIntoViewIfNeeded()
 const scroll=await page.evaluate(()=>window.scrollY)
 assert.ok(scroll>1000)
 await detail.click()
 await page.waitForURL(/plaza\/post/)
 const countBeforeReturn=requests.length
 await page.getByTitle('返回',{exact:true}).click()
 await page.waitForURL(/plaza\/?\?/)
 await page.waitForFunction(()=>document.querySelectorAll('[data-plaza-result-type="article"]').length===100)
 assert.equal(await search.inputValue(),'关键字')
 assert.equal(await page.getByLabel('文章排序方式').inputValue(),'likes:desc')
 assert.equal(await page.getByRole('button',{name:'折叠成集锦'}).getAttribute('aria-pressed'),'true')
 await page.waitForFunction(y=>Math.abs(window.scrollY-y)<80,scroll)
 await page.waitForTimeout(200)
 assert.equal(requests.length,countBeforeReturn,'fresh cache avoids redundant prefix refresh')
 assert.ok(requests.some(p=>p.p_search==='关键字'&&p.p_sort_by==='likes'&&p.p_expand_collections&&p.p_offset===50))
 await page.getByRole('button',{name:'加载更多',exact:true}).click()
 await page.waitForFunction(()=>document.querySelectorAll('[data-plaza-result-type="article"]').length===115)
 assert.equal(await page.getByRole('button',{name:'加载更多',exact:true}).count(),0)
 await page.goto(base+'/forum/')
 await page.getByTitle('搜索帖子',{exact:true}).click()
 await page.getByPlaceholder('搜索标题、内容或作者…').fill('关键字')
 await page.getByText('关键字论坛帖',{exact:true}).first().click()
 await page.waitForURL(/forum\/post/)
 await page.getByTitle('返回',{exact:true}).click()
 await page.waitForURL(/forum\/?\?q=/)
 assert.equal(await page.getByPlaceholder('搜索标题、内容或作者…').inputValue(),'关键字')
 await ctx.close()
}))
test('业务弹窗统一关闭、焦点恢复及提交期间防误关',async()=>run(async(browser,base)=>{
 let release;const gate=new Promise(r=>{release=r});let submissions=0;const rows=[]
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me]
  if(n==='get_my_points')return 1000
  if(n==='get_my_tag_submissions')return rows
  if(n==='submit_tag_submission'){
   submissions++;await gate
   const p=r.request().postDataJSON()
   rows.push({id:conv,value:p.p_value,tag_color:p.p_tag_color,price:p.p_price,status:'pending',author_id:uid,created_at:new Date().toISOString()})
   return {success:true,message:'投稿成功'}
  }
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/user/shop/')
 const opener=page.getByRole('button',{name:'投稿新标签',exact:true})
 await opener.click(wait)
 const modal=page.getByRole('dialog',{name:'投稿新标签',exact:true})
 await modal.waitFor(wait)
 await page.mouse.click(4,4)
 await modal.waitFor({state:'hidden',...wait})
 assert.equal(await opener.evaluate(el=>document.activeElement===el),true)
 await opener.click()
 await modal.getByPlaceholder('例如：常年睡不醒').fill('测试标签')
 await modal.getByPlaceholder('例如：200').fill('200')
 await modal.getByRole('button',{name:'提交审核',exact:true}).click()
 await modal.getByRole('button',{name:'关闭',exact:true}).waitFor(wait)
 assert.equal(await modal.getByRole('button',{name:'关闭',exact:true}).isEnabled(),false)
 await page.keyboard.press('Escape')
 await page.mouse.click(4,4)
 assert.equal(await modal.isVisible(),true)
 assert.equal(await modal.getByRole('button',{name:'取消',exact:true}).isEnabled(),false)
 release()
 await modal.getByRole('button',{name:'完成',exact:true}).click(wait)
 await modal.waitFor({state:'hidden',...wait})
 assert.equal(submissions,1)
 assert.equal(await opener.evaluate(el=>document.activeElement===el),true)
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow),'hidden')
 await ctx.close()
}))

test('慢速发布成功只清理已提交快照，保留请求期间新增的草稿',async()=>run(async(browser,base)=>{
 let release;const gate=new Promise(r=>release=r);let payload
 const post={id:conv,title:'旧标题',content:'旧正文',author_id:uid,author_username:'mine',created_at:new Date().toISOString(),upvotes:0,downvotes:0,comment_count:0,excluded_visibility:[],agent_visible:true}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me]
  if(n==='create_forum_post'){payload=r.request().postDataJSON();await gate;return conv}
  if(n==='get_forum_post'||n==='get_forum_posts')return [post]
  if(n==='get_user_forum_vote'){await r.fulfill({status:200,contentType:'application/json',body:'null'});return null}
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/forum/new/')
 const title=page.getByPlaceholder('帖子标题')
 await title.fill('旧标题');await page.locator('.cm-content').first().fill('旧正文')
 await page.getByRole('button',{name:'发布帖子',exact:true}).click()
 for(let i=0;i<100&&!payload;i++)await page.waitForTimeout(20)
 assert.ok(payload);assert.equal(payload.p_title,'旧标题')
 await title.fill('新修改标题')
 await page.locator('.cm-content').first().fill('新修改正文')
 await page.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('community_draft_v2:')&&localStorage.getItem(k).includes('新修改正文')))
 release();await page.waitForURL(/forum\/post/)
 await page.goto(base+'/forum/new/')
 await page.waitForFunction(()=>document.querySelector('input[placeholder="帖子标题"]')?.value==='新修改标题')
 assert.equal(await page.locator('.cm-content').first().innerText(),'新修改正文')
 await ctx.close()
}))

test('私信响应丢失后复用幂等键，正式消息重新加载以服务端撤回状态为准，退出登录清除私密草稿',async()=>run(async(browser,base)=>{
 const requests=[],rows=[];let first=true
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_conversations')return [{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]
  if(n==='get_messages_page_v2')return rows
  if(n==='send_message_v2'){
   const p=r.request().postDataJSON();requests.push(p.p_request_id)
   if(first){first=false;rows.push({id:'ack-only',sender_id:uid,sender_username:'mine',content:p.p_content,created_at:new Date().toISOString(),recalled_at:null,is_mine:true,client_request_id:p.p_request_id});await r.fulfill({status:503,json:{message:'模拟响应丢失'}});return null}
   return rows[0]
  }
  if(u.pathname==='/auth/v1/logout'){await r.fulfill({status:204});return null}
  return n?[]:undefined
 })
 const page=await ctx.newPage()
 await page.goto(base+'/dm/?conv='+conv)
 const editor=page.locator('.cm-content').first()
 await editor.fill('丢失响应消息');await editor.press('Control+Enter')
 await page.getByRole('button',{name:'重试',exact:true}).waitFor(wait)
 assert.ok(requests[0])
 await page.getByRole('button',{name:'重试',exact:true}).click()
 await page.getByRole('button',{name:'重试',exact:true}).waitFor({state:'hidden',...wait})
 assert.equal(requests.length,2);assert.equal(requests[0],requests[1]);assert.equal(rows.length,1)
 assert.equal(await page.locator('[class*="messageList"] p').filter({hasText:/^丢失响应消息$/}).count(),1)
 // Reload the canonical latest page after a second device recalls the message.
 rows[0].recalled_at=new Date().toISOString();rows[0].content='【消息已撤回】'
 await page.reload()
 await page.getByText('消息已撤回',{exact:true}).waitFor(wait)
 assert.equal(await page.getByText('丢失响应消息',{exact:true}).count(),0)
 await editor.fill('私密未发送草稿')
 await page.waitForFunction(()=>Object.keys(sessionStorage).some(k=>k.startsWith('community_draft_v2:')&&sessionStorage.getItem(k).includes('私密未发送草稿')))
 await page.goto(base+'/user/')
 await page.getByRole('button',{name:'退出登录',exact:true}).click(wait)
 await page.waitForFunction(()=>!localStorage.getItem('wiki_session'))
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('community_draft_v2:')||k.startsWith('community_dm_outbox_v1:')).length),0)
 await ctx.close()
}))

test('快捷菜单右键、触屏长按、快捷按钮与复制撤回回归',async()=>run(async(browser,base)=>{
 const admin={...me,role:'super_admin'}
 let pinned=false,recalls=0,pinCalls=0
 const post={id:conv,title:'菜单测试帖子',content:'正文',author_id:uid,author_username:'mine',created_at:new Date().toISOString(),upvotes:0,downvotes:0,comment_count:0,excluded_visibility:[],agent_visible:true}
 const message={id:'own',sender_id:uid,sender_username:'mine',content:'**原文**',created_at:new Date().toISOString(),recalled_at:null,is_mine:true}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [admin]
  if(n==='get_all_users')return [admin,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_forum_posts'||n==='get_forum_post')return [{...post,is_pinned:pinned}]
  if(n==='toggle_pin_forum_post'){pinCalls++;pinned=!pinned;return pinned}
  if(n==='get_conversations')return [{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]
  if(n==='get_messages_page_v2')return [message]
  if(n==='recall_message'){recalls++;message.recalled_at=new Date().toISOString();return true}
  return n?[]:undefined
 },'fixture-admin',admin)
 await ctx.grantPermissions(['clipboard-read','clipboard-write'])
 const page=await ctx.newPage()
 await page.goto(base+'/forum/')
 const title=page.getByText('菜单测试帖子',{exact:true}).first()
 await title.waitFor(wait)
 const menu=page.getByRole('menu',{name:'快捷操作'})
 await title.click({button:'right'});await menu.waitFor(wait)
 await page.keyboard.press('Escape');await menu.waitFor({state:'hidden',...wait})
 await page.getByRole('button',{name:'帖子快捷操作',exact:true}).first().click()
 await menu.getByRole('menuitem',{name:'置顶帖子'}).click();assert.equal(pinCalls,1)
 await page.waitForFunction(()=>document.querySelectorAll('[data-menu-trigger]').length>=2)
 await page.setViewportSize({width:390,height:650})
 await title.click({button:'right'});await menu.waitFor(wait)
 const rect=await menu.boundingBox();assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=390&&rect.y+rect.height<=650)
 await page.keyboard.press('Escape')
 await menu.waitFor({state:'hidden',...wait})
 const cdp=await ctx.newCDPSession(page)
 await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
 await page.waitForTimeout(150)
 await title.scrollIntoViewIfNeeded()
 const t=await title.boundingBox()
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:t.x+t.width/2,y:t.y+t.height/2}]})
 await page.waitForTimeout(700)
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await menu.waitFor(wait)
 assert.match(page.url(),/\/forum\/?$/);assert.equal(pinCalls,1)
 await page.goto(base+'/dm/?conv='+conv)
 await page.getByText('原文',{exact:true}).click({button:'right'})
 await menu.getByRole('menuitem',{name:'复制原文'}).click()
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'**原文**')
 await page.getByText('原文',{exact:true}).click({button:'right'})
 await menu.getByRole('menuitem',{name:'撤回',exact:true}).click()
 await page.getByText('消息已撤回',{exact:true}).waitFor(wait);assert.equal(recalls,1)
 await ctx.close()
}))

test('发帖请求完成后不会抢回已经离开的页面',async()=>run(async(browser,base)=>{
 let release,payload;const gate=new Promise(r=>release=r)
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2'||n==='get_all_users')return [me]
  if(n==='create_forum_post'){payload=r.request().postDataJSON();await gate;return conv}
  return n?[]:undefined
 })
 try{
  const page=await ctx.newPage();await page.goto(base+'/forum/new/')
  await page.getByPlaceholder('帖子标题').fill('慢速发布')
  await page.locator('.cm-content').first().fill('已提交正文')
  await page.getByRole('button',{name:'发布帖子',exact:true}).click()
  for(let i=0;i<100&&!payload;i++)await page.waitForTimeout(20)
  assert.ok(payload)
  await page.locator('a[href="/plaza/"],a[href="/plaza"]').first().click()
  await page.waitForURL(/\/plaza\/?$/)
  release()
  await page.getByText('发布成功',{exact:true}).waitFor(wait)
  assert.match(page.url(),/\/plaza\/?$/)
 }finally{release();await ctx.close()}
}))

test('私信队列存储失败不清空输入，恢复后可正常发送',async()=>run(async(browser,base)=>{
 let calls=0
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2'||n==='get_all_users')return [me]
  if(n==='get_conversations')return [{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]
  if(n==='get_messages_page_v2')return []
  if(n==='send_message_v2'){calls++;const p=r.request().postDataJSON();return {id:'real-saved',sender_id:uid,sender_username:'mine',content:p.p_content,created_at:new Date().toISOString(),recalled_at:null,is_mine:true,client_request_id:p.p_request_id}}
  return n?[]:undefined
 })
 try{
  const page=await ctx.newPage();await page.goto(base+'/dm/?conv='+conv)
  await page.getByText('开始聊天吧 👋',{exact:true}).waitFor(wait)
  const editor=page.locator('.cm-content').first()
  await editor.fill('存储失败保留原文')
  const before=await editor.innerText()
  await page.evaluate(()=>{
   const original=Storage.prototype.setItem
   window.restoreStorage=()=>{Storage.prototype.setItem=original}
   Storage.prototype.setItem=function(key,value){if(this===sessionStorage&&key.startsWith('community_dm_outbox_v1:'))throw new DOMException('模拟配额不足','QuotaExceededError');return original.call(this,key,value)}
  })
  await editor.press('Control+Enter')
  await page.getByRole('alert').filter({hasText:'无法保存待发送消息'}).waitFor(wait)
  assert.equal(await editor.innerText(),before);assert.equal(calls,0)
  await page.evaluate(()=>window.restoreStorage())
  await editor.press('Control+Enter')
  await page.locator('[data-message-id="real-saved"]').waitFor(wait)
  assert.equal(calls,1)
  assert.equal(await editor.locator('.cm-line').evaluate(el=>{const copy=el.cloneNode(true);copy.querySelectorAll('.cm-placeholder').forEach(n=>n.remove());return copy.textContent}), '')
 }finally{await ctx.close()}
}))

test('真实卡片和作者链接支持新标签页，作者改名后仍按 UUID 定位',async()=>run(async(browser,base)=>{
 const post={id:conv,title:'链接测试帖子',content:'正文',author_id:other,author_username:'旧用户名',created_at:new Date().toISOString(),upvotes:0,downvotes:0,comment_count:0,excluded_visibility:[],agent_visible:true}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'新用户名',name:'朋友'}]
  if(n==='get_forum_posts'||n==='get_forum_post')return [post]
  if(n==='get_user_forum_vote'){await r.fulfill({status:200,contentType:'application/json',body:'null'});return null}
  return n?[]:undefined
 })
 try{
  const page=await ctx.newPage();await page.goto(base+'/forum/')
  const card=page.locator('[data-link-card]').filter({hasText:'链接测试帖子'}).first()
  const title=card.getByRole('link',{name:'链接测试帖子',exact:true})
  const author=card.getByRole('link',{name:'新用户名',exact:true})
  await author.waitFor(wait)
  assert.match(await author.getAttribute('href'),new RegExp('user='+other+'$'))
  assert.equal(await card.locator('a a').count(),0)
  const [postTab]=await Promise.all([ctx.waitForEvent('page'),title.click({modifiers:['Control']})])
  await postTab.waitForURL(/forum\/post.*id=/);assert.match(page.url(),/\/forum\/?$/)
  await postTab.close()
  const [authorTab]=await Promise.all([ctx.waitForEvent('page'),author.click({button:'middle'})])
  await authorTab.waitForURL(/user\/mypage.*user=/)
  assert.equal(new URL(authorTab.url()).searchParams.get('user'),other)
  assert.match(page.url(),/\/forum\/?$/)
  await authorTab.close()
  await title.click();await page.waitForURL(/forum\/post.*id=/)
 }finally{await ctx.close()}
}))

test('私信侧栏链接切换会话并保留浏览器返回历史',async()=>run(async(browser,base)=>{
 const second='00000000-0000-4000-8000-000000000004'
 const another='00000000-0000-4000-8000-000000000005'
 const peers=[{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0},{conversation_id:second,other_user_id:another,other_username:'second',other_name:'第二位',unread_count:0}]
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'},{id:another,username:'second',name:'第二位'}]
  if(n==='get_conversations')return peers
  if(n==='get_messages_page_v2'){
   const c=peers.find(p=>p.conversation_id===r.request().postDataJSON().p_conversation_id)
   return c?[{id:'message-'+c.conversation_id,sender_id:c.other_user_id,sender_username:c.other_username,content:'会话正文 '+c.other_name,created_at:new Date().toISOString(),recalled_at:null,is_mine:false}]:[]
  }
  return n?[]:undefined
 })
 try{
  const page=await ctx.newPage();await page.goto(base+'/dm/?conv='+conv)
  await page.getByText('会话正文 朋友',{exact:true}).waitFor(wait)
  const link=page.locator('a[href*="conv='+second+'"]').first()
  await link.click()
  await page.waitForURL(/conv=00000000-0000-4000-8000-000000000004/)
  await page.getByText('会话正文 第二位',{exact:true}).waitFor(wait)
  assert.equal(await link.getAttribute('aria-current'),'page')
  await page.goBack()
  await page.waitForURL(/conv=00000000-0000-4000-8000-000000000003/)
  await page.getByText('会话正文 朋友',{exact:true}).waitFor(wait)
 }finally{await ctx.close()}
}))

test('JS 安全模式选择不会被文章投票更新重置',async()=>run(async(browser,base)=>{
 let vote=null,writes=0,reads=0
 const article={id:conv,slug:'js-choice-test',title:'安全模式测试文章',content:'测试正文',has_js:true,is_public:true,author_id:other,author_username:'friend',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),category_id:null,comment_count:0}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_plaza_article'){reads++;return [{...article,like_count:vote==='up'?1:0,downvote_count:0}]}
  if(n==='get_user_plaza_vote'){await r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(vote)});return null}
  if(n==='vote_plaza_article'){writes++;vote=r.request().postDataJSON().p_vote_type;await r.fulfill({status:204});return null}
  return n?[]:undefined
 })
 try{
  const page=await ctx.newPage();await page.goto(base+'/plaza/post/?slug=js-choice-test')
  const dialog=page.getByRole('dialog',{name:'安全提醒'})
  await dialog.waitFor(wait)
  await dialog.getByRole('button',{name:'运行交互内容',exact:true}).click()
  await dialog.waitFor({state:'hidden',...wait})
  const toggle=page.getByTitle('JS 模式（点击切换到安全模式）',{exact:true})
  await toggle.waitFor(wait)
  await page.getByTitle('赞',{exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('[aria-pressed="true"][title*="赞"]')!==null)
  for(let i=0;i<100&&reads<2;i++)await page.waitForTimeout(20)
  assert.equal(writes,1);assert.ok(reads>=2)
  await page.waitForTimeout(150)
  assert.equal(await dialog.count(),0)
  assert.equal(await toggle.isVisible(),true)
 }finally{await ctx.close()}
}))
