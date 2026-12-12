const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file)
const {draftStorageKey,readStoredDraft}=require('../src/lib/draft-storage.ts')
const {listSandboxSources,sandboxReplacement}=require('../src/lib/sandbox-source.ts')
test('draft owner and target are independent, legacy unowned draft not read',()=>{
 const a=draftStorageKey('account-a','forum:new'),b=draftStorageKey('account-b','forum:new'),c=draftStorageKey('account-a','wiki:new')
 assert.notEqual(a,b);assert.notEqual(a,c);assert.equal(draftStorageKey(null,'forum:new'),null)
 const map=new Map([[a,JSON.stringify({data:{title:'A'}})],['wiki_draft_forum:new',JSON.stringify({data:'legacy'})]])
 const storage={getItem:key=>map.get(key)??null}
 assert.deepEqual(readStoredDraft(storage,a),{title:'A'});assert.equal(readStoredDraft(storage,b),null);assert.equal(readStoredDraft(storage,c),null);assert.equal(readStoredDraft(storage,null),null)
 map.set(a,'broken');assert.equal(readStoredDraft(storage,a),null)
})
test('multiple sandbox sources and non-sandbox fences; replace selected block only',()=>{
 const t=String.fromCharCode(96)
 const a=t.repeat(3)+'sandbox\n<div>first</div>\n'+t.repeat(3)
 const b='~~~sandbox\n<div>second</div>\n~~~'
 const fake=t.repeat(4)+'markdown\n'+a+'\n'+t.repeat(4)
 const doc=['before',a,fake,b,'after'].join('\n\n')
 const blocks=listSandboxSources(doc);assert.equal(blocks.length,2);assert.equal(blocks[0].source,'<div>first</div>\n')
 const second=blocks[1],replacement='<script>let x=1</script>\n~~~\n'
 const updated=doc.slice(0,second.from)+sandboxReplacement(second,replacement)+doc.slice(second.to)
 assert.equal(updated.slice(0,second.from),doc.slice(0,second.from));assert.ok(updated.endsWith('\n\nafter'))
 const parsed=listSandboxSources(updated);assert.equal(parsed.length,2);assert.equal(parsed[1].source,replacement);assert.equal(parsed[0].source,blocks[0].source)
})
test('unterminated and nested fences are not accidentally selected',()=>{
 const t=String.fromCharCode(96).repeat(3)
 assert.equal(listSandboxSources(t+'sandbox\n<div>unfinished</div>').length,0)
 assert.equal(listSandboxSources('> '+t+'sandbox\n> html\n> '+t).length,0)
})
