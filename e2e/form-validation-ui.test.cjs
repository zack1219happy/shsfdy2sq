const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('@playwright/test');
const path=require('node:path');
const {createServer,listen}=require('../electron/static-server');
const uid='00000000-0000-4000-8000-000000000001';
test('Chromium：标题超长不截断、积分框可清空且非法输入不可提交',async()=>{
 const server=createServer(path.resolve(__dirname,'../out'));
 const port=await listen(server,19524),base='http://localhost:'+port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const article={id:uid,slug:'validation-test',title:'测试文章',content:'正文',author_id:uid,author_username:'测试用户',is_public:true,has_js:false,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),category_id:'c',upvote_count:0,downvote_count:0,comment_count:0};
  const snapshot={version:1,syncedAt:new Date().toISOString(),users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[article],wiki:[],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[]};
  await context.addInitScript(({snapshot,uid})=>{
   if(window!==window.top)return;
   Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
   localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'测试用户',studentId:'mock',name:'测试',role:'super_admin',loginTime:new Date().toISOString()}));
   window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})};
  },{snapshot,uid});
  await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(base+'/forum/new/');
  const title=page.getByPlaceholder('帖子标题');
  await title.waitFor({timeout:25000});
  const body=page.locator('.cm-content').first();
  await body.waitFor({timeout:25000});
  const submit=page.getByRole('button',{name:'发布帖子'});
  const editor=page.locator('[data-field-invalid]').first();
  assert.equal(await title.getAttribute('aria-invalid'),'false');
  assert.equal(await editor.getAttribute('data-field-invalid'),'false');
  assert.equal(await page.locator('.field-validation-error').count(),0);
  await title.click();
  assert.equal(await title.getAttribute('aria-invalid'),'true');
  assert.equal(await editor.getAttribute('data-field-invalid'),'false');
  const over='字'.repeat(101);await title.fill(over);
  assert.equal(await title.inputValue(),over);assert.equal(await title.getAttribute('aria-invalid'),'true');
  assert.equal(await submit.isEnabled(),true);
  await submit.click();
  assert.equal(await editor.getAttribute('data-field-invalid'),'true');
  assert.ok(await page.getByText('请输入正文').isVisible());
  await title.fill('合法标题');assert.equal(await title.getAttribute('aria-invalid'),'false');
  await body.fill('正文');assert.equal(await editor.getAttribute('data-field-invalid'),'false');
  assert.equal(await submit.isEnabled(),true);
  await page.goto(base+'/plaza/post/?slug=validation-test');
  await page.getByTitle('奖励积分',{exact:true}).click({timeout:25000});
  const amount=page.locator('input[inputmode="numeric"]');
  const confirm=page.getByRole('button',{name:'确认奖励 30 分'});
  assert.equal(await amount.getAttribute('aria-invalid'),'false');
  assert.equal(await page.locator('.field-validation-error').count(),0);
  for(const raw of ['', '1000','1.5','-1','abc']){
   await amount.fill(raw);assert.equal(await amount.inputValue(),raw);assert.equal(await amount.getAttribute('aria-invalid'),'true');assert.equal(await confirm.isEnabled(),true);
  }
  await amount.fill('25');assert.equal(await amount.getAttribute('aria-invalid'),'false');assert.equal(await page.getByRole('button',{name:'确认奖励 25 分'}).isEnabled(),true);
 }finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
