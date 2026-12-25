const {test} = require('node:test')
const assert = require('node:assert/strict')
const {deltaSections, rowManifest, parseRowProbe, mergeRowDelta} = require('../src/lib/offline-delta.ts')
const {createHash}=require('node:crypto')
const fingerprint=row=>createHash('sha256').update(JSON.stringify(row)).digest('hex')
const h = n => n.toString(16).padStart(64,'0')
const hashes = Object.fromEntries(deltaSections.map(k => [k,h(70)]))
const syncedAt = '2026-12-20T08:00:00Z'
const record = (id,content) => ({id,content})
const rows = [record('one','old'),record('remove','remove'),record('three','reuse')]
const response = (hashes,sections={},patches={}) => ({t:Date.parse(syncedAt)/1000,h:hashes,s:sections,p:patches})
const initial = response(hashes,Object.fromEntries(deltaSections.filter(k=>k!=='posts').map(k=>[k,[]])),
  {posts:[3,...rows.map(r=>JSON.stringify(r))]})
const after = response({posts:h(72)}, {}, {posts:[3,
  JSON.stringify(record('added','new')),[2,1],JSON.stringify(record('one','updated')),
]})
test('insert, edit, delete and reorder are lossless; only changed rows are returned',async()=>{
  const before=await mergeRowDelta(null,{},initial)
  assert.deepEqual(rowManifest(before),{posts:rows.map(fingerprint)})
  const {changed}=parseRowProbe({t:1797753600,c:['posts']})
  assert.deepEqual(rowManifest(before,changed),{posts:rows.map(fingerprint)})
  assert.deepEqual(rowManifest(before,new Set()),{})
  const next=await mergeRowDelta(before,hashes,after)
  assert.deepEqual(next.posts,[record('added','new'),rows[2],record('one','updated')])
  assert.equal(next.posts[1],before.posts[2])
  assert.deepEqual(before.posts,rows)
  assert.deepEqual(next.syncRows.posts,next.posts.map(fingerprint))
  const noop=await mergeRowDelta(next,next.syncHashes,response({}))
  assert.equal(noop.posts,next.posts)
  assert.deepEqual(noop.syncRows,next.syncRows)
})
test('cache loss or broken instructions never silently remove rows',async()=>{
  const before=await mergeRowDelta(null,{},initial)
  assert.deepEqual(rowManifest({...before,posts:[]}),{})
  await assert.rejects(()=>mergeRowDelta({...before,posts:[]},hashes,after),/无法重建/)
  await assert.rejects(()=>mergeRowDelta(before,hashes,response({posts:h(72)}, {}, {posts:[2,[2,1]]})),/不完整/)
  await assert.rejects(()=>mergeRowDelta(before,hashes,response({posts:h(72)}, {}, {posts:[1,[3,1]]})),/无法重建/)
  await assert.rejects(()=>mergeRowDelta(before,hashes,response({posts:h(72)})),/不完整/)
})
