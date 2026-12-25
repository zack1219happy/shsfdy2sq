const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('@playwright/test');
const path=require('node:path');
const {createServer,listen}=require('../electron/static-server');

test('portable public snapshot opens without credentials on an offline or isolated-LAN machine',async()=>{
 const uid='00000000-0000-4000-8000-000000000001';
 const remote='https://example.com/portable.png';
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHwAAAABJRU5ErkJggg==','base64');
 const server=createServer(path.resolve(__dirname,'../out'),async(req,res,p)=>{
  if(p!=='/__offline_asset/presentation')return false;
  res.writeHead(200,{'content-type':'image/png'});res.end(png);return true;
 });
 const port=await listen(server,19526),base='http://localhost:'+port;
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});
 try{
  for(const config of [{online:false,expired:false},{online:true,expired:false},{online:false,expired:true}]){
   const context=await browser.newContext();
   try{
    const snapshot={version:1,syncedAt:'2026-01-01T00:00:00Z',users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[],wiki:[{slug:'portable-demo',title:'便携展示测试',content:'不依赖任何登录凭证的离线正文\n\n![便携图片]('+remote+')',frontmatter:{},revision:1,updated_at:'2026-01-01T00:00:00Z'}],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[],benben:[{id:uid,author_id:uid,author_username:"测试用户",content:"未访问过的离线犇犇",created_at:"2026-01-01T00:00:00Z",like_count:2}],agreements:[{slug:"notice",title:"离线公告",content:"未访问过的离线公告\n\n"+ "https://example.com/"+"a".repeat(240),updated_at:"2026-01-01T00:00:00Z"}]};
    await context.addInitScript(({snapshot,remote,config,uid})=>{
     Object.defineProperty(navigator,'onLine',{get:()=>config.online,configurable:true});
     if(config.expired)localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'旧会话',studentId:'mock',name:'测试',role:'super_admin',loginTime:'2020-01-01T00:00:00Z'}));
     window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[{url:remote,kind:'image',size:68,mime:'image/png',name:'portable.png',href:'/__offline_asset/presentation'}],total:1,skipped:0})};
    },{snapshot,remote,config,uid});
    let writes=0;
    await context.route('**/*',route=>{
     const req=route.request();
     if(req.url().startsWith(base))return route.continue();
     if(req.url().includes('/rest/v1/rpc/')&&req.method()==='POST')writes++;
     return route.abort();
    });
    const page=await context.newPage();
    await page.goto(base+'/wiki/page/?slug=portable-demo');
    await page.getByText('离线展示 · 仅查看已同步内容，无需登录',{exact:true}).waitFor({timeout:25000});
    await page.getByText('不依赖任何登录凭证的离线正文',{exact:true}).waitFor({timeout:25000});
    await page.waitForFunction(()=>{const img=document.querySelector('img[alt="便携图片"]');return img?.getAttribute('src')==='/__offline_asset/presentation'&&img.complete&&img.naturalWidth>0},null,{timeout:10000});
    assert.equal(await page.locator('#auth-name').count(),0);
    assert.equal(writes,0);
    await page.setViewportSize({width:320,height:700});
    await page.goto(base+'/?benben='+uid);
    await page.getByText('未访问过的离线犇犇',{exact:true}).waitFor({timeout:25000});
    await page.getByText('未访问过的离线公告',{exact:true}).waitFor({timeout:25000});
    assert.equal(await page.getByRole('button',{name:'发射犇犇'}).count(),0);
    await page.getByRole('button',{name:'展开公告'}).click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'home overflows at 320px');
    await page.goto(base+'/agreement/notice/');
    await page.getByRole('heading',{name:'离线公告'}).waitFor({timeout:25000});
    await page.getByText('未访问过的离线公告',{exact:true}).waitFor({timeout:25000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'notice overflows at 320px');
    assert.equal(writes,0);
    await page.goto(base+'/user/offline/');
    await page.getByRole('heading',{name:'离线内容已就绪'}).waitFor({timeout:25000});
    assert.equal(await page.getByText('当前离线',{exact:false}).count()>0,true);
   }finally{await context.close()}
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
});
