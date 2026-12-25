const {chromium}=require('@playwright/test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {test}=require('node:test')
const {createServer,listen}=require('../electron/static-server')
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const uid=id(1),other=id(2),conv=id(20)
const me={id:uid,username:'测试账号',name:'测试账号',student_id:'mock',role:'super_admin',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-11T00:00:00Z'}
const people=['小林','小周','小陈','小许','小沈','小顾'].map((name,i)=>({...me,id:id(i+2),username:name,name}))
const common={author_id:uid,author_username:'AveryLongUsernameForLayoutTesting',author_color:null,is_public:false,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),category_id:id(8),upvote_count:9999,downvote_count:0,comment_count:10}
const long='WidthTest'.repeat(20); const body='## 测试正文\n\n'+long+'\n\n$$'+Array(30).fill('a_i').join('+')+'$$';
const wiki={slug:'home',title:'测试 Wiki',content:body,frontmatter:{},revision:1,updated_at:common.created_at,updated_by:uid};
const version={...wiki,page_id:id(30),kind:'edit',published_at:common.created_at,author_id:uid,author_username:common.author_username,reviewer_id:uid,reviewer_username:common.author_username,reason:long,important:true};
const post={...common,id:id(80),title:long,content:body,upvotes:3,downvotes:0,is_pinned:false};
const wish={...common,id:id(80),request_number:1,description:long,title:long,content:body,contact_type:'none',model_preference:'luna',extra_money:0,estimated_tier:'simple',user_id:uid,status:'pending',points_paid:0};
const feed=[
 {...common,id:id(80),result_type:'article',slug:'width-test',title:'测试文章'},
 {...common,id:id(81),result_type:'article',slug:'long-title',title:'A'.repeat(100)},
 {...common,id:id(82),result_type:'collection',collection_key:'test',collection_title:'数学竞赛笔记集锦',collection_prefix:'test',collection_article_count:50,collection_latest_article_title:'最新文章 '+ 'B'.repeat(100),collection_latest_article_slug:'width-test'},
 {...common,id:id(83),result_type:'article',slug:'math',title:'$'+Array(20).fill('a_i').join('+')+'$'},
]
const submitted=[];
async function withBrowser(run){
 const server=process.env.COMMUNITY_TEST_BASE_URL?null:createServer(path.resolve(__dirname,'../out'))
 const base=process.env.COMMUNITY_TEST_BASE_URL||'http://localhost:'+await listen(server,19548)
 let browser
 try {
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
 const ctx=await browser.newContext({viewport:{width:390,height:850},isMobile:true,hasTouch:true,timezoneId:'Asia/Shanghai'})
 const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url'),'fixture'].join('.')
 await ctx.addInitScript(({me,jwt})=>{
 if(window!==window.top)return
 localStorage.setItem('wiki_session',JSON.stringify({userId:me.id,username:me.username,studentId:'mock',name:me.name,role:me.role,loginTime:new Date().toISOString()}))
 localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:me}))
 },{me,jwt})
 await ctx.route('**/*',async r=>{
 const url=new URL(r.request().url())
 if(url.origin===base)return r.continue()
 const headers={'access-control-allow-origin':base,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'}
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
 if(url.pathname==='/auth/v1/user')return r.fulfill({status:200,headers,json:me})
 const rpc=/^\/rest\/v1\/rpc\/([^/]+)$/.exec(url.pathname)?.[1]
 if(!rpc)return r.fulfill({status:200,headers,json:[]})
 let data=[]
 const params=r.request().postDataJSON()
 switch(rpc){
 case 'get_current_session_state_v2':case 'get_current_session_state':data=[me];break
 case 'get_user_profile_by_id':case 'get_user_profile':data={...me,motto:'',bio:'',color:null,equipped_tags:[],privacy_heatmap:'public',privacy_stats:'public',privacy_posts:'public',privacy_articles:'public',privacy_follows:'public'};break
 case 'get_follow_state':data={state:'none'};break
 case 'get_user_stats':data={total_points:123};break
 case 'get_all_users':data=[{...me,username:common.author_username,equipped_tags:[{v:'LongTag'.repeat(15),c:null},{v:'测试标签',c:null}]},...people];break
 case 'get_comments':data=[{id:id(201),parent_id:null,author_id:other,author_username:'测试甲',content:'一级评论',created_at:common.created_at,deleted:false},{id:id(202),parent_id:id(201),author_id:other,author_username:'测试甲',content:'二级评论',created_at:common.created_at,deleted:false},...submitted.filter(x=>x.source===params.p_source&&x.target===params.p_target).map((x,i)=>({id:id(210+i),parent_id:x.parent,author_id:uid,author_username:me.username,content:x.content,created_at:common.created_at,deleted:false}))];break
 case 'add_comment':submitted.push({source:params.p_source,target:params.p_target,parent:params.p_parent_id,content:params.p_content});data=id(210+submitted.length);break
 case 'get_forum_posts':case 'get_forum_post':case 'get_user_forum_posts':data=[post];break
 case 'get_all_wishes':case 'get_wish_by_id':data=[wish];break
 case 'get_wiki_page':data=[wiki];break
 case 'get_all_wiki_pages':case 'get_all_wiki_page_contents':data=[wiki];break
 case 'get_wiki_versions':case 'get_wiki_version':case 'get_wiki_recent_changes':data=[version];break
 case 'get_wiki_subscriptions':data=[{page_id:id(30),slug:'home',title:long,mode:'all'}];break
 case 'get_conversations':data=[{conversation_id:conv,other_user_id:other,other_username:long,other_name:long,last_message:long,last_message_at:common.created_at,unread_count:2}];break
 case 'get_messages_page_v2':data=[{id:id(44),sender_id:other,sender_username:long,content:body,created_at:common.created_at,recalled_at:null,is_mine:false}];break
 case 'get_notifications_page':data=[{id:id(50),from_user_id:uid,from_username:common.author_username,page:'forum/'+id(80),excerpt:long,target_title:long,read:false,created_at:common.created_at,comment_id:id(51),type:'forum_reply'}];break
 case 'get_plaza_collection':data=feed.filter(x=>x.result_type==='article').map(x=>({...x,collection_key:'test',collection_title:long,article_count:3}));break
 case 'get_home_overview':data={forum:[post],plaza:feed,following:[],announcement:''};break
 case 'get_user_equipped':data={color:null,tags:[{v:'测试标签',c:null}]};break
 case 'get_agreement_page':data=[{slug:params.p_slug,title:'测试协议',content:body,updated_at:common.created_at}];break
 case 'get_plaza_feed_options':data=feed;break
 case 'get_plaza_article':data=[{...(feed.find(x=>x.slug===r.request().postDataJSON().p_slug)||feed[0]),content: '## 宽度测试\n\n普通文字和图片。\n\n'+ 'https://example.test/'+ 'x'.repeat(150),has_js:false}];break
 case 'get_plaza_categories':data=[{id:id(8),name:'创作展示',parent_id:null,display_order:0}];break
 case 'get_messages_page_v2':data=messages.slice().reverse();break
 case 'get_unread_dm_count':data=4;break
 case 'get_unread_notification_count':data=0;break
 case 'get_person_registry':data={version:1,students:[],teachers:[],oldToNewSlug:{}};break
 }
 return r.fulfill({status:200,headers,json:data})
 })
 const page=await ctx.newPage()
 const wait={timeout:15000}




 await run({ctx,page,base,wait})
 await ctx.close()
 }finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve))}
}

