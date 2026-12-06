const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/form-validation.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exportsObj={};vm.runInNewContext(code,{exports:exportsObj});
const {textError,integerError}=exportsObj;
test('最终文本校验：空值、超长、Unicode、可选空值',()=>{
 assert.ok(textError('',100,'标题'));
 assert.ok(textError('字'.repeat(101),100,'标题'));
 assert.equal(textError('字'.repeat(100),100,'标题'),'');
 assert.equal(textError('😀'.repeat(5),5,'标签'),'');
 assert.equal(textError('',60,'签名',false),'');
 assert.ok(textError(' '.repeat(201),200,'图片描述',false,false));
});
test('最终数字校验：保留编辑中间态并拒绝非法值',()=>{
 for(const raw of ['', '-', '1.5','1e2','-1','1001','abc','Infinity','9007199254740993']) assert.ok(integerError(raw,0,1000),raw);
 for(const raw of ['0','1','1000','001']) assert.equal(integerError(raw,0,1000),'',raw);
 assert.equal(integerError('',0,2147483647,false),'');
 assert.ok(integerError('1.5',0,2147483647,false));
 assert.ok(integerError('2147483648',0));
});
