const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('../electron/static-server');

test('文章编辑器全屏覆盖视口，恢复原尺寸且保留草稿（宽屏与窄屏）', async () => {
  const server = createServer(path.resolve(__dirname, '../out'));
  const port = await listen(server, 19524), base = 'http://localhost:' + port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROME || '/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',
      headless: true, args: ['--no-sandbox'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const uid = '00000000-0000-4000-8000-000000000001';
    const now = new Date().toISOString();
    const snapshot = {version:1,syncedAt:now,users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[{id:uid,slug:'fullscreen-fixture',title:'编辑器测试',content:'原始正文',author_id:uid,author_username:'测试用户',is_public:true,has_js:false,created_at:now,updated_at:now,category_id:'c',upvote_count:0,downvote_count:0,comment_count:0}],wiki:[],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[],benben:[],agreements:[]};
    await context.addInitScript(({snapshot,uid})=>{
      Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'测试用户',studentId:'mock',name:'测试',role:'user',loginTime:new Date().toISOString()}));
      window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})};
    },{snapshot,uid});
    await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
    const page=await context.newPage();
    await page.goto(base+'/plaza/post/?slug=fullscreen-fixture');
    await page.getByTitle('编辑文章',{exact:true}).click({timeout:25000});
    const content=page.locator('.cm-content');
    await content.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('尚未保存的草稿');
    await page.waitForFunction(()=>document.querySelector('.cm-content')?.innerText==='尚未保存的草稿');
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:700});
      await page.getByTitle('全屏',{exact:true}).click();
      const full=page.locator('[data-editor-fullscreen="true"]');
      await full.waitFor();
      const size=await full.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight,topmost:el.contains(document.elementFromPoint(innerWidth-5,innerHeight-5))};
      });
      assert.ok(Math.abs(size.x)<=1 && Math.abs(size.y)<=1 && Math.abs(size.w-size.vw)<=1 && Math.abs(size.h-size.vh)<=1 && size.topmost,JSON.stringify(size));
      assert.equal(await content.innerText(),'尚未保存的草稿');
      await page.getByTitle('取消全屏',{exact:true}).click();
      assert.equal(await full.count(),0);
      assert.equal(await content.innerText(),'尚未保存的草稿');
      const restored=await content.evaluate(el=>el.closest('[class*="editorNoBorder"]')?.getBoundingClientRect().height);
      assert.equal(restored,420);
    }
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
