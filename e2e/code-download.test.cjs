const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {createServer,listen}=require('../electron/static-server');
const uid='00000000-0000-4000-8000-000000000001';
const chrome=()=>chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']});

test('isolated sandbox supports local Blob Workers without opening network or parent access',async()=>{
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/sandbox-document.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};vm.runInNewContext(code,{exports});
 const browser=await chrome();
 try{
  const page=await browser.newPage();
  await page.setContent('<iframe sandbox="allow-scripts"></iframe>');
  const source='<div id="result">pending</div><script>const w=new Worker(URL.createObjectURL(new Blob(["onmessage=async()=>{let blocked=false;try{await fetch(\'https://example.invalid/\')}catch{blocked=true}postMessage(blocked)}"],{type:"text/javascript"})));w.onmessage=e=>{let isolated=false;try{parent.document.body}catch{isolated=true}document.querySelector("#result").textContent=[e.data,isolated].join("|")};w.postMessage(1)</script>';
  await page.locator('iframe').evaluate((f,s)=>{f.srcdoc=s},exports.buildSandboxDocument(source,'test'));
  await page.frameLocator('iframe').getByText('true|true',{exact:true}).waitFor({timeout:10000});
 }finally{await browser.close()}
});

test('all Markdown code types download exact source with a random filename and known extension',async()=>{
 const server=createServer(path.resolve(__dirname,'../out'));
 const port=await listen(server,19524),base='http://localhost:'+port;
 const browser=await chrome();
 try{
  const context=await browser.newContext({acceptDownloads:true});
  const source='print("中文 < & >")\n';
  const cases=[
   {markdown:'```python\n'+source+'```',ext:'.py',source},
   {markdown:'```typescript\nconst x = 1;\n```',ext:'.ts',source:'const x = 1;\n'},
   {markdown:'```unknownlang\nunknown\n```',ext:'',source:'unknown\n'},
   {markdown:'    indented\n',ext:'',source:'indented\n'},
   {markdown:'<pre><code class="language-json">{"a":1}</code></pre>',ext:'.json',source:'{"a":1}'},
   {markdown:'```sandbox\n<div>源码</div>\n```',ext:'.html',source:'<div>源码</div>\n'}
  ];
  const content=cases.map(c=>c.markdown).join('\n\n');
  const snapshot={version:1,syncedAt:new Date().toISOString(),users:[{id:uid,username:'测试用户'}],profiles:[],posts:[],articles:[],wiki:[{slug:'download-fixture',title:'下载测试页',content,frontmatter:{},revision:1,updated_at:new Date().toISOString()}],wishes:[],comments:[],categories:[],tags:[],collections:[],emojiLibraries:[],wikiAssets:[]};
  await context.addInitScript(({snapshot,uid})=>{
   Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
   localStorage.setItem('wiki_session',JSON.stringify({userId:uid,username:'测试用户',studentId:'mock',name:'测试',role:'user',loginTime:new Date().toISOString()}));
   window.electronAPI={isElectron:true,offlineRead:async()=>({enabled:true,snapshot}),offlineAssetsRead:async()=>({entries:[],total:0,skipped:0})};
  },{snapshot,uid});
  await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(base+'/wiki/page/?slug=download-fixture');
  const buttons=page.getByRole('button',{name:'下载代码',exact:true});
  await buttons.first().waitFor({timeout:25000});
  await page.waitForFunction(n=>document.querySelectorAll('[data-code-download-btn]').length===n,cases.length);
  assert.equal(await buttons.count(),cases.length);
  const filenames=new Set();
  for(let i=0;i<cases.length;i++){
   const c=cases[i];
   const [d]=await Promise.all([page.waitForEvent('download'),buttons.nth(i).click()]);
   const name=d.suggestedFilename();
   assert.match(name,new RegExp('^script_[0-9a-f]{8}'+c.ext.replace('.','\\.')+'$'));
   assert.equal(fs.readFileSync(await d.path(),'utf8'),c.source);
   filenames.add(name);
  }
  assert.equal(filenames.size,cases.length);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
});
