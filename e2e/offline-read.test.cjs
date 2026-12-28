const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const compile = file => ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/'+file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const source=compile('offline.ts');
const networkPolicy={}; vm.runInNewContext(compile('network-policy.ts'),{exports:networkPolicy});
const resources={};
const wikiFrontmatter={}; vm.runInNewContext(compile('wiki-frontmatter.ts'),{exports:wikiFrontmatter});
const searchableContent={};
vm.runInNewContext(compile('searchable-content.ts'),{exports:searchableContent,require:name=>name==='./constants'?{SUPABASE_URL:'https://iiiyoafpzfqxpaqheojg.supabase.co'}:require(name),URL});
const offlineDelta={}; vm.runInNewContext(compile('offline-delta.ts'),{exports:offlineDelta,TextEncoder,crypto:require('node:crypto').webcrypto,btoa});
const ghostUsers={}; vm.runInNewContext(compile('ghost-users.ts'),{exports:ghostUsers});
const document={createElement:()=>{let html='';return {set innerHTML(value){html=value},content:{querySelectorAll(selector){const tag=selector.startsWith('img')?'img':'a',attr=tag==='img'?'src':'href',re=new RegExp('<'+tag+'\\b[^>]*\\b'+attr+'="([^"]*)"[^>]*>(?:([^<]*)</'+tag+'>)?','g');return [...html.matchAll(re)].map(m=>({getAttribute:key=>key===attr?m[1]:null,textContent:m[2]||''}))}}}}};
vm.runInNewContext(compile('offline-resources.ts'),{exports:resources,require:name=>name==='./constants'?{SUPABASE_URL:'https://iiiyoafpzfqxpaqheojg.supabase.co'}:require(name),URL,AbortSignal,fetch,Uint8Array,document});
const snapshot={version:1,syncedAt:'2026-12-06T00:00:00Z',users:[{id:'u',username:'user'}],profiles:[{id:'u',username:'user',privacy_posts:'private',privacy_articles:'public'}],posts:[{id:'f',author_id:'u',title:'post',created_at:'2026-01-01'}],articles:[{id:'a',slug:'article',author_id:'u',title:'文章',content:'正文',is_public:true,category_id:'c',created_at:'2026-01-02',upvote_count:3,has_js:true}],wiki:[{slug:'page',title:'wiki',content:'未访问正文',frontmatter:{},revision:2,updated_at:'2026-12-08T00:00:00Z'}],wishes:[{id:'w',estimated_tier:'A'}],comments:[{source:'wiki',target:'page',id:'c1',content:'comment',created_at:'2026-01-01'}],categories:[{id:'c'}],tags:[],emojiLibraries:[{user_id:'u',library:{emojis:[{name:'test',url:'https://example.com/emoji.png'}],packs:[]},publicPacks:[]}],wikiAssets:[{slug:'page',assets:[{filename:'x.png',data:'aGVsbG8=',mime_type:'image/png'}]}],fileStatuses:[{share_token:'t',status:'active',expires_at:null}],benben:[],agreements:[]};
function start(online, network) {
  const exports={};
  const navigator={onLine:online};
  vm.runInNewContext(source,{exports,require:name=>name==='./network-policy'?networkPolicy:name==='./offline-resources'?resources:name==='./ghost-users'?ghostUsers:name==='./wiki-frontmatter'?wikiFrontmatter:name==='@/lib/searchable-content'?searchableContent:name==='./offline-delta'?offlineDelta:require(name),window:{electronAPI:{offlineRead:async()=>({enabled:true,snapshot})}},navigator,fetch:network,URL,Response,Headers,AbortSignal,console});
  return {exports,navigator};
}
function request(api,name,params={}) {return api.offlineFetch('https://example.test/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(params)})}
test('断网首次查询未访问内容、用户、评论、文章搜索和分页',async()=>{
  const {exports:api}=start(false,async()=>{throw Error('network')});
  for(const [name,params,key,value] of [
    ['get_wiki_page',{p_slug:'page'},'content','未访问正文'],
    ['get_all_wiki_page_contents',{},'content','未访问正文'],
    ['get_forum_post',{p_post_id:'f'},'id','f'],
    ['get_plaza_article',{p_slug:'article'},'has_js',true],
    ['get_plaza_feed_options',{p_search:'正文',p_limit:1,p_offset:0},'id','a'],
    ['get_wish_by_id',{p_id:'w'},'id','w'],
    ['get_comments',{p_source:'wiki',p_target:'page'},'id','c1'],
    ['get_all_users',{},'id','u'],
  ]) {assert.equal((await (await request(api,name,params)).json())[0][key],value)}
  assert.equal((await (await request(api,'emoji_get_library',{p_user_id:'u'})).json()).emojis[0].name,'test');
  assert.equal((await (await request(api,'get_page_assets',{p_slug:'page'})).json())[0].filename,'x.png');
  assert.equal((await (await request(api,'get_file_link_statuses',{p_share_tokens:['t']})).json())[0].status,'active');
  assert.deepEqual(await (await request(api,'get_user_forum_posts',{p_username:'user'})).json(),[]);
  assert.equal((await request(api,'add_comment')).status,503);
  assert.equal((await request(api,'get_notifications_page')).status,503);
});
test('网络错误回退，但服务端拒绝访问时不能回退',async()=>{
  const {exports:api}=start(true,async()=>{throw Error('network')});
  assert.equal((await (await request(api,'get_wiki_page',{p_slug:'page'})).json())[0].slug,'page');
  const {exports:denied}=start(true,async()=>new Response('denied',{status:403}));
  assert.equal((await request(denied,'get_wiki_page',{p_slug:'page'})).status,403);
});

test('集锦卡片、展开、详情、前后篇和搜索',async()=>{
  const base=snapshot.articles[0]
  snapshot.articles.push({...base,id:'b',slug:'article-b',title:'文章第二篇',created_at:'2026-01-03',has_js:false})
  snapshot.collections=[{author_id:'u',prefix:'文章',title:'文章',members:['a','b']}]
  try{
    const {exports:api}=start(false,async()=>{throw Error('network')})
    const rpc=async(name,params={})=>(await request(api,name,params)).json()
    let rows=await rpc('get_plaza_feed_options')
    assert.equal(rows.length,1);assert.equal(rows[0].result_type,'collection');assert.equal(rows[0].collection_latest_article_slug,'article-b')
    rows=await rpc('get_plaza_feed_options',{p_expand_collections:true})
    assert.equal(rows.length,2);assert.ok(rows.every(r=>r.result_type==='article'))
    rows=await rpc('get_plaza_collection',{p_author_id:'u',p_prefix:'文章'})
    assert.deepEqual(rows.map(r=>r.id),['b','a'])
    rows=await rpc('get_plaza_article_navigation',{p_article_id:'a'})
    assert.equal(rows[0].next_slug,'article-b');assert.equal(rows[0].previous_slug,null)
    rows=await rpc('get_plaza_feed_options',{p_search:'第二篇'})
    assert.equal(rows.length,2)
  }finally{snapshot.articles.pop();delete snapshot.collections}
})

test('presentation uses only local allowlisted RPCs even when browser reports online',async()=>{
 let networkCalls=0;
 const {exports:api}=start(true,async()=>{networkCalls++;return new Response('network')});
 api.setOfflinePresentation(true);
 assert.equal((await (await request(api,'get_wiki_page',{p_slug:'page'})).json())[0].slug,'page');
 for(const name of ['add_comment','get_notifications_page','get_offline_public_snapshot_v2'])assert.equal((await request(api,name)).status,503);
 assert.equal((await api.offlineFetch('https://example.test/auth/v1/user')).status,503);
 assert.equal(networkCalls,0);
 api.setOfflinePresentation(false);
 assert.equal(await (await request(api,'get_wiki_page')).text(),'network');
 assert.equal(networkCalls,1);
});

test('犇犇全量快照按时间和 ID 游标分页，公告与协议可直接访问，私信不缓存',async()=>{
 const timestamp='2026-12-06T00:00:00+00:00'
 snapshot.benben=Array.from({length:52},(_,i)=>({id:String(i).padStart(3,'0'),author_id:'u',author_username:'user',content:'犇犇'+i,created_at:timestamp,like_count:2,liked_by_me:true,is_mine:true,can_delete:true}))
 snapshot.agreements=[{slug:'notice',title:'公告',content:'公告正文'},{slug:'user-agreement',title:'用户协议',content:'协议正文'}]
 try{
  const {exports:api}=start(false,async()=>{throw Error('network')})
  const rpc=async(name,params={})=>(await request(api,name,params)).json()
  const first=await rpc('get_benben_feed_page')
  assert.equal(first.length,20);assert.equal(first[0].id,'051')
  assert.ok(first.every(r=>!r.liked_by_me&&!r.is_mine&&!r.can_delete))
  const second=await rpc('get_benben_feed_page',{p_before_time:first.at(-1).created_at,p_before_id:first.at(-1).id})
  const third=await rpc('get_benben_feed_page',{p_before_time:second.at(-1).created_at,p_before_id:second.at(-1).id})
  assert.equal(new Set([...first,...second,...third].map(r=>r.id)).size,52)
  assert.equal((await rpc('get_benben_by_id',{p_id:'000'}))[0].content,'犇犇0')
  assert.deepEqual(await rpc('get_user_benben',{p_user_id:'u'}),[])
  snapshot.profiles[0].privacy_posts='public'
  assert.equal((await rpc('get_user_benben',{p_user_id:'u',p_offset:50})).length,2)
  assert.equal((await rpc('get_agreement_page',{p_slug:'notice'}))[0].content,'公告正文')
  assert.equal((await rpc('get_agreement_slugs')).length,2)
  for(const name of ['create_benben','delete_benben','toggle_benben_like','update_agreement_page','get_messages_page','get_notifications_page'])assert.equal((await request(api,name)).status,503)
 }finally{delete snapshot.benben;delete snapshot.agreements;snapshot.profiles[0].privacy_posts='private'}
})

test('犇犇和公告正文中的图片、分享附件进入离线资源清单',async ()=>{
 const image='https://example.com/benben-image.png'
 const noticeImage='https://example.com/notice-image.png'
 const attachment='https://iiiyoafpzfqxpaqheojg.supabase.co/functions/v1/file-gateway/download/00000000-0000-4000-8000-000000000001'
 snapshot.benben=[{content:'![犇犇图片]('+image+')\n\n[资料附件]('+attachment+')'}]
 snapshot.agreements=[{slug:'notice',content:'![公告图片]('+noticeImage+')'}]
 try{
  const items=await resources.collectResources(snapshot)
  assert.ok(items.some(x=>x.url===image&&x.kind==='image'))
  assert.ok(items.some(x=>x.url===noticeImage&&x.kind==='image'))
  assert.ok(items.some(x=>x.url===attachment&&x.kind==='attachment'))
 }finally{snapshot.benben=[];snapshot.agreements=[]}
})

test('幽灵账号按固定 UUID 排除，重命名不改变身份；旧快照仍保留作者内容',async()=>{
  const ids=['05299a80-e35e-434d-bcfb-395307ba8b58','2fa0ec40-d409-41d9-9ce3-fc420bf2ce4b'];
  const rows=ids.map((id,i)=>({id,username:'renamed-'+i,name:'ghost-'+i}));
  snapshot.users.push(...rows,{id:'ordinary-new',username:'test',name:'ordinary'});
  snapshot.profiles.push(...rows);
  snapshot.tags.push(...ids.map(user_id=>({user_id,tags:['example']})));
  snapshot.emojiLibraries.push(...ids.map(user_id=>({user_id,library:{emojis:[],packs:[]},publicPacks:[]})));
  snapshot.posts.push({id:'ghost-post',author_id:ids[0],title:'保留作品',created_at:'2026-01-02'});
  try {
    const {exports:api}=start(false,async()=>{throw Error('network')});
    const rpc=async(name,p={})=>(await request(api,name,p)).json();
    const users=await rpc('get_all_users');
    assert.ok(!users.some(u=>ids.includes(u.id)));
    assert.ok(users.some(u=>u.id==='ordinary-new'));
    assert.equal(await rpc('get_user_profile_by_id',{p_user_id:ids[0]}),null);
    assert.equal((await rpc('get_forum_post',{p_post_id:'ghost-post'}))[0].title,'保留作品');
  }finally{snapshot.users.splice(-3);snapshot.profiles.splice(-2);snapshot.tags.splice(-2);snapshot.emojiLibraries.splice(-2);snapshot.posts.pop()}
});

test('离线重定向解析至唯一的正式页面，写操作仍被拒绝',async()=>{
  snapshot.wiki[0].frontmatter={redirects:['old/wiki-page'],aliases:['别名']};
  try{const {exports:api}=start(false,async()=>{throw Error('network')});assert.equal((await (await request(api,'get_wiki_page',{p_slug:'old/wiki-page'})).json())[0].slug,'page');assert.equal((await request(api,'set_wiki_subscription',{p_slug:'page',p_mode:'all'})).status,503)}finally{snapshot.wiki[0].frontmatter={}}
});

test('离线 Wiki 历史按版本分页，动态按完整游标分页，私有订阅及回退不缓存',async()=>{
  const page=snapshot.wiki[0]
  const base={page_id:'a',slug:page.slug,title:'wiki',author_id:'u',author_username:'user',reviewer_id:'u',reviewer_username:'user',reason:null,restored_from:null,important:true,frontmatter:{},published_at:'2026-12-08T00:00:00Z'}
  snapshot.wikiVersions=[{...base,revision:4,kind:'rollback',content:'历史回退',restored_from:2},{...base,revision:3,kind:'edit',content:'曾经修改'},{...base,revision:2,kind:'baseline',content:'基线'}]
  try{
    const {exports:api}=start(false,async()=>{throw Error('network')})
    const rpc=async(name,params={})=>request(api,name,params)
    assert.deepEqual((await (await rpc('get_wiki_versions',{p_slug:'page',p_limit:1})).json()).map(r=>r.revision),[4])
    assert.deepEqual((await (await rpc('get_wiki_versions',{p_slug:'page',p_before:4,p_limit:1})).json()).map(r=>r.revision),[3])
    assert.equal((await (await rpc('get_wiki_version',{p_slug:'page',p_revision:2})).json())[0].content,'基线')
    assert.deepEqual((await (await rpc('get_wiki_recent_changes',{p_limit:1})).json()).map(r=>r.revision),[4])
    assert.deepEqual((await (await rpc('get_wiki_recent_changes',{p_before:base.published_at,p_before_page:'a',p_before_revision:4,p_limit:2})).json()).map(r=>r.revision),[3])
    assert.deepEqual((await (await rpc('get_wiki_recent_changes',{p_kind:'edit',p_author:'u'})).json()).map(r=>r.revision),[3])
    assert.equal((await rpc('get_wiki_subscriptions')).status,503)
    assert.equal((await rpc('submit_wiki_rollback',{p_slug:'page',p_revision:2,p_direct:true})).status,503)
    assert.equal((await rpc('get_user_pending_revision_v2',{p_slug:'page'})).status,503)
    api.setOfflinePresentation(true)
    assert.equal((await (await rpc('get_wiki_version',{p_slug:'page',p_revision:2})).json())[0].content,'基线')
  }finally{delete snapshot.wikiVersions}
})


test('增量快照只替换变化的公开栏目，清空栏目有效，拒绝不完整清单',()=>{
 const {exports:api}=start(true,async()=>{throw Error('network')});
 const keys=[...api.offlineSections,'emojiLibraries','wikiAssets','collections','wikiVersions'];
 const sections=Object.fromEntries(keys.map(k=>[k,snapshot[k]??[]]));
 const hashes=Object.fromEntries(keys.map(k=>[k,'a'.repeat(64)]));
 const cold=api.mergeSnapshotDelta(null,{version:1,syncedAt:snapshot.syncedAt,hashes,sections});
 const hot=api.mergeSnapshotDelta(cold,{version:1,syncedAt:'2026-12-11T00:00:00Z',hashes,sections:{}});
 assert.equal(api.unchangedSnapshot(cold,hot),true);assert.equal(hot.wiki,cold.wiki);
 const newHashes={...hashes,posts:'b'.repeat(64)};
 const changed=api.mergeSnapshotDelta(hot,{version:1,syncedAt:hot.syncedAt,hashes:newHashes,sections:{posts:[]}});
 assert.equal(changed.posts.length,0);assert.equal(changed.wiki,hot.wiki);assert.equal(api.unchangedSnapshot(hot,changed),false);
 assert.equal(api.unchangedSnapshot(hot,{...hot,fileStatuses:[{status:'active'}]}),false);
 assert.throws(()=>api.mergeSnapshotDelta(hot,{version:1,syncedAt:hot.syncedAt,hashes:newHashes,sections:{}}));
 assert.throws(()=>api.mergeSnapshotDelta(null,{version:1,syncedAt:hot.syncedAt,hashes,sections:{}}));
 assert.equal(api.snapshotManifest({...cold,wiki:undefined}).wiki,undefined);
});
