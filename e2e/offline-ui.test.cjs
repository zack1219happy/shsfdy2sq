const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('@playwright/test');
const path=require('node:path');
const {createServer,listen}=require('../electron/static-server');
const uid='00000000-0000-4000-8000-000000000001';
const remote='https://example.com/never-visited.png';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHwAAAABJRU5ErkJggg==','base64');
test('真实 Chromium：离线中心、窄屏布局和未访问 Wiki 图片',async()=>{
 const server=createServer(path.resolve(__dirname,'../out'),async(req,res,p)=>{
  if(p!=='/__offline_asset/test')return false;
  res.writeHead(200,{'content-type':'image/png'});res.end(png);return true;
 });
 const port=await listen(server,19520),base='http://localhost:'+port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const snapshot={version:1,syncedAt:new Date().toISOString(),users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[],wiki:[{slug:'offline-fixture',title:'离线测试页',content:'此前未访问的正文\n\n![离线图片]('+remote+')',frontmatter:{},revision:1,updated_at:new Date().toISOString()}],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[],benben:[],agreements:[]};
  await context.addInitScript(({snapshot,uid,remote})=>{
   Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
   localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'测试用户',studentId:'mock',name:'测试',role:'user',loginTime:new Date().toISOString()}));
   window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[{url:remote,kind:'image',size:68,mime:'image/png',name:'test.png',href:'/__offline_asset/test'}],total:1,skipped:0})};
  },{snapshot,uid,remote});
  await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(base+'/user/offline/');
  await page.getByRole('heading',{name:'离线内容已就绪'}).waitFor({timeout:25000});
  await page.getByRole('heading',{name:'资源文件'}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:'启用离线同步'}).isChecked(),true);
  await page.screenshot({path:path.resolve(__dirname,'../release/offline-ui-desktop.png'),fullPage:true});
  await page.setViewportSize({width:320,height:700});
  await page.screenshot({path:path.resolve(__dirname,'../release/offline-ui-compact.png'),fullPage:true});
  const overflow=await page.locator('main').evaluate(el=>el.scrollWidth-el.clientWidth);
  assert.ok(overflow<=2,'sync center horizontal overflow: '+overflow);
  await page.goto(base+'/dm/?user='+uid);
  await page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:25000});
  await page.locator('.cm-content').waitFor({timeout:25000});
  await page.locator('.cm-content').fill('很长的输入'+ 'A'.repeat(500));
  for(const width of [320,375,390,768,1024]){
   await page.setViewportSize({width,height:700});
   await page.waitForTimeout(250);
   const result=await page.evaluate(()=>{
    const send=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='发送');
    const r=send.getBoundingClientRect();
    const chat=document.querySelector('[class*="dm-module"][class*="chatView"]');
    return {doc:document.documentElement.scrollWidth,viewport:innerWidth,left:r.left,right:r.right,top:r.top,bottom:r.bottom,chatWidth:chat?.clientWidth,chatScroll:chat?.scrollWidth}
   });
   assert.ok(result.doc<=width+2 && result.left>=0 && result.right<=width+1 && result.top>=0 && result.bottom<=700,JSON.stringify(result));
   if(result.chatWidth)assert.ok(result.chatScroll<=result.chatWidth+2,JSON.stringify(result));
  }
  await page.setViewportSize({width:320,height:700});
  await page.goto(base+'/wiki/page/?slug=offline-fixture');
  await page.getByText('此前未访问的正文',{exact:true}).waitFor({timeout:25000});
  const image=page.locator('img[alt="离线图片"]');
  await image.waitFor({timeout:25000});
  await page.waitForFunction(()=>{const img=document.querySelector('img[alt="离线图片"]');return img?.getAttribute('src')==='/__offline_asset/test'&&img.complete&&img.naturalWidth>0});
 }finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
});

test('真实 Chromium：文章离线沙箱安全模式不运行，写入 API 明确拒绝',async()=>{
 const server=createServer(path.resolve(__dirname,'../out'));
 const port=await listen(server,19522),base='http://localhost:'+port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const content='```sandbox\n<div id="result">starting</div><script>(async()=>{let isolated=false;try{parent.document.body}catch(e){isolated=true}let a,b;try{await sandboxAPI.sendPoints(1,10,0)}catch(e){a=e.code}try{await sandboxAPI.storage.setItem("k","v")}catch(e){b=e.code}localStorage.setItem("game","ok");document.querySelector("#result").textContent=[isolated,a,b,localStorage.getItem("game")].join("|")})()</script>\n```';
  const snapshot={version:1,syncedAt:new Date().toISOString(),users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[{id:uid,slug:'sandbox-test',title:'沙箱测试',content,author_id:uid,author_username:'测试用户',is_public:true,has_js:true,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),category_id:'c',upvote_count:0,downvote_count:0,comment_count:0}],wiki:[],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[],benben:[],agreements:[]};
  await context.addInitScript(({snapshot,uid})=>{
   if(window!==window.top)return;
   Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
   localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'测试用户',studentId:'mock',name:'测试',role:'user',loginTime:new Date().toISOString()}));
   window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})};
  },{snapshot,uid});
  let writeRequests=0;
  await context.route('**/*',route=>{const url=route.request().url();if(/send_plaza_points|set_plaza_storage/.test(url))writeRequests++;return url.startsWith(base)?route.continue():route.abort()});
  const page=await context.newPage();
  await page.goto(base+'/plaza/post/?slug=sandbox-test');
  await page.getByRole('button',{name:'运行交互内容'}).waitFor({timeout:25000});
  assert.equal(await page.locator('iframe[title="文章交互内容"]').count(),0);
  await page.getByRole('button',{name:'运行交互内容'}).click();
  const frame=page.frameLocator('iframe[title="文章交互内容"]');
  await frame.getByText('true|OFFLINE|OFFLINE|ok',{exact:true}).waitFor({timeout:25000});
  assert.equal(writeRequests,0);
  assert.equal(await page.locator('iframe[title="文章交互内容"]').getAttribute('sandbox'),'allow-scripts');
  await page.getByTitle('JS 模式（点击切换到安全模式）').click();
  assert.equal(await page.locator('iframe[title="文章交互内容"]').count(),0);
 }finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
