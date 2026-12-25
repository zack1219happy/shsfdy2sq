const { chromium }=require('@playwright/test')
const assert=require('node:assert/strict')
const {test}=require('node:test')
const path=require('node:path')
const {createServer,listen}=require('../electron/static-server')
test('IME composition is committed once and public image uses authorized signed URL',async()=>{
 const server=createServer(path.resolve(__dirname,'../out'))
 const base='http://localhost:'+await listen(server,19548)
 let browser
 try{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
 const ctx=await browser.newContext()
 const me={id:'00000000-0000-4000-8000-000000000081',username:'test',student_id:'fixture',name:'test',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-25T00:00:00Z'}
 const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:me.id,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url'),'fixture'].join('.')
 await ctx.addInitScript(({me,jwt})=>{if(window!==window.top)return;localStorage.setItem('wiki_session',JSON.stringify({userId:me.id,username:me.username,studentId:'fixture',name:me.name,role:me.role,loginTime:new Date().toISOString()}));localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:me}))},{me,jwt})
 const origin='https://iiiyoafpzfqxpaqheojg.supabase.co'
 const imagePath='fixture/public.png'
 const original=origin+'/storage/v1/object/public/images/'+imagePath
 const signed=origin+'/storage/v1/object/sign/images/'+imagePath+'?token=fixture'
 const article={id:'00000000-0000-4000-8000-000000000080',result_type:'article',title:'测试文章',slug:'image-fixture',author_id:'00000000-0000-4000-8000-000000000081',author_username:'test',is_public:true,created_at:'2026-12-25T00:00:00Z',updated_at:'2026-12-25T00:00:00Z',category_id:'00000000-0000-4000-8000-000000000082',comment_count:0,upvote_count:0,downvote_count:0,has_js:false,content:'![fixture]('+original+')'}
 let imageRequests=0, searches=[]
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url())
  if(u.origin===base)return r.continue()
  const headers={'access-control-allow-origin':base,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'}
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
  if(u.pathname==='/auth/v1/user')return r.fulfill({status:200,headers,json:me})
  if(u.pathname.startsWith('/storage/v1/object/sign/')&&r.request().method()==='POST')return r.fulfill({status:403,headers,json:{error:'fixture forces public gateway'}})
  if(r.request().url()===original)return r.fulfill({status:403,headers,json:{error:'private'}})
  if(r.request().url()===signed){imageRequests++;return r.fulfill({status:200,headers:{...headers,'content-type':'image/png'},body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64')})}
  if(u.pathname==='/functions/v1/image-gateway')return r.fulfill({status:200,headers,json:{images:[{path:imagePath,signedUrl:signed}]}})
  const rpc=u.pathname.split('/').at(-1)
  if(rpc==='get_community_read_if_changed'||rpc==='get_community_inbox_if_changed')return r.fulfill({status:404,headers,json:{code:'PGRST202',message:'fixture fallback'}})
  let data=[]
  if(rpc==='get_current_session_state_v2'||rpc==='get_current_session_state')data=[me]
  else if(rpc==='get_plaza_feed_options'){searches.push(r.request().postDataJSON()?.p_search??'');data=[article]}
  else if(rpc==='get_plaza_article')data=[article]
  else if(rpc==='get_person_registry')data={version:1,students:[],teachers:[],oldToNewSlug:{}}
  else if(rpc==='get_plaza_categories')data=[{id:article.category_id,name:'分类',display_order:0}]
  return r.fulfill({status:200,headers,json:data})
 })
 const page=await ctx.newPage()
 await page.goto(base+'/plaza/')
 await page.getByText('测试文章',{exact:true}).waitFor({timeout:12000})
 await page.getByTitle('搜索文章').click()
 const input=page.getByPlaceholder('搜索标题、内容或作者…')
 await input.evaluate(el=>{el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));el.value='zhong';el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,data:'zhong'}))})
 await page.waitForTimeout(400)
 assert.equal(new URL(page.url()).searchParams.get('q'),null)
 assert.equal(await input.inputValue(),'zhong')
 await input.evaluate(el=>{el.value='中';el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中'}));el.dispatchEvent(new InputEvent('input',{bubbles:true,data:'中'}))})
 await page.waitForFunction(()=>new URL(location.href).searchParams.get('q')==='中')
 assert.equal(await input.inputValue(),'中')
 assert.ok(!searches.includes('zhong'))
 await page.goto(base+'/plaza/post/?slug=image-fixture')
 await page.locator('img[alt="fixture"]').waitFor({timeout:15000})
 await page.waitForFunction(()=>document.querySelector('img[alt="fixture"]')?.getAttribute('src')?.includes('/object/sign/images/'))
 assert.ok(imageRequests>0)
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
})