test('32 routes fit narrow touch viewports',()=>withBrowser(async({ctx,base,wait})=>{
 const routes=['/','/wiki/','/wiki/page/?slug=home','/wiki/search/','/wiki/edit/?slug=home','/wiki/create/','/wiki/history/?slug=home','/wiki/changes/','/wiki/subscriptions/','/forum/','/forum/new/','/forum/post/?id='+id(80),'/plaza/','/plaza/new/','/plaza/post/?slug=long-title','/plaza/collection/?author_id='+uid+'&prefix=test','/wishes/','/wishes/new/','/wishes/post/?id='+id(80),'/dm/?conv='+conv,'/notice/','/user/','/user/mypage/?user='+uid,'/user/appearance/','/user/emoji/','/user/points/','/user/shop/','/user/offline/','/admin/','/admin/revisions/','/agreement/','/agreement/edit/?slug=index']

 const results=[]
 let index=0
 const worker=async()=>{
  const p=await ctx.newPage()
  try{
   while(index<routes.length){
    const route=routes[index++]
    await p.setViewportSize({width:320,height:850})
    await p.goto(base+route,{waitUntil:'domcontentloaded',timeout:25000})
    await p.locator('.content-area').waitFor(wait)
    await p.waitForTimeout(850)
    for(const width of [320,390]){
     await p.setViewportSize({width,height:850})
     await p.waitForTimeout(80)
     const result=await p.evaluate(()=>({doc:document.documentElement.scrollWidth,width:innerWidth,text:document.querySelector('.content-area')?.innerText||''}))
     assert.ok(result.text.trim(),route+' empty content')
     assert.ok(result.doc<=result.width+1,route+' at '+width+': '+JSON.stringify(result))
     results.push(route+':'+width)
    }
   }
  }finally{await p.close()}
 }
 await Promise.all([worker(),worker(),worker()])
 assert.equal(results.length,routes.length*2)
}))

