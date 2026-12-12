const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('../electron/static-server');

test('公式纵向完整显示，长公式横向滚动，预览填满面板', async () => {
  const server = createServer(path.resolve(__dirname, '../out'));
  const port = await listen(server, 19525), base = 'http://localhost:' + port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROME || '/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',
      headless: true, args: ['--no-sandbox'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const uid = '00000000-0000-4000-8000-000000000001';
    const now = new Date().toISOString();
    const mathContent = [
      '公式排版测试',
      '',
      '## 第一节',
      '',
      '$$',
      '\\frac{\\displaystyle\\sum_{k=1}^n \\sqrt{\\frac{a_k}{b_k}}}{\\displaystyle\\prod_{i=1}^m \\left(1+\\frac{x_i^2}{y_i}\\right)}',
      '$$',
      '',
      '$$',
      '\\begin{aligned} A &= \\frac{1}{\\sqrt{1+x^2}} \\\\ B &= \\overbrace{\\frac{x}{y}+\\frac{y}{z}}^{\\text{sum}} \\\\ C &= \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix} \\end{aligned}',
      '$$',
      '',
      '$$',
      Array.from({length:64},(_,i)=>'x_{'+i+'}').join('+'),
      '$$',
      '',
      '## 第二节',
      '',
      '公式之后的正文',
      '',
      ...Array.from({length:24},(_,i)=>'正文段落 '+i+'\n'),
    ].join('\n');
    const snapshot = {version:1,syncedAt:now,users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[{id:uid,slug:'fullscreen-fixture',title:'编辑器测试',content:mathContent,author_id:uid,author_username:'测试用户',is_public:true,has_js:false,created_at:now,updated_at:now,category_id:'c',upvote_count:0,downvote_count:0,comment_count:0}],wiki:[],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[],benben:[],agreements:[]};
    await context.addInitScript(({snapshot,uid})=>{
      Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'测试用户',studentId:'mock',name:'测试',role:'user',loginTime:new Date().toISOString()}));
      window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})};
    },{snapshot,uid});
    await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
    const page=await context.newPage();
    await page.setViewportSize({width:1800,height:900});
    await page.goto(base+'/plaza/');
    await page.getByText('编辑器测试',{exact:true}).first().click();
    await page.waitForURL(/plaza\/post.*slug=fullscreen-fixture/);
    const originalHistoryLength=await page.evaluate(()=>history.length);
    const toc=page.locator('aside').filter({hasText:'目录'});
    const first=toc.getByRole('link',{name:'第一节',exact:true});
    const second=toc.getByRole('link',{name:'第二节',exact:true});
    await first.click();
    assert.equal(await page.evaluate(()=>history.length),originalHistoryLength);
    await second.click();
    await page.waitForFunction(()=>location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)))?.textContent.includes('第二节'));
    assert.equal(await page.evaluate(()=>history.length),originalHistoryLength);
    await page.getByTitle('返回',{exact:true}).click();
    await page.waitForURL(/\/plaza\/?$/);
    await page.getByText('编辑器测试',{exact:true}).first().click();
    await page.waitForURL(/plaza\/post.*slug=fullscreen-fixture/);
    async function checkMath(root, expectWide) {
      await root.locator('.katex-display').first().waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const geometry=await root.locator('.katex-display').evaluateAll(nodes=>nodes.map(el=>{
        const style=getComputedStyle(el);
        const rect=el.getBoundingClientRect();
        const inner=el.querySelector('.katex-html').getBoundingClientRect();
        return {overflowX:style.overflowX,overflowY:style.overflowY,clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,top:inner.top-rect.top,bottom:rect.bottom-inner.bottom};
      }));
      assert.equal(geometry.length,3,JSON.stringify(geometry));
      for(const g of geometry){
        assert.equal(g.overflowY,'hidden',JSON.stringify(g));
        assert.equal(g.overflowX,'auto',JSON.stringify(g));
        assert.ok(g.scrollHeight<=g.clientHeight+1,JSON.stringify(g));
        assert.ok(g.top>=-1 && g.bottom>=-1,JSON.stringify(g));
      }
      if(expectWide)assert.ok(geometry[2].scrollWidth>geometry[2].clientWidth+20,JSON.stringify(geometry));
      const last=root.locator('.katex-display').last();
      await last.evaluate(el=>el.scrollLeft=0);
      const left=await last.evaluate(el=>el.querySelector('.katex-html').getBoundingClientRect().left-el.getBoundingClientRect().left);
      assert.ok(left>=-1,String(left));
      await last.evaluate(el=>el.scrollLeft=el.scrollWidth);
      assert.ok(await last.evaluate(el=>el.scrollLeft)>0);
    }
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:800});
      await checkMath(page.locator('.wiki-body').filter({hasText:'公式排版测试'}).first(),true);
    }
    await page.setViewportSize({width:2400,height:1000});
    await page.getByTitle('编辑文章',{exact:true}).click({timeout:25000});
    await page.getByTitle('全屏',{exact:true}).click();
    const preview=page.locator('[class*="previewContent"]').filter({hasText:'公式排版测试'});
    await checkMath(preview,true);
    const lock = page.getByRole('button',{name:'停用滚动同步',exact:true});
    await lock.locator('svg[data-icon="lock"]').waitFor();
    await lock.click();
    const unlock = page.getByRole('button',{name:'启用滚动同步',exact:true});
    await unlock.locator('svg[data-icon="unlock"]').waitFor();
    assert.equal(await unlock.getAttribute('aria-pressed'),'false');
    await unlock.click();
    await lock.locator('svg[data-icon="lock"]').waitFor();
    assert.equal(await lock.getAttribute('aria-pressed'),'true');
    const wide=await preview.evaluate(el=>({width:el.clientWidth,available:el.parentElement.clientWidth,maxWidth:getComputedStyle(el).maxWidth}));
    assert.ok(wide.available>800 && Math.abs(wide.width-wide.available)<=1 && ['none','100%'].includes(wide.maxWidth),JSON.stringify(wide));
    for(const width of [390,320]){
      await page.setViewportSize({width,height:800});
      await checkMath(preview,true);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    }
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
