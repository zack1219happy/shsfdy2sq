const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('../electron/static-server');

test('私信原文复制与撤回：普通消息事件不被表情菜单截断', async () => {
  const server = createServer(path.resolve(__dirname, '../out'));
  const port = await listen(server, 19526), base = 'http://localhost:' + port;
  let browser;
  try {
    browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROME || '/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});
    const context = await browser.newContext({viewport:{width:1200,height:900}});
    const uid='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002', conv='00000000-0000-4000-8000-000000000003';
    const me={id:uid,username:'mine',name:'我',student_id:'mock',role:'user',banned_until:null,aud:'authenticated'};
    const mk=(id,content,is_mine,age=0,recalled_at=null)=>({id,content,is_mine,sender_id:is_mine?uid:other,sender_username:is_mine?'mine':'friend',created_at:new Date(Date.now()-age).toISOString(),recalled_at});
    const messages=[mk('my-new','**我的新消息**',true),mk('friend','**对方原文**',false,1000),mk('my-old','旧消息',true,300000),mk('recalled','消息已撤回',true,400000,new Date().toISOString())];
    await context.addInitScript(({uid,me})=>{
      localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:me.username,studentId:'mock',name:me.name,role:'user',loginTime:new Date().toISOString()}));
      localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token',JSON.stringify({access_token:'fixture',refresh_token:'fixture',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:me}));
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__copied=value}}});
    },{uid,me});
    const recalls=[];
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin===base)return route.continue();
      if(url.pathname==='/auth/v1/user')return route.fulfill({json:me});
      const rpc=url.pathname.split('/rpc/')[1];
      if(!rpc)return route.abort();
      const payload=rpc==='get_current_session_state_v2'?[me]:rpc==='get_messages_page_v2'?messages:rpc==='get_conversations'?[{conversation_id:conv,other_user_id:other,other_username:'friend',other_name:'朋友',unread_count:0}]:rpc==='get_all_users'?[me,{id:other,username:'friend',name:'朋友'}]:rpc==='recall_message'?(recalls.push(route.request().postDataJSON().p_message_id),true):rpc==='get_unread_dm_count'?0:[];
      await route.fulfill({json:payload});
    });
    const page=await context.newPage();
    await page.goto(base+'/dm/?conv='+conv);
    const mine=page.getByText('我的新消息',{exact:true});
    await mine.waitFor({timeout:25000});
    await page.getByText('对方原文',{exact:true}).click({button:'right'});
    await page.getByRole('menuitem',{name:'复制原文',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.__copied),'**对方原文**');
    await page.getByText('旧消息',{exact:true}).click({button:'right'});
    assert.equal(await page.getByRole('menuitem',{name:'撤回',exact:true}).count(),0);
    await page.keyboard.press('Escape');
    await mine.click({button:'right'});
    await page.getByRole('menuitem',{name:'复制原文',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.__copied),'**我的新消息**');
    await mine.click({button:'right'});
    await page.getByRole('menuitem',{name:'撤回',exact:true}).click();
    await page.waitForFunction(()=>!document.body.innerText.includes('我的新消息'));
    assert.deepEqual(recalls,['my-new']);
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
