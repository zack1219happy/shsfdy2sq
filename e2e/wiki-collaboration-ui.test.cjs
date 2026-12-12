const {test}=require('node:test')
const assert=require('node:assert/strict')
const {chromium}=require('@playwright/test')
const path=require('node:path')
const {createServer,listen}=require('../electron/static-server')
const uid='00000000-0000-4000-8000-000000000001', pageId='00000000-0000-4000-8000-000000000002', requestId='00000000-0000-4000-8000-000000000003'
const slug='history-fixture', now='2026-12-11T12:00:00Z'
const user={id:uid,username:'测试用户',name:'测试',student_id:'mock',role:'super_admin',banned_until:null}
const common={page_id:pageId,slug,title:'测试 Wiki',author_id:uid,author_username:user.username,reviewer_id:uid,reviewer_username:user.username,reason:null,restored_from:null,important:true,published_at:now}
const versions=Array.from({length:35},(_,i)=>({...common,revision:35-i,kind:i===34?'baseline':'edit',content:i===34?'原始正文':'第 '+(35-i)+' 版正文',frontmatter:i===34?{custom:{keep:true}}:{icon:'book',aliases:['测试别名'],redirects:['old/history-fixture'],custom:{keep:true}}}))
versions.push({...common,revision:-1,kind:'baseline',important:false,content:'旧审核通过的补录正文',reason:'历史补录：旧审核记录',frontmatter:{}})
const wiki={slug,title:common.title,content:versions[0].content,frontmatter:versions[0].frontmatter,revision:35,updated_at:now,updated_by:uid}
const snapshot={version:1,syncedAt:now,users:[user],profiles:[],posts:[],articles:[],wiki:[wiki],wikiVersions:versions,wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[],benben:[],agreements:[]}
const wait={timeout:20000}
async function withBrowser(run){
 const server=process.env.COMMUNITY_TEST_BASE_URL?null:createServer(path.resolve(__dirname,'../out'))
 const base=process.env.COMMUNITY_TEST_BASE_URL||'http://localhost:'+await listen(server,19531)
 let browser
 try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
  await run(browser,base)
 }finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve))}
}
test('Chromium：未登录离线展示，重定向、版本分页、比较、最近更改与只读边界',async()=>withBrowser(async(browser,base)=>{
 const ctx=await browser.newContext({viewport:{width:1280,height:850}})
 await ctx.addInitScript(s=>{
  if(window!==window.top)return
  Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true})
  window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot:s}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})}
 },snapshot)
 await ctx.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort())
 const page=await ctx.newPage()
 await page.goto(base+'/wiki/page/?slug=old%2Fhistory-fixture')
 await page.waitForURL(/slug=history-fixture/,wait)
 await page.getByTitle('版本历史',{exact:true}).click(wait)
 await page.getByRole('heading',{name:'版本历史',exact:true}).waitFor(wait)
 await page.getByRole('link',{name:'#35 · 测试 Wiki',exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'加载更多',exact:true}).click()
 await page.getByRole('link',{name:'#1 · 测试 Wiki',exact:true}).click()
 await page.getByRole('heading',{name:'版本 #1 · 测试 Wiki',exact:true}).waitFor(wait)
 assert.equal(await page.getByRole('button',{name:'提交回退申请',exact:true}).count(),0)
 await page.getByRole('link',{name:'历史补录 1 · 测试 Wiki',exact:true}).click()
 await page.getByText('旧审核通过的补录正文',{exact:true}).waitFor(wait)
 assert.equal(await page.getByRole('button',{name:'恢复此版本',exact:true}).count(),0)
 await page.goto(base+'/wiki/history/?slug='+slug+'&version=-1')
 await page.getByText('旧审核通过的补录正文',{exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'加载更多',exact:true}).click()
 await page.getByLabel('比较起始版本').selectOption('1')
 await page.getByLabel('比较目标版本').selectOption('35')
 await page.getByRole('button',{name:'比较版本',exact:true}).click()
 await page.getByRole('heading',{name:'#1 → #35 差异',exact:true}).waitFor(wait)
 assert.ok(await page.getByText('−原始正文',{exact:true}).isVisible())
 assert.ok(await page.getByText('+第 35 版正文',{exact:true}).isVisible())
 for(const width of [390,320]){
  await page.setViewportSize({width,height:700})
  const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}))
  assert.ok(layout.scroll<=layout.width+2,JSON.stringify(layout))
 }
 await page.getByTitle('菜单',{exact:true}).click()
 await page.locator('aside').getByRole('link',{name:'最近更改',exact:true}).click()
 await page.getByRole('heading',{name:'最近更改',exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'加载更多',exact:true}).click(wait)
 await page.getByRole('button',{name:'加载更多',exact:true}).waitFor({state:'hidden',...wait})
 await page.getByText('已加载 34 条',{exact:true}).waitFor(wait)
 assert.equal(await page.getByText('已显示全部更改',{exact:true}).count(),0)
 await page.getByLabel('类型').selectOption('rollback')
 await page.getByText('暂无新的正式更改',{exact:true}).waitFor(wait)
 await ctx.close()
}))
test('Chromium：模拟普通在线 RPC，编辑属性、订阅、回退审核请求载荷',async()=>withBrowser(async(browser,base)=>{
 const ctx=await browser.newContext({viewport:{width:1280,height:850}})
 const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url'),'fixture'].join('.')
 await ctx.addInitScript(({uid,user,jwt})=>{
  if(window!==window.top)return
  localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:user.username,studentId:'mock',name:user.name,role:user.role,loginTime:new Date().toISOString()}))
  localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()}}))
 },{uid,user,jwt})
 const writes=[];let mode='none',reviewed=false,allGate=null,releaseAll=null
 const newRequestId='00000000-0000-4000-8000-000000000004'
 const newRequest={id:newRequestId,slug:'new-review-fixture',title:'待审新建 Wiki',content:'新建待审正文',frontmatter:{},author_id:uid,author_username:user.username,author_name:user.name,status:'pending',created_at:'2026-12-12T12:00:00Z'}
 const detail={id:requestId,slug,page_title:wiki.title,title:versions.find(v=>v.revision===1).title,content:versions.find(v=>v.revision===1).content,frontmatter:versions.find(v=>v.revision===1).frontmatter,author_id:uid,author_username:user.username,author_name:user.name,status:'pending',base_revision:35,current_revision:35,current_title:wiki.title,current_content:wiki.content,current_frontmatter:wiki.frontmatter,created_at:now,is_conflict:false,restore_version:1,change_reason:'恢复原始记录'}
 await ctx.route('**/*',async r=>{
  const url=new URL(r.request().url())
  if(url.origin===base)return r.continue()
  const headers={'access-control-allow-origin':base,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'}
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
  if(url.pathname==='/auth/v1/user')return r.fulfill({status:200,headers,json:{...user,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:now}})
  const rpc=/^\/rest\/v1\/rpc\/([^/]+)$/.exec(url.pathname)?.[1]
  if(!rpc)return r.fulfill({status:200,headers,json:[]})
  const p=r.request().postDataJSON()||{}
  let data=[]
  switch(rpc){
   case 'get_current_session_state_v2':case 'get_current_session_state':data=[user];break
   case 'get_all_users':data=[user];break
   case 'get_person_registry':data={version:1,students:[{initials:'wz',name:'王子',pinyinPrefix:'wang',hyphenForm:'wang-z',newSlug:'people/wz'}],teachers:[{initials:'qwl',name:'秦老师',pinyinPrefix:'qin',hyphenForm:'qin-wl'}],oldToNewSlug:{}};break
   case 'get_wiki_page':data=[wiki];break
   case 'get_all_wiki_pages':case 'get_all_wiki_page_contents':data=[wiki];break
   case 'get_user_pending_revision_v2':data=[];break
   case 'get_wiki_versions':data=versions.filter(v=>p.p_before==null||v.revision<p.p_before).slice(0,p.p_limit||30);break
   case 'get_wiki_version':if(p.p_revision===34)await new Promise(resolve=>setTimeout(resolve,450));data=versions.filter(v=>v.revision===p.p_revision);break
   case 'get_wiki_subscriptions':data=mode==='none'?[]:[{page_id:pageId,slug,title:wiki.title,mode}];break
   case 'set_wiki_subscription':if(p.p_mode==='all'&&allGate)await allGate;mode=p.p_mode;writes.push([rpc,p]);data=mode;break
   case 'submit_wiki_revision':case 'submit_wiki_rollback':case 'submit_wiki_page_request':writes.push([rpc,p]);data=requestId;break
   case 'get_pending_revisions':data=reviewed?[]:[detail];break
   case 'get_pending_page_requests':data=[newRequest];break
   case 'get_page_request_detail':data=p.p_request_id===newRequestId?[newRequest]:[];break
   case 'get_revision_detail_v2':data=reviewed?[]:[detail];break
   case 'approve_wiki_revision':writes.push([rpc,p]);reviewed=true;data=true;break
   case 'get_unread_notification_count':data=0;break
  }
  return r.fulfill({status:200,headers,json:data})
 })
 const page=await ctx.newPage()
 page.on('dialog',d=>d.accept())
 await page.goto(base+'/wiki/edit/?slug='+slug)
 const icon=page.getByRole('button',{name:'页面图标',exact:true})
 await icon.waitFor(wait)
 assert.equal(await icon.getAttribute('data-value'),'book')
 for(const [width,height] of [[1280,550],[390,650],[320,360]]){
  await page.setViewportSize({width,height})
  await icon.click()
  const picker=page.getByRole('dialog',{name:'选择页面图标'})
  await picker.waitFor(wait)
  await picker.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))))
  const box=await picker.boundingBox()
  assert.ok(box.y>=23 && box.y+box.height<=height-23 && box.x>=15 && box.x+box.width<=width-15,JSON.stringify({width,height,box}))
  await picker.getByRole('button',{name:'首页',exact:true}).scrollIntoViewIfNeeded()
  await page.keyboard.press('Escape')
  await picker.waitFor({state:'hidden',timeout:20000})
  assert.equal(await icon.getAttribute('data-value'),'book')
 }
 await page.setViewportSize({width:1280,height:850})
 // The formatter is opt-in, previews current source, and is one undoable transaction.
 const editor=page.locator('.cm-content').first()
 await editor.waitFor(wait)
 const unformatted='中文wz说\\(x=2\\)\n[[秦老师]]在场'
 const formatted='中文 [stu:wz] 说 $x=2$\n\n[tch:qwl] 在场'
 await editor.click()
 await editor.press('Control+a')
 await page.keyboard.insertText(unformatted)
 const formatButton=page.getByRole('button',{name:'自动格式化',exact:true})
 await formatButton.click()
 let dialog=page.getByRole('dialog',{name:'自动格式化',exact:true})
 await dialog.waitFor(wait)
 assert.equal(await dialog.getByLabel('格式化前原文').inputValue(),unformatted)
 assert.equal(await dialog.getByLabel('格式化后正文').inputValue(),formatted)
 await dialog.getByRole('button',{name:'取消',exact:true}).last().click()
 await dialog.waitFor({state:'hidden',timeout:20000})
 assert.equal(writes.length,0)
 await page.setViewportSize({width:390,height:740})
 await formatButton.click()
 await dialog.waitFor(wait)
 assert.ok(await dialog.getByRole('button',{name:'应用格式化'}).isVisible())
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))
 await dialog.getByRole('button',{name:'应用格式化'}).click()
 await dialog.waitFor({state:'hidden',timeout:20000})
 assert.equal(writes.length,0)
 await page.waitForFunction(()=>document.querySelector('.cm-content')?.innerText.includes('[stu:wz]'))
 await editor.press('Control+z')
 await formatButton.click()
 await dialog.waitFor(wait)
 assert.equal(await dialog.getByLabel('格式化前原文').inputValue(),unformatted)
 await dialog.getByRole('button',{name:'取消',exact:true}).last().click()
 await page.setViewportSize({width:1280,height:850})
 await editor.click()
 await editor.press('Control+a')
 await page.keyboard.insertText(wiki.content)

 await page.getByRole('button',{name:'提交审核',exact:true}).click(wait)
 await page.waitForURL(/\/wiki\/page\//,wait)
 assert.deepEqual(writes.find(([n])=>n==='submit_wiki_revision')[1].p_frontmatter,{})
 const watch=page.getByLabel('Wiki 页面订阅')
 await watch.waitFor(wait)
 await watch.click()
 await page.getByRole('button',{name:'重要更新',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('[aria-label="Wiki 页面订阅"]')?.dataset.mode==='important')
 assert.equal(writes.find(([n])=>n==='set_wiki_subscription')[1].p_mode,'important')
 await page.goto(base+'/wiki/edit/?slug='+slug)
 await page.getByRole('button',{name:'页面图标',exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'页面图标',exact:true}).click()
 await page.getByRole('dialog',{name:'选择页面图标'}).getByRole('button',{name:'星标',exact:true}).click()
 await page.getByText('别名与重定向',{exact:true}).click()
 await page.getByLabel('名称别名（每行一个）').fill('新别名')
 await page.getByRole('button',{name:'提交审核',exact:true}).click(wait)
 await page.waitForURL(/\/wiki\/page\//,wait)
 assert.deepEqual(writes.filter(([n])=>n==='submit_wiki_revision').at(-1)[1].p_frontmatter,{icon:'star',aliases:['新别名']})
 await page.goto(base+'/wiki/create/')
 await page.getByPlaceholder('校园/花草/页面名').fill('new-history-fixture')
 await page.getByPlaceholder('如：月季图鉴').fill('新 Wiki')
 await page.locator('.cm-content').first().fill('新建正文')
 await page.getByRole('button',{name:'页面图标',exact:true}).click()
 await page.getByRole('dialog',{name:'选择页面图标'}).getByRole('button',{name:'书籍',exact:true}).click()
 await page.getByText('别名与重定向',{exact:true}).click()
 await page.getByLabel('名称别名（每行一个）').fill('新页面别名')
 await page.getByLabel('重定向路径（每行一个）').fill('old/new-history-fixture')
 await page.getByRole('button',{name:'提交审核',exact:true}).click(wait)
 await page.getByText('请求已提交',{exact:true}).waitFor(wait)
 assert.deepEqual(writes.find(([n])=>n==='submit_wiki_page_request')[1].p_frontmatter,{icon:'book',aliases:['新页面别名'],redirects:['old/new-history-fixture']})
 await page.goto(base+'/wiki/history/?slug='+slug)
 await page.getByRole('heading',{name:'版本 #35 · 测试 Wiki',exact:true}).waitFor(wait)
 await page.getByRole('link',{name:'#34 · 测试 Wiki',exact:true}).click()
 await page.getByRole('link',{name:'#33 · 测试 Wiki',exact:true}).click()
 await page.getByRole('heading',{name:'版本 #33 · 测试 Wiki',exact:true}).waitFor(wait)
 await page.waitForTimeout(550)
 assert.ok(await page.getByRole('heading',{name:'版本 #33 · 测试 Wiki',exact:true}).isVisible(),'a slow response must not overwrite the last selection')
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.getByRole('link',{name:'#32 · 测试 Wiki',exact:true}).click()
 const intro=page.locator('[class*="wiki-history-module"][class*="detailIntro"]')
 await page.getByRole('heading',{name:'版本 #32 · 测试 Wiki',exact:true}).waitFor(wait)
 assert.equal(await intro.evaluate(el=>getComputedStyle(el).animationName),'none')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await page.goto(base+'/wiki/history/?slug='+slug+'&version=-1')
 await page.getByText('旧审核通过的补录正文',{exact:true}).waitFor(wait)
 assert.equal(await page.getByRole('button',{name:'恢复此版本',exact:true}).count(),0)
 await page.goto(base+'/wiki/history/?slug='+slug+'&version=1')
 await page.getByRole('heading',{name:'版本 #1 · 测试 Wiki',exact:true}).waitFor(wait)
 await page.getByRole('button',{name:'恢复此版本',exact:true}).click()
 await page.getByLabel('回退原因').fill('恢复原始记录')
 await page.getByRole('button',{name:'提交回退申请',exact:true}).click(wait)
 await page.waitForFunction(()=>document.body.innerText.includes('已提交回退申请'))
 assert.deepEqual(writes.find(([n])=>n==='submit_wiki_rollback')[1],{p_slug:slug,p_revision:1,p_reason:'恢复原始记录',p_direct:false})
 await page.goto(base+'/wiki/subscriptions/')
 await page.locator('main').getByRole('link',{name:/测试 Wiki/}).waitFor(wait)
 assert.equal(await page.getByText('已显示全部订阅',{exact:true}).count(),0)
 allGate=new Promise(r=>{releaseAll=r})
 const listWatch=page.locator('main').getByLabel('Wiki 页面订阅')
 await listWatch.click();await page.getByRole('button',{name:'全部更新',exact:true}).click()
 assert.equal(await listWatch.getAttribute('data-mode'),'all')
 // Switch to a different mounted component before the slow "all" request returns.
 await page.locator('main').getByRole('link',{name:/测试 Wiki/}).click()
 await page.waitForURL(/\/wiki\/page\//,wait)
 const pageWatch=page.getByLabel('Wiki 页面订阅')
 await pageWatch.waitFor(wait)
 await pageWatch.click();await page.getByRole('button',{name:'重要更新',exact:true}).click()
 assert.equal(await pageWatch.getAttribute('data-mode'),'important')
 assert.equal(mode,'important','first network write is still blocked')
 releaseAll()
 await page.waitForTimeout(350)
 assert.equal(mode,'important')
 assert.deepEqual(writes.filter(([n])=>n==='set_wiki_subscription').slice(-2).map(([,p])=>p.p_mode),['all','important'])

 await page.goto(base+'/admin/revisions/')
 await page.getByRole('link',{name:newRequest.title,exact:true}).waitFor(wait)
 await page.locator('main').getByRole('link',{name:wiki.title,exact:true}).waitFor(wait)
 const listTitles=await page.locator('main ol li').allTextContents()
 assert.equal(listTitles.length,2)
 assert.match(listTitles[0],/待审新建 Wiki/)
 assert.match(listTitles[1],/测试 Wiki/)
 assert.equal(await page.getByText('编辑审核',{exact:true}).count(),0)
 await page.getByLabel('类型').selectOption('edit')
 await page.getByRole('link',{name:newRequest.title,exact:true}).waitFor({state:'hidden',...wait})
 await page.getByLabel('类型').selectOption('')
 await page.getByRole('link',{name:newRequest.title,exact:true}).click(wait)
 await page.getByRole('heading',{name:'审核新建页面：'+newRequest.title,exact:true}).waitFor(wait)
 await page.getByTitle('返回列表',{exact:true}).click()
 await page.locator('main').getByRole('link',{name:wiki.title,exact:true}).click(wait)
 await page.getByText('回退申请：',{exact:true}).waitFor(wait)
 assert.equal(await page.locator('.cm-content').count(),0)
 await page.getByRole('button',{name:'批准',exact:true}).click(wait)
 await page.waitForURL(/\/admin\/revisions\/?$/,wait)
 await page.getByRole('link',{name:newRequest.title,exact:true}).waitFor(wait)
 await page.locator('main').getByRole('link',{name:wiki.title,exact:true}).waitFor({state:'hidden',...wait})
 const approval=writes.find(([n])=>n==='approve_wiki_revision')[1]
 assert.equal(approval.p_content,null);assert.equal(approval.p_frontmatter,null)
 await ctx.close()
}))
