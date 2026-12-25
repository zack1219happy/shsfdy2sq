const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
function client({offline=false,error=null}={}){
 const f=path.resolve(__dirname,'../src/lib/wiki-discovery-client.ts')
 const compiled=ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 const module={exports:{}}
 let server=0,local=0
 const shim=p=>{
   if(p==='./network-policy')return{COMMUNITY_REQUEST_TIMEOUT_MS:500}
   if(p==='./supabase'){
    const invoke=async()=>{
     server++
     return error?{error}:{data:{version:1,results:[{slug:'server',title:'标题',snippet:'词',score:1}],pageCount:3}}
    }
    return {supabase:{functions:{invoke}}}
   }
   if(p==='./offline')return{isOfflineConnection:()=>offline}
   if(p==='./wiki-index')return{fetchWikiPageIndex:async()=>{local++;return [{slug:'local'}]}}
   if(p==='./person-registry-source')return{loadPersonRegistry:async()=>({})}
   if(p==='./wiki-discovery')return{findWikiBacklinks:(_,pages)=>pages,searchWikiPages:(_,pages)=>pages}
   throw new Error('unexpected import '+p)
 }
 Function('require','module','exports',compiled)(shim,module,module.exports)
 return {...module.exports, counts:()=>[server,local]}
}
test('Wiki uses server results online and never downloads the corpus after service errors',async()=>{
 const ok=client()
 assert.equal((await ok.searchWiki('词')).results[0].slug,'server')
 assert.deepEqual(ok.counts(),[1,0])
 for(const status of [401,404,503]){
   const down=client({error:{context:{status}}})
   await assert.rejects(()=>down.searchWiki('词'))
   await assert.rejects(()=>down.fetchWikiBacklinks('页'))
   assert.deepEqual(down.counts(),[2,0])
 }
})
test('Wiki search uses local index without contacting the server offline',async()=>{
 const disconnected=client({offline:true})
 assert.equal((await disconnected.searchWiki('词')).results[0].slug,'local')
 assert.deepEqual(disconnected.counts(),[0,1])
})
