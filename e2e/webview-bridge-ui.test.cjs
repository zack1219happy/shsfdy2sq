const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {spawn}=require('node:child_process')
const {chromium}=require('@playwright/test')
test('Chromium through real embedded WebView backend and native bridge script',{skip:!process.env.COMMUNITY_WEBVIEW_TEST_BINARY},async()=>{
 const binary=process.env.COMMUNITY_WEBVIEW_TEST_BINARY
 assert.ok(binary,'Build Go test binary with go test -c and supply COMMUNITY_WEBVIEW_TEST_BINARY')
 const child=spawn(binary,['-test.run=^TestBrowserFixtureServer$'],{env:{...process.env,COMMUNITY_BROWSER_FIXTURE:'1'},stdio:['ignore','pipe','pipe']})
 let browser,ctx
 try{
  const info=await new Promise((resolve,reject)=>{
   let buffer=''
   const timer=setTimeout(()=>reject(Error('backend fixture startup timeout')),10000)
   child.stdout.on('data',chunk=>{buffer+=chunk.toString();const m=/BROWSER_FIXTURE ([^\n]+)/.exec(buffer);if(m){clearTimeout(timer);resolve(JSON.parse(m[1]))}})
   child.once('exit',code=>{clearTimeout(timer);reject(Error('backend fixture exited '+code+' '+buffer))})
  })
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
  ctx=await browser.newContext({viewport:{width:390,height:760}})
  await ctx.addInitScript({content:"Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});"+info.script})
  await ctx.route('**/*',r=>r.request().url().startsWith(info.origin)?r.continue():r.abort())
  const page=await ctx.newPage()
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(info.origin+'/wiki/page/?slug=old-fixture')
  await page.waitForURL(/slug=fixture-wiki/,{timeout:20000})
  await page.getByText('原生离线存储正文',{exact:true}).waitFor({timeout:20000})
  await page.waitForFunction(()=>{const i=document.querySelector('img[alt="测试图片"]');return i?.complete&&i.naturalWidth===1&&i.src.includes('/__offline_asset/')})
  const state=await page.evaluate(()=>window.electronAPI.offlineRead())
  assert.equal(state.snapshot.wiki[0].slug,'fixture-wiki')
  const unauthorized=await page.evaluate(async()=> (await fetch('/__community_bridge/offlineRead',{method:'POST',body:'null'})).status)
  assert.equal(unauthorized,403)
  await page.goto(info.origin+'/wiki/history/?slug=fixture-wiki')
  await page.getByRole('heading',{name:'版本历史',exact:true}).waitFor({timeout:20000})
  await page.getByText('暂无历史记录',{exact:true}).waitFor({timeout:20000})
  assert.equal(await page.getByRole('button',{name:'提交回退申请',exact:true}).count(),0)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))
  assert.deepEqual(errors,[])
 }finally{
  if(ctx)await ctx.close()
  if(browser)await browser.close()
  if(child.exitCode===null)child.kill()
 }
})
