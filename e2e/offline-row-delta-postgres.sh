#!/usr/bin/env bash
# Isolated protocol/egress benchmark. Requires local postgres:17 image and Node 24.
set -euo pipefail
cd "$(dirname "$0")/.."

# Database migration sources are local-only under AGENTS.md.
for sql in docs/database/offline-row-delta.sql; do
  if [[ ! -r "$sql" ]]; then
    printf "Local database SQL required: %s (restore the private local copy; do not commit it).\n" "$sql" >&2
    exit 2
  fi
done
d=$(mktemp -d)
c=''
cleanup() {
  if [[ -n "$c" ]]; then docker stop -t 1 "$c" >/dev/null 2>&1 || true; fi
  rm -rf "$d"
}
trap cleanup EXIT
c=$(docker run --pull=never --rm -d --network none --label community-offline-test=1 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17)
for i in $(seq 1 25); do
  docker exec "$c" pg_isready -q -h 127.0.0.1 -U postgres && break
  sleep 1
done
db() { docker exec -i "$c" psql -qAt --set ON_ERROR_STOP=1 -U postgres "$@"; }
db <<'SQL'
create role anon;
create role authenticated;
create table fixture (id int primary key, data text not null);
-- Same 640-row workload as the earlier 3.28 MB -> 0.46 MB bucket benchmark.
insert into fixture select i,repeat(md5(i::text),160) from generate_series(1,640) i;
grant select on fixture to authenticated;
create function public.get_offline_public_snapshot_v3() returns jsonb
language sql stable security invoker set search_path=pg_catalog,public as $$
 select jsonb_build_object('version',1,'syncedAt',now()) ||
 jsonb_object_agg(key,case when key='posts' then
   (select jsonb_agg(to_jsonb(f) order by id desc) from fixture f)
   else '[]'::jsonb end)
 from unnest(array['users','profiles','posts','articles','wiki','wishes','comments','categories','tags','benben','agreements','emojiLibraries','wikiAssets','collections','wikiVersions']) key
$$;
create function public.get_offline_public_snapshot_delta(p_hashes jsonb) returns jsonb
language sql stable security invoker set search_path=pg_catalog,public as $$
 with s as (select key,value from jsonb_each(public.get_offline_public_snapshot_v3()) where key not in ('version','syncedAt')),
 h as (select *,encode(sha256(convert_to(value::text,'UTF8')),'hex') checksum from s)
 select jsonb_build_object('version',1,'syncedAt',now(),'hashes',jsonb_object_agg(key,checksum),
  'sections',coalesce(jsonb_object_agg(key,value) filter(where p_hashes->>key is distinct from checksum),'{}'::jsonb)) from h
$$;
revoke all on function public.get_offline_public_snapshot_delta(jsonb) from public;
grant execute on function public.get_offline_public_snapshot_delta(jsonb) to authenticated;
create table test_anchor(data jsonb);
grant select,insert on test_anchor to authenticated;
SQL
db <docs/database/offline-row-delta.sql
if db >/dev/null 2>&1 <<'SQL'
set role anon;
select public.get_offline_public_snapshot_row_delta(p_root=>'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
SQL
then echo 'Anonymous execution should fail' >&2; exit 1; fi
db <<'SQL' >"$d/initial"
set role authenticated;
insert into test_anchor values (public.get_offline_public_snapshot_row_delta('{}','{}'));
select data from test_anchor;
SQL
root=$(node - "$d" <<'JS'
const {snapshotRoot}=require('./src/lib/offline-delta.ts');
const initial=JSON.parse(require('node:fs').readFileSync(process.argv[2]+'/initial','utf8'));
snapshotRoot(initial.h).then(r=>process.stdout.write(r));
JS
)
db -v root="$root" <<'SQL' >"$d/root_same"
set role authenticated;
select public.get_offline_public_snapshot_row_delta(p_root=>:'root');
SQL
db <<'SQL' >"$d/steady"
set role authenticated;
select public.get_offline_public_snapshot_row_delta(data->'h',null) from test_anchor;
SQL
db <<'SQL' >"$d/probe"
update fixture set data='updated' where id=320;
delete from fixture where id=333;
insert into fixture values (641,'new');
set role authenticated;
select public.get_offline_public_snapshot_row_delta(data->'h',null) from test_anchor;
SQL
db -v root="$root" <<'SQL' >"$d/root_changed"
set role authenticated;
select public.get_offline_public_snapshot_row_delta(p_root=>:'root');
SQL
db <<'SQL' >"$d/patch"
set role authenticated;
select public.get_offline_public_snapshot_row_delta(data->'h',jsonb_build_object(
 'posts',(select jsonb_agg(encode(sha256(convert_to(value #>> '{}','UTF8')),'hex') order by i) from jsonb_array_elements(data#>'{p,posts}') with ordinality a(value,i) where i>1)
)) from test_anchor;
SQL
db <<'SQL' >"$d/legacy"
set role authenticated;
select public.get_offline_public_snapshot_delta(data->'h') from test_anchor;
SQL
node - "$d" <<'JS'
const dir=process.argv[2],fs=require('node:fs'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {mergeRowDelta,parseRowProbe,snapshotRoot}=require('./src/lib/offline-delta.ts');
const bytes=n=>Buffer.from(fs.readFileSync(dir+'/'+n,'utf8').trimEnd());
const get=n=>JSON.parse(bytes(n));
const init=get('initial'),steady=get('steady'),probe=get('probe'),patch=get('patch'),legacy=get('legacy');
(async()=>{
const prev=await mergeRowDelta(null,{},init);
const stamp=parseRowProbe(steady);
const no=await mergeRowDelta(prev,init.h,{t:Date.parse(stamp.syncedAt)/1000,h:{},s:{},p:{}});
assert.deepEqual(no.posts,prev.posts);
assert.equal(stamp.changed.size,0);
assert.deepEqual([...parseRowProbe(probe).changed],['posts']);
const next=await mergeRowDelta(prev,init.h,patch);
assert.deepEqual(next.posts,legacy.sections.posts);
assert.deepEqual(next.syncHashes,legacy.hashes);
assert.equal(next.posts[0].id,641);
assert.ok(!next.posts.find(r=>r.id===333));
assert.ok(next.posts.find(r=>r.id===320&&r.data==='updated'));
assert.equal(patch.p.posts.slice(1).filter(op=>typeof op==='string').length,2);
const size=n=>bytes(n).length;
const compressed=n=>zlib.gzipSync(bytes(n)).length;
assert.equal(get('root_same'),true);
assert.equal(get('root_changed'),false);
const rootRequest=Buffer.byteLength(JSON.stringify({p_root:await snapshotRoot(init.h)}));
assert.equal(rootRequest,56);
const inc=size('root_changed')+size('probe')+size('patch'), incZip=compressed('root_changed')+compressed('probe')+compressed('patch');
console.log(JSON.stringify({before:size('legacy'),after:inc,noChangeRequest:rootRequest,noChangeResponse:size('root_same'),
  gzipBefore:compressed('legacy'),gzipAfter:incZip,reductionPct:100*(1-inc/size('legacy'))},null,2));
assert.ok(inc <= 0.01*size('legacy'));
assert.ok(incZip <= 0.01*compressed('legacy'));
})().catch(error=>{console.error(error);process.exitCode=1});
JS
