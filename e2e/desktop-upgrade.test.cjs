const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os')
const {chromium}=require('@playwright/test')
const {createServer,listen}=require('../electron/static-server')
const {initializeDirectory,preparePortableData}=require('../electron/portable-data')
const {createOfflineStore}=require('../electron/offline-store')
const uid='00000000-0000-4000-8000-000000000001',now=new Date().toISOString()
const user={id:uid,username:'upgrade',name:'升级测试',student_id:'fixture',role:'user',banned_until:null,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:now}
const authKey='sb-iiiyoafpzfqxpaqheojg-auth-token'
const legacyKey='wiki_draft_forum_new',newKey='community_draft_v2:'+uid+':forum_new'
const token=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url'),'fixture'].join('.')
const sections=['users','profiles','posts','articles','wiki','wishes','comments','categories','tags','benben','agreements','emojiLibraries','wikiAssets','collections','wikiVersions']
const snapshot={version:1,syncedAt:now,...Object.fromEntries(sections.map(k=>[k,[]]))}
snapshot.wiki=[{slug:'upgrade-fixture',title:'原有离线页面',content:'保留的正文',frontmatter:{},revision:1,updated_at:now}]
const wait={timeout:20000}

test('旧版持久 Chromium 数据目录升级：保留登录、旧草稿原始数据和离线快照，账号草稿独立',async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'community-upgrade-'))
 const oldDir=path.join(tmp,'old-profile'),newDir=path.join(tmp,'portable','data')
 let ctx,server
 try{
  // Use the actual old static export when supplied, not a copy of the current application.
  const oldStatic=process.env.COMMUNITY_OLD_STATIC_DIR
  server=createServer(oldStatic||path.resolve(__dirname,'../out'))
  const port=await listen(server,19559),base='http://localhost:'+port
  async function open(profile,seed){
   const c=await chromium.launchPersistentContext(path.dirname(profile),{executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox','--profile-directory='+path.basename(profile)]})
   if(seed)await c.addInitScript(({uid,user,now,token,authKey})=>{
    if(localStorage.getItem('upgrade-seeded'))return
    localStorage.setItem('upgrade-seeded','1')
    localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:user.username,name:user.name,studentId:user.student_id,role:user.role,loginTime:now}))
    localStorage.setItem(authKey,JSON.stringify({access_token:token,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user}))
   },{uid,user,now,token,authKey})
   await c.route('**/*',async r=>{
    const u=new URL(r.request().url())
    if(u.origin===base)return r.continue()
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}})
    if(u.pathname==='/auth/v1/user')return r.fulfill({json:user})
    const n=u.pathname.split('/rpc/')[1]
    if(n==='get_current_session_state_v2'||n==='get_current_session_state'||n==='get_all_users')return r.fulfill({json:[user]})
    if(n)return r.fulfill({json:[]})
    return r.abort()
   })
   return c
  }
  ctx=await open(oldDir,true)
  let page=ctx.pages()[0]||await ctx.newPage()
  await page.goto(base+'/forum/new/')
  await page.getByPlaceholder('帖子标题').waitFor(wait)
  // The old release format has no account identity. Preserve it without assigning ownership.
  const oldDraft={data:{title:'旧版未发布标题',content:'旧版未发布正文'},savedAt:now}
  await page.evaluate(({legacyKey,oldDraft})=>localStorage.setItem(legacyKey,JSON.stringify(oldDraft)),{legacyKey,oldDraft})
  await ctx.close();ctx=null
  // Copy the real Chromium LevelDB profile using production migration code.
  assert.ok((await fs.readdir(oldDir)).includes('Local Storage'))
  await createOfflineStore(oldDir).setEnabled(true)
  await createOfflineStore(oldDir).save(snapshot)
  await fs.mkdir(path.dirname(newDir),{recursive:true})
  assert.equal(await initializeDirectory(newDir,oldDir),true)
  assert.deepEqual(await createOfflineStore(newDir).read(),{enabled:true,snapshot})
  assert.deepEqual(await fs.readFile(path.join(oldDir,'offline-public-v1.json')),await fs.readFile(path.join(newDir,'offline-public-v1.json')))
  const profile={userData:oldDir,sessionData:oldDir,temp:tmp}
  const plan=preparePortableData({getPath:n=>profile[n],setPath:(n,v)=>{profile[n]=v}},{platform:'win32',env:{PORTABLE_EXECUTABLE_DIR:path.dirname(newDir)},argv:[]})
  assert.equal(plan.setup,false);assert.equal(profile.userData,newDir)
  await new Promise(r=>server.close(r));server=createServer(path.resolve(__dirname,'../out'))
  await listen(server,port,1)
  ctx=await open(newDir,false);page=ctx.pages()[0]||await ctx.newPage()
  await page.goto(base+'/forum/new/')
  await page.getByPlaceholder('帖子标题').waitFor(wait)
  assert.equal(await page.locator('#auth-name').count(),0)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('wiki_session')).userId),uid)
  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).access_token,authKey),token)
  assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),legacyKey),oldDraft)
  assert.equal(await page.getByPlaceholder('帖子标题').inputValue(),'')
  await page.getByPlaceholder('帖子标题').fill('升级后新草稿')
  await page.locator('.cm-content').first().fill('升级后正文')
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'null')?.data?.content==='升级后正文',newKey)
  await ctx.close();ctx=null
  ctx=await open(newDir,false);page=ctx.pages()[0]||await ctx.newPage()
  await page.goto(base+'/forum/new/')
  await page.getByPlaceholder('帖子标题').waitFor(wait)
  assert.equal(await page.getByPlaceholder('帖子标题').inputValue(),'升级后新草稿')
  assert.equal(await page.locator('.cm-content').first().innerText(),'升级后正文')
  assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),legacyKey),oldDraft)
 }finally{
  if(ctx)await ctx.close()
  if(server?.listening)await new Promise(r=>server.close(r))
  await fs.rm(tmp,{recursive:true,force:true})
 }
})
