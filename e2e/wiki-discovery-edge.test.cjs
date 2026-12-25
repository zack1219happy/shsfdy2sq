const {test}=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
for(const mode of ['legacy','conditional']) test(`deployed discovery bundle: ${mode} parser, revisions, deletions and revoked sessions`,async()=>{
 execFileSync(process.execPath,['build_scripts/prepare-wiki-discovery-edge.js','--node'],{cwd:root})
 const {createHandler}=await import('../release/.wiki-discovery-edge/handler.mjs')
 let docs=[
  {slug:'people/wz',title:'王子',content:'个人页面',frontmatter:{},revision:1,updated_at:'a'},
  {slug:'campus',title:'校园',content:'参见 [[people/wz]] 和 [stu:wz]。',frontmatter:{aliases:['学校']},revision:1,updated_at:'a'},
  {slug:'note',title:'记录',content:'参见 [[学校]]。',frontmatter:{},revision:1,updated_at:'a'},
  {slug:'literal',title:'纯文字',content:'~~~md\n[[学校]]\n[stu:wz]\n~~~',frontmatter:{},revision:1,updated_at:'a'}
 ]
 const registry={version:1,students:[{initials:'wz',name:'王子',pinyin:'wangzi',pinyinPrefix:'wang',pinyinRestInitials:'zi',hyphenForm:'wang-zi',oldSlug:'people/old-wz',newSlug:'people/wz'}],teachers:[]}
 const transfers=[], unchanged=[]
 const handler=createHandler({readDelta:async(auth,known,registryHash)=>{
  if(auth!=='Bearer valid')throw Object.assign(Error('revoked'),{status:401})
  const hashes=Object.fromEntries(docs.map(d=>[d.slug,createHash('sha256').update(JSON.stringify(d)).digest('hex')]))
  const documents=docs.filter(d=>known[d.slug]!==hashes[d.slug]).map(d=>structuredClone(d))
  transfers.push(documents.length)
  if(mode==='legacy')return {hashes,documents,registry:structuredClone(registry)}
  const nextRegistryHash=createHash('sha256').update(JSON.stringify(registry)).digest('hex')
  const hashPatch=Object.fromEntries(Object.entries(hashes).filter(([slug,hash])=>known[slug]!==hash))
  const removed=Object.keys(known).filter(slug=>!(slug in hashes))
  const equal=registryHash===nextRegistryHash
  if(equal&&!removed.length&&!documents.length){
   unchanged.push(true)
   return true
  }
  return {format:2,hashPatch,removed,documents,registryHash:nextRegistryHash,...(equal?{}:{registry:structuredClone(registry)})}
 }})
 const query=async(operation,value,auth='Bearer valid')=>handler(new Request('https://fixture.invalid',{method:'POST',headers:{authorization:auth},body:JSON.stringify({version:1,operation,value})}))
 const slugs=async(op,val)=>(await (await query(op,val)).json()).results.map(x=>x.slug)
 assert.deepEqual(await slugs('backlinks','people/wz'),['campus'])
 assert.deepEqual(await slugs('backlinks','campus'),['note'])
 assert.deepEqual(transfers,[4,0])
 if(mode==='conditional')assert.equal(unchanged.length,1)
 assert.ok((await slugs('search','wang-zi')).includes('campus'))
 docs=docs.map(d=>d.slug==='note'?{...d,revision:2,content:'没有引用'}:d)
 assert.deepEqual(await slugs('backlinks','campus'),[])
 assert.equal(transfers.at(-1),1)
 docs=docs.filter(d=>d.slug!=='campus')
 assert.deepEqual(await slugs('backlinks','people/wz'),[])
 assert.equal(transfers.at(-1),0)
 assert.equal((await query('search','王子','Bearer revoked')).status,401)
 assert.equal((await query('search','王子','')).status,401)
 assert.equal((await query('unknown','')).status,400)
})
