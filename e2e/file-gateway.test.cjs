const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const uid='00000000-0000-4000-8000-000000000001';
const fid='00000000-0000-4000-8000-000000000002';
const token='00000000-0000-4000-8000-000000000003';
const storagePath=uid+'/'+fid+'/file';
const base='https://example.test';
const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../supabase/functions/file-gateway/index.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup({registrationFails=false}={}){
 let handler,slot;const calls=[];
 const storage={
  createSignedUploadUrl:async p=>{calls.push(['prepare',p]);return {data:{token:'upload-token'}}},
  info:async p=>{calls.push(['info',p]);return {data:{size:7,contentType:'text/plain'}}},
  createSignedUrl:async (p,ttl,options)=>{calls.push(['download',p,ttl,options.download]);return {data:{signedUrl:base+'/storage/signed-test'}}},
  remove:async p=>{calls.push(['remove',p]);return {error:null}}
 };
 const admin={storage:{from:()=>storage},rpc:async(name,args)=>{calls.push([name,args]);if(name==='record_file_upload')return {error:null};if(registrationFails)return {error:{message:'response lost'}};slot={storage_path:args.p_storage_path,original_name:args.p_original_name,status:'active',expires_at:null};return {data:[{share_token:token,expires_at:null}]}},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:slot})})})})};
 const createClient=(_url,key)=>key==='admin'?admin:{auth:{getUser:async t=>({data:{user:t==='test-session'?{id:uid}:null}})}};
 vm.runInNewContext(code,{exports:{},require:()=>({createClient}),Deno:{env:{get:k=>k==='SUPABASE_URL'?base:k==='SUPABASE_SERVICE_ROLE_KEY'?'admin':'anon'},serve:fn=>{handler=fn}},crypto:{randomUUID:()=>fid},Request,Response,URL,Date,console});
 const post=(body,auth=true)=>handler(new Request(base+'/functions/v1/file-gateway',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{authorization:'Bearer test-session'}:{})},body:JSON.stringify(body)}));
 return {post,handler,calls};
}
test('文件网关：上传授权、Storage info 登记及下载重定向',async()=>{
 const {post,handler,calls}=setup();
 const filename='【4K镜面】测试 视频♡🎵.mp4';
 const p=await post({action:'prepare',originalName:filename});
 assert.equal(p.status,200);assert.equal((await p.json()).storagePath,storagePath);
 const f=await post({action:'finalize',fileId:fid,storagePath,originalName:filename});
 assert.equal(f.status,200);assert.equal((await f.json()).shareToken,token);
 assert.equal(calls[0][0],'record_file_upload');assert.equal(calls[1][0],'prepare');assert.equal(calls[2][0],'info');assert.equal(calls[3][1].p_size_bytes,7);assert.equal(calls[3][1].p_original_name,filename);
 const d=await handler(new Request(base+'/functions/v1/file-gateway/download/'+token));
 assert.equal(d.status,302);assert.equal(d.headers.get('location'),base+'/storage/signed-test');assert.equal(calls[4][3],filename);
});
test('文件网关：未登录与其他用户路径拒绝',async()=>{
 const {post,calls}=setup();
 assert.equal((await post({action:'prepare'},false)).status,401);
 assert.equal((await post({action:'finalize',fileId:fid,storagePath:'other/'+fid+'/test.txt'})).status,403);
 assert.equal(calls.length,0);
});

test('登记返回错误时不删除可能已经成功登记的文件',async()=>{
 const {post,calls}=setup({registrationFails:true});
 const r=await post({action:'finalize',fileId:fid,storagePath,originalName:'test.txt'});
 assert.equal(r.status,500);
 assert.equal(calls.some(c=>c[0]==='remove'),false);
});
