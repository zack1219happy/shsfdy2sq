const {chromium}=require('@playwright/test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {test}=require('node:test')
const {createServer,listen}=require('../electron/static-server')
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const uid=id(1)
const me={id:uid,username:'测试账号',name:'测试账号',student_id:'mock',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-11T00:00:00Z'}
const common={author_id:uid,author_username:'AveryLongUsernameForLayoutTesting',author_color:null,is_public:false,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),category_id:id(8),upvote_count:9999,downvote_count:0,comment_count:10}
const feed=[
 {...common,id:id(80),result_type:'article',slug:'width-test',title:'测试文章'},
 {...common,id:id(81),result_type:'article',slug:'long-title',title:'A'.repeat(100)},
 {...common,id:id(82),result_type:'collection',collection_key:'test',collection_title:'数学竞赛笔记集锦',collection_prefix:'test',collection_article_count:50,collection_latest_article_title:'最新文章 '+ 'B'.repeat(100),collection_latest_article_slug:'width-test'},
 {...common,id:id(83),result_type:'article',slug:'math',title:'$'+Array(20).fill('a_i').join('+')+'$'},
]
test('文章广场：长标题、公式、集锦、用户名和标签不撑开视口',async()=>{
 const server=process.env.COMMUNITY_TEST_BASE_URL?null:createServer(path.resolve(__dirname,'../out'))
 const base=process.env.COMMUNITY_TEST_BASE_URL||'http://localhost:'+await listen(server,19547)
 let browser
 try {
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
 const ctx=await browser.newContext({viewport:{width:1440,height:950},timezoneId:'Asia/Shanghai'})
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
 switch(rpc){
 case 'get_current_session_state_v2':case 'get_current_session_state':data=[me];break
 case 'get_all_users':data=[{...me,username:common.author_username,equipped_tags:[{v:'LongTag'.repeat(15),c:null},{v:'测试标签',c:null}]}];break
 case 'get_plaza_feed_options':data=feed;break
 case 'get_plaza_article':data=[{...(feed.find(x=>x.slug===r.request().postDataJSON().p_slug)||feed[0]),content: '## 宽度测试\n\n普通文字和图片。\n\n'+ 'https://example.test/'+ 'x'.repeat(150),has_js:false}];break
 case 'get_plaza_categories':data=[{id:id(8),name:'创作展示',parent_id:null,display_order:0}];break
 case 'get_unread_dm_count':data=4;break
 case 'get_unread_notification_count':data=0;break
 case 'get_person_registry':data={version:1,students:[],teachers:[],oldToNewSlug:{}};break
 }
 return r.fulfill({status:200,headers,json:data})
 })
 const page=await ctx.newPage()
 const wait={timeout:15000}

 for(const width of [320,360,390,430,768,1024,1440]){
 await page.setViewportSize({width,height:850})
 await page.goto(base+'/plaza/')
 await page.getByText('测试文章',{exact:true}).waitFor(wait)

 const check=async(label)=>{const actual=await page.evaluate(()=>({window:innerWidth,document:document.documentElement.scrollWidth}));assert.ok(actual.document<=actual.window+1,label+' '+JSON.stringify(actual))}
 await check('list')
 const formula=page.locator('[class*="postTitle"] .katex').first()
 assert.ok(await formula.isVisible())
 await page.getByTitle('搜索文章').click()
 await page.getByPlaceholder('搜索标题、内容或作者…').fill('测试')
 await page.waitForTimeout(450)
 await check('search')
 for(const slug of ['width-test','long-title','math']){
  await page.goto(base+'/plaza/post/?slug='+slug)
  await page.locator('h1[class*="detailTitle"]').waitFor(wait)
  await check('detail '+slug)
 }
 console.log('PASS width',width)
 }
 await ctx.close()
 }finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve))}
})
