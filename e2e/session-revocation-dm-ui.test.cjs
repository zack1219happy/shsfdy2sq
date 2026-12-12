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
async function client(browser,base,handler,token='fixture'){
 const context=await browser.newContext({viewport:{width:1200,height:900}})
 context.setDefaultTimeout(8000)
 await context.addInitScript(({me,token,storageKey})=>{
  if(localStorage.getItem('test-seeded'))return
  localStorage.setItem('test-seeded','yes')
  localStorage.setItem('wiki_session',JSON.stringify({userId:me.id,username:me.username,studentId:'mock',name:me.name,role:'user',loginTime:new Date().toISOString()}))
  localStorage.setItem(storageKey,JSON.stringify({access_token:token,refresh_token:token,token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:me}))
 },{me,token,storageKey})
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url())
  if(u.origin===base)return r.continue()
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}})
  if(u.pathname==='/auth/v1/user')return r.fulfill({json:me})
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
 pa.on('dialog',d=>d.accept())
 await pb.clock.install()
 for(const p of [pa,pb,pc]){await p.goto(base+'/user/');await p.getByRole('heading',{name:'账号设置'}).waitFor(wait)}
 // Inactive device retains its storage when closed.
 await pc.close()
 await pa.getByRole('button',{name:'从所有设备退出登录',exact:true}).click()
 await pa.getByRole('alert').filter({hasText:'temporary network error'}).waitFor(wait)
 assert.ok(await pa.evaluate(k=>localStorage.getItem(k),storageKey))
 failed=false
 await pa.getByRole('button',{name:'从所有设备退出登录',exact:true}).click()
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
 const sent=[]
 const old={id:'old',sender_id:other,sender_username:'friend',content:'**末尾测试**',created_at:new Date().toISOString(),recalled_at:null,is_mine:false}
 const ctx=await client(browser,base,async(u,r)=>{
  const n=u.pathname.split('/rpc/')[1]
  if(n==='get_current_session_state_v2')return [me]
  if(n==='get_all_users')return [me,{id:other,username:'friend',name:'朋友'}]
  if(n==='get_conversations')return [{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]
  if(n==='get_messages_page')return [old,...sent]
  if(n==='send_message'){const body=r.request().postDataJSON(),id='sent-'+(sent.length+1);sent.push({id,sender_id:uid,sender_username:'mine',content:body.p_content,created_at:new Date().toISOString(),recalled_at:null,is_mine:true});return id}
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
 await editor.press('Control+Enter')
 await page.waitForFunction(()=>window.__editor===document.querySelector('.cm-content')&&document.activeElement===window.__editor&&window.__editor.querySelector('.cm-placeholder')!==null)
 await page.getByText('第一条',{exact:true}).waitFor(wait)
 await editor.fill('第二条')
 await editor.press('Control+Enter')
 await page.locator('p').filter({hasText:'第二条'}).waitFor(wait)
 await page.waitForFunction(()=>document.activeElement===window.__editor&&window.__editor.querySelector('.cm-placeholder')!==null)
 assert.deepEqual(sent.map(m=>m.content),['第一条','第二条'])
 await ctx.close()
}))
