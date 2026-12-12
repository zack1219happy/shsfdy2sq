const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),Module=require('node:module'),ts=require('typescript'),path=require('node:path')
const file=path.resolve(__dirname,'../src/lib/plaza-routes.ts')
const m=new Module(file,module)
m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,file)
const {plazaArticleHref,plazaCollectionHref}=m.exports
test('文章和集锦统一链接：保留完整标识及特殊字符',()=>{
 const slug='题解 & # / ?',prefix='专题 + & #',authorId='author'
 const url=new URL(plazaArticleHref(slug,{authorId,prefix}),'https://example.test')
 assert.equal(url.pathname,'/plaza/post')
 assert.deepEqual(Object.fromEntries(url.searchParams),{slug,from:'collection',collection_author_id:authorId,collection_prefix:prefix})
 assert.deepEqual(Object.fromEntries(new URL(plazaArticleHref(slug),'https://example.test').searchParams),{slug})
 assert.deepEqual(Object.fromEntries(new URL(plazaCollectionHref(authorId,prefix),'https://example.test').searchParams),{author_id:authorId,prefix})
 assert.equal(plazaCollectionHref('',prefix),'/plaza')
})
