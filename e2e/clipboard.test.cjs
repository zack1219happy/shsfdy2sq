const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),ts=require('typescript'),path=require('node:path')
const {chromium}=require('@playwright/test')
test('剪贴板兼容路径保持原文、选区与焦点，失败不伪报成功',async()=>{
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME||'/home/irade/.cache/ms-playwright/chromium-1228/chrome-linux/chrome',headless:true,args:['--no-sandbox']})
 try{
  const page=await browser.newPage()
  await page.setContent('<textarea id="draft">编辑中的正文</textarea>')
  const source=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/clipboard.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  await page.evaluate(source=>{
   const exports={};new Function('exports',source)(exports);window.copyText=exports.copyText
  },source)
  const result=await page.evaluate(async()=>{
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined})
   const draft=document.querySelector('#draft')
   draft.focus();draft.setSelectionRange(1,3)
   let copied
   document.execCommand=command=>{if(command!=='copy')return false;copied=document.activeElement.value;return true}
   await window.copyText('第一行\n第二行 **Markdown**')
   const restored=document.activeElement===draft&&draft.selectionStart===1&&draft.selectionEnd===3
   document.execCommand=()=>false
   let rejected=false;try{await window.copyText('failure')}catch{rejected=true}
   return {copied,restored,rejected,fields:document.querySelectorAll('textarea').length,focused:document.activeElement===draft}
  })
  assert.deepEqual(result,{copied:'第一行\n第二行 **Markdown**',restored:true,rejected:true,fields:1,focused:true})
 }finally{await browser.close()}
})
