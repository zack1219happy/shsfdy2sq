const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/sandbox-api.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup(online){
 const exports={},calls=[],navigator={onLine:online};
 vm.runInNewContext(code,{exports,navigator,require:name=>name==='./auth'?{getSession:()=>({userId:'reader',username:'test',name:'测试姓名',studentId:'private'})}:name==='./pinyin-init-db'?{getPinyinInitials:()=>'',loadPinyinInitialsFromDB:async()=>{}}:name==='./offline'?{isOfflineConnection:()=>!navigator.onLine,loadOffline:async()=>{},getOfflineState:()=>({snapshot:{pinyinInitials:[{name:'测试姓名',initials:'csxm'}]}})}:name==='./person-registry-source'?{getPersonRegistry:()=>({students:[],teachers:[]})}:name==='./supabase'?{supabase:{rpc:async(name,params)=>{calls.push({name,params});return {data:true,error:null}}}}:require(name)});
 return {api:exports.callSandboxApi,calls,navigator};
}
test('沙箱离线积分及云端存储写入均返回 OFFLINE，零网络调用',async()=>{
 const {api,calls}=setup(false);
 for(const [method,args] of [['sendPoints',[1,10,0]],['storage.setItem',['k','v']]])await assert.rejects(api('article',method,args,'reader'),e=>e.code==='OFFLINE');
 assert.equal(calls.length,0);
 const user=await api('article','getUserInfo',[],'reader');assert.equal(user.username,'test');assert.equal(user.userId,'reader');assert.equal(user.initials,'csxm');assert.equal(user.student_id,undefined);
});
test('联网写入使用固定文章 ID，禁止额外参数及账户切换后的调用',async()=>{
 const {api,calls}=setup(true);
 assert.equal(await api('article','storage.setItem',['k','v'],'reader'),true);
 assert.equal(calls[0].params.p_article_id,'article');
 await assert.rejects(api('article','storage.setItem',['k','v'],'other'),e=>e.code==='UNAUTHORIZED');
 await assert.rejects(api('article','sendPoints',[1,10,0,false,'different'],'reader'),e=>e.code==='INVALID_ARGUMENT');
 assert.equal(calls.length,1);
});
