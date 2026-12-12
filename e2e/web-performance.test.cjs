const {test}=require('node:test')
const assert=require('node:assert/strict')
const {chromium}=require('@playwright/test')
const {createServer,listen}=require('../electron/static-server')
const path=require('node:path'),fs=require('node:fs'),z=require('node:zlib')
const perf=require('node:perf_hooks').performance
const uid='00000000-0000-4000-8000-000000000001'
const me={id:uid,username:'fixture',name:'测试',student_id:'mock',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-11T00:00:00Z'}
const basicWiki={slug:'fixture-wiki',title:'测试 Wiki',content:'测试正文 **加粗**',frontmatter:{},revision:1,updated_at:me.created_at,updated_by:uid}
test('Web performance: cold login, home and Wiki; real browser and isolated RPCs',async()=>{
 require('node:child_process').execFileSync(process.execPath,['build_scripts/prepare-wiki-discovery-edge.js','--node'],{cwd:path.resolve(__dirname,'..')})
 const {createHandler}=await import('../release/.wiki-discovery-edge/handler.mjs')
 const {createHash}=require('node:crypto')
 const server=createServer(path.resolve(__dirname,'../out')),port=await listen(server,19548),base='http://localhost:'+port
 let browser
 try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
  for(const [label,route,logged,selector] of [['login','/',false,'#auth-name'],['home','/',true,'h1'],['wiki','/wiki/page/?slug=fixture-wiki',true,'text=测试正文'],['rich','/wiki/page/?slug=fixture-wiki',true,'text=富文本标题'],['fallback','/',true,'h1'],['wiki-search','/wiki/search/',true,'input[type=search]'],['wiki-fallback','/wiki/page/?slug=fixture-wiki',true,'text=测试正文']]){
   const ctx=await browser.newContext({viewport:{width:390,height:844}})
   const wiki=label==='rich'?{...basicWiki,content:'## 富文本标题\n\n$$x^2$$\n\n~~~cpp\nint main() { return 0; }\n~~~\n\n![测试图片](_assets/fixture.webp)',frontmatter:{attributes:{公式:'$x^2$'}}}:basicWiki
   if(logged)await ctx.addInitScript(me=>{localStorage.setItem('wiki_session',JSON.stringify({userId:me.id,username:me.username,studentId:'mock',name:me.name,role:me.role,loginTime:new Date().toISOString()}));localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token',JSON.stringify({access_token:'fixture',refresh_token:'fixture',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:me}))},me)
   const corpus=[wiki,{...basicWiki,slug:'references',title:'引用页面',content:'参见 [[fixture-wiki]]'}]
   const handler=createHandler({readDelta:async(_auth,known)=>{
    const hashes=Object.fromEntries(corpus.map(d=>[d.slug,createHash('sha256').update(JSON.stringify(d)).digest('hex')]))
    return {hashes,documents:corpus.filter(d=>known[d.slug]!==hashes[d.slug]),registry:{version:1,students:[],teachers:[]}}
   }})
   const rpc={},assets=new Set(),auth={},errors=[]
   await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url())
    if(u.origin===base){if(/\.(js|css)$/.test(u.pathname))assets.add(u.pathname);return r.continue()}
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}})
    if(u.pathname==='/auth/v1/user'){auth.user=(auth.user||0)+1;await new Promise(r=>setTimeout(r,100));return r.fulfill({json:me})}
    if(u.pathname.endsWith('/functions/v1/wiki-discovery')){
      rpc['wiki-discovery']=(rpc['wiki-discovery']||0)+1
      await new Promise(r=>setTimeout(r,100))
      if(label==='wiki-fallback')return r.fulfill({status:503,json:{error:'temporary failure'}})
      const result=await handler(new Request(u,{method:'POST',headers:{authorization:r.request().headers().authorization||''},body:r.request().postData()}))
      return r.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()})
    }
    const n=u.pathname.split('/rpc/')[1];if(!n)return r.abort()
    rpc[n]=(rpc[n]||0)+1;let d=[]
    if(n.startsWith('get_current_session_state')||n==='get_all_users')d=[me]
    if(n==='get_wiki_page')d=[wiki]
    if(n==='get_all_wiki_pages'||n==='get_all_wiki_page_contents')d=corpus
    if(n.includes('unread'))d=0
    if(n==='get_home_overview'&&label!=='fallback')d={forum:[],plaza:[],following:[],announcement:''}
    if(n==='get_page_assets')d=[{filename:'fixture.webp',mime_type:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]
    await new Promise(r=>setTimeout(r,100))
    return r.fulfill({json:d})
   })
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message))
   const started=perf.now()
   await page.goto(base+route,{waitUntil:'domcontentloaded'})
   await page.locator(selector).first().waitFor({timeout:8000})
   const ready=Math.round(perf.now()-started)
   await page.waitForTimeout(900)
   if(label==='rich'){
    await page.locator('.wiki-body .katex').first().waitFor({timeout:8000})
    await page.locator('.wiki-body h2[id]').waitFor({timeout:8000})
    assert.ok(await page.locator('.wiki-body pre').count())
    await page.waitForFunction(()=>document.querySelector('.wiki-body img[alt="测试图片"]')?.src.startsWith('data:image/png'),{},{timeout:8000})
    assert.ok(await page.locator('.attribute-box .katex').count())
   }
   if(label==='wiki-search'){
    const input=page.getByRole('searchbox')
    await input.fill('fixture-wiki')
    await page.getByRole('heading',{name:'引用页面',exact:true}).waitFor({timeout:8000})
    assert.equal(rpc.get_all_wiki_page_contents,undefined)
   }
   if(label==='wiki'||label==='rich'){
    assert.equal(rpc['wiki-discovery'],1)
    assert.equal(rpc.get_all_wiki_page_contents,undefined)
   }
   if(label==='wiki-fallback')assert.equal(rpc.get_all_wiki_page_contents,1)
   const info=await page.evaluate(()=>({fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null}))
   let raw=0,gzip=0
   for(const a of assets){const p=path.join(__dirname,'../out',a);if(fs.existsSync(p)){const b=fs.readFileSync(p);raw+=b.length;gzip+=z.gzipSync(b).length}}
   console.log(JSON.stringify({label,ready,fcp:info.fcp,staticAssets:assets.size,raw,gzip,apiCalls:Object.values(rpc).reduce((a,b)=>a+b,0)+Object.values(auth).reduce((a,b)=>a+b,0),rpc,auth,errors}))
   assert.deepEqual(errors,[])
   if(label==='home'){assert.equal(rpc.get_home_overview,1);assert.equal(rpc.get_forum_posts,undefined);assert.equal(rpc.get_unread_count,1)}
   if(label==='fallback'){assert.equal(rpc.get_home_overview,1);assert.equal(rpc.get_forum_posts,1);assert.equal(rpc.get_agreement_page,1)}
   if(label==='wiki'){
    assert.equal(rpc.get_page_assets,undefined);assert.equal(rpc.get_all_users,1);assert.equal(rpc.get_all_wiki_pages,1)
    assert.equal(await page.locator('.cm-content').count(),0)
    await page.getByRole('button',{name:'撰写评论…'}).click()
    await page.locator('.cm-content').waitFor({timeout:8000})
    await page.locator('.cm-content').fill('评论草稿')
    assert.ok(await page.locator('.cm-content').innerText().then(t=>t.includes('评论草稿')))
   }
   await ctx.close()
  }
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
})