test('Mobile comment usernames reply without navigating to profiles across all five sources',()=>withBrowser(async({page,base,wait})=>{
 for(const [route,source] of [['/forum/post/?id='+id(80),'forum'],['/plaza/post/?slug=width-test','plaza'],['/wiki/','wiki'],['/wishes/post/?id='+id(80),'wish'],['/user/mypage/?user='+uid,'user_page']]){
 await page.goto(base+route)
 const root=page.locator('#comment-'+id(201))
 await root.waitFor(wait)
 for(const n of [201,202]){
  const target=page.locator('#comment-'+id(n))
  assert.equal(await page.locator('.replyBtn').count(),0,'reply buttons must not be rendered')
  const username=target.locator('[class*="commentMeta"] [class*="userName"], [class*="replyMeta"] [class*="userName"]').first()
  await username.evaluate(e=>e.scrollIntoView({block:'center',inline:'center',behavior:'instant'}))
  const nameBox=await username.boundingBox()
  assert.ok(nameBox,'comment author username should be visible')
  await page.touchscreen.tap(nameBox.x+nameBox.width/2,nameBox.y+nameBox.height/2)
  assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,route,'mobile username tap must not navigate')
  const form=page.locator('[class*="comment-module"][class*="__form"]').filter({has:page.getByTitle('取消回复')})
  await form.waitFor(wait)
  await form.locator('.cm-content').fill('触屏回复 '+source+' '+n)
  await form.getByRole('button',{name:'回复',exact:true}).tap()
  await page.waitForFunction(()=>!document.querySelector('[title="取消回复"]'),null,wait)
  const expectedTarget=source==='forum'||source==='wish'?id(80):source==='plaza'?id(80):source==='wiki'?'home':uid
  assert.deepEqual(submitted.at(-1),{source,target:expectedTarget,parent:id(n),content:'触屏回复 '+source+' '+n})
 }
 console.log('PASS mobile username reply without profile navigation',source)
 }
}))

test('Desktop comment usernames remain profile links',()=>withBrowser(async({page,base,wait})=>{
 await page.setViewportSize({width:1024,height:900})
 await page.goto(base+'/forum/post/?id='+id(80))
 const username=page.locator('#comment-'+id(201)).locator('[class*="commentMeta"] [class*="userName"]').first()
 await username.waitFor(wait)
 assert.equal(await username.evaluate(e=>getComputedStyle(e).pointerEvents),'auto')
 await username.click()
 await page.waitForURL(url=>url.pathname.replace(/\/+$/,'')==='/user/mypage'&&url.searchParams.get('user')===other,{timeout:wait})
}))
