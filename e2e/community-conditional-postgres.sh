#!/usr/bin/env bash
# Isolated tests. Requires local postgres:17 image, no network or production data.
set -euo pipefail
cd "$(dirname "$0")/.."

# Database migration sources are local-only under AGENTS.md.
for sql in docs/database/community-conditional-reads.sql docs/database/forum-server-search.sql; do
  if [[ ! -r "$sql" ]]; then
    printf "Local database SQL required: %s (restore the private local copy; do not commit it).\n" "$sql" >&2
    exit 2
  fi
done
d=$(mktemp -d)
c=''
cleanup() { if [[ -n "$c" ]]; then docker stop -t 1 "$c" >/dev/null 2>&1 || true; fi; rm -rf "$d"; }
trap cleanup EXIT
c=$(docker run --pull=never -d --rm --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17)
for i in $(seq 1 25); do docker exec "$c" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
db() { docker exec -i "$c" psql -qAt --set ON_ERROR_STOP=1 -U postgres "$@"; }
db <<'SQL'
create role anon;
create role authenticated;
create schema app_private;
grant usage on schema app_private to authenticated;
create table forum_fixture(id uuid primary key, title text, content text, is_pinned boolean, author_username text);
insert into forum_fixture
select lpad(i::text,32,'0')::uuid,'题目'||i,repeat(md5(i::text),50),i<4,'F作者' from generate_series(1,259)i;
create table article_fixture(slug text primary key, content text, upvote_count int);
insert into article_fixture values ('large',repeat('article中',30000),5);
create table wiki_fixture(slug text primary key, title text, content text);
insert into wiki_fixture select 'p'||i,'题目'||i,repeat(md5(i::text),10) from generate_series(1,141)i;
grant select on forum_fixture,article_fixture,wiki_fixture to authenticated;
create function check_test_access() returns void language plpgsql as $$
begin if current_setting('app.test_forbidden',true)='yes' then raise exception 'not authorized' using errcode='42501';end if;end $$;
create function get_forum_posts() returns setof forum_fixture language plpgsql as $$
begin perform check_test_access(); return query select * from forum_fixture order by is_pinned desc,id desc; end $$;
create function get_forum_post(p_id uuid) returns setof forum_fixture language plpgsql as $$
begin perform check_test_access(); return query select * from forum_fixture where id=p_id; end $$;
create function get_plaza_article(p_slug text) returns setof article_fixture language plpgsql as $$
begin perform check_test_access(); return query select * from article_fixture where slug=p_slug; end $$;
create function get_page_assets(p_slug text) returns table(filename text,mime_type text,data text,size int) language sql as $$
select 'a.png','image/png','aGVsbG8=',5 where p_slug='p1' $$;
create function get_all_wiki_pages() returns table(slug text,title text) language sql as $$select slug,title from wiki_fixture order by slug$$;
create function get_all_wiki_page_contents() returns setof wiki_fixture language sql as $$select * from wiki_fixture order by slug$$;
create function get_person_registry() returns jsonb language sql as $$
select jsonb_build_object('students',(select jsonb_agg(jsonb_build_object('s',i,'name','人名 '||i,'details',md5(i::text))) from generate_series(1,105)i),'teachers','[]'::jsonb)
$$;
create function get_all_pinyin_initials() returns table(name text, initials text) language sql as $$select '刘','l'$$;
create function get_all_users() returns table(id text, name text) language sql as $$select 'u','刘'$$;
create function get_wiki_discovery_delta(p_known jsonb) returns jsonb language plpgsql as $$
begin perform check_test_access();
return (select jsonb_build_object('hashes',jsonb_object_agg(slug,h),'documents',coalesce(jsonb_agg(doc)filter(where h is distinct from p_known->>slug),'[]'),'registry',get_person_registry())
from (select slug,to_jsonb(w) doc,encode(sha256(convert_to(to_jsonb(w)::text,'UTF8')),'hex') h from wiki_fixture w) v);
end $$;
create table baseline(route text primary key,payload jsonb);
grant select,insert on baseline to authenticated;
SQL
db <docs/database/community-conditional-reads.sql
db <docs/database/forum-server-search.sql
if db >/dev/null 2>&1 <<'SQL'
set role anon;
select public.get_community_read_if_changed('article','large');
SQL
then echo 'Anonymous execution should fail' >&2; exit 1; fi
db <<'SQL' >"$d/seed"
set role authenticated;
insert into baseline values ('forum',get_community_read_if_changed('forum_cards')),('article',get_community_read_if_changed('article','large')),('wiki',get_wiki_discovery_delta_v2('{}',null));
select jsonb_object_agg(route,payload) from baseline;
SQL
db <<'SQL' >"$d/warm"
set role authenticated;
select jsonb_build_object('forum',(select get_community_read_if_changed('forum_cards',null,payload->>'v') from baseline where route='forum'),
 'article',(select get_community_read_if_changed('article','large',payload->>'v') from baseline where route='article'),
 'wiki',(select get_wiki_discovery_delta_v2(payload->'hashPatch',payload->>'registryHash') from baseline where route='wiki'));
SQL
db <<'SQL' >"$d/legacy"
set role authenticated;
select jsonb_build_object('forum',(select jsonb_agg(to_jsonb(p)-'ordinality' order by ordinality) from get_forum_posts() with ordinality p),
'article',(select to_jsonb(p) from get_plaza_article('large') p),
'wiki',(select get_wiki_discovery_delta(payload->'hashPatch') from baseline where route='wiki'));
SQL
db <<'SQL' >"$d/edited"
update article_fixture set upvote_count=6;
update wiki_fixture set content='edited' where slug='p1';
delete from wiki_fixture where slug='p2';
set role authenticated;
select jsonb_build_object('search',get_community_read_if_changed('forum_search'),
 'article',(select get_community_read_if_changed('article','large',payload->>'v') from baseline where route='article'),
 'wiki',(select get_wiki_discovery_delta_v2(payload->'hashPatch',payload->>'registryHash') from baseline where route='wiki'),
 'assets',get_community_read_if_changed('wiki_assets','p1'),
 'directory',get_community_read_if_changed('users'));
SQL
db <<'SQL' >"$d/forum-search"
update forum_fixture set content='中文 Needle Unique' where id=lpad('1',32,'0')::uuid;
update forum_fixture set content='hello https://iiiyoafpzfqxpaqheojg.supabase.co/storage/v1/object/public/server_private.png important' where id=lpad('2',32,'0')::uuid;
update forum_fixture set content='hello https://ordinary.example/storage/v1/object/public/external_name.png and ./_assets/site_asset_name.png' where id=lpad('3',32,'0')::uuid;
update forum_fixture set content='literal %_' where id=lpad('4',32,'0')::uuid;
update forum_fixture set content='https://II I.example text https://iiiyoafpzfqxpaqheojg.supabase.co:443/x/../functions/v1/file-gateway/download/secret-file' where id=lpad('5',32,'0')::uuid;
set role authenticated;
select jsonb_build_object('single',search_forum_posts_v2('NEEDLE UNIQUE'),'author',jsonb_array_length(search_forum_posts_v2('f作者')),
  'hidden',search_forum_posts_v2('server_private'),'hidden_relative',search_forum_posts_v2('site_asset_name'),
  'ordinary',search_forum_posts_v2('external_name'),'literal',search_forum_posts_v2('%_'),
  'hidden_gateway',search_forum_posts_v2('secret-file'),'empty',search_forum_posts_v2(' '));
SQL
if db >/dev/null 2>&1 <<'SQL'
set role authenticated;
set app.test_forbidden='yes';
select search_forum_posts_v2('needle');
SQL
then echo 'Revoked user should not search' >&2; exit 1; fi
for route in forum article wiki; do
 if db -v route="$route" >/dev/null 2>&1 <<'SQL'
set role authenticated;
set app.test_forbidden='yes';
select case route when 'forum' then get_community_read_if_changed('forum_cards',null,payload->>'v')
 when 'article' then get_community_read_if_changed('article','large',payload->>'v')
 else get_wiki_discovery_delta_v2(payload->'hashPatch',payload->>'registryHash') end
from baseline where route=:'route';
SQL
 then echo "Revoked route $route must not return a hit" >&2; exit 1; fi
done
node - "$d" <<'JS'
const fs=require('node:fs'), assert=require('node:assert/strict'), {gzipSync}=require('node:zlib')
const dir=process.argv[2], get=k=>JSON.parse(fs.readFileSync(dir+'/'+k,'utf8'))
const [seed,warm,legacy,edited]=['seed','warm','legacy','edited'].map(get)
assert.deepEqual(seed.forum.d,legacy.forum.map(({content,...row})=>row))
assert.deepEqual(edited.search.d,legacy.forum)
assert.equal(warm.forum,true)
assert.deepEqual({...seed.article.m,content:seed.article.d},legacy.article)
assert.equal(edited.article.m.upvote_count,6)
assert.ok(!Object.hasOwn(edited.article,'d'))
assert.equal(warm.wiki,true)
assert.deepEqual(edited.wiki.removed,['p2'])
assert.deepEqual(Object.keys(edited.wiki.hashPatch),['p1'])
assert.equal(edited.wiki.documents[0].content,'edited')
assert.ok(!Object.hasOwn(edited.wiki,'registry'))
assert.equal(edited.assets.d[0].data,'aGVsbG8=')
const forum=get('forum-search')
assert.equal(forum.single.length,1)
assert.equal(forum.single[0].is_pinned,true)
assert.equal(forum.author,259)
for(const k of ['hidden','hidden_relative','hidden_gateway','empty'])assert.deepEqual(forum[k],[],k)
assert.equal(forum.ordinary.length,1)
assert.equal(forum.literal.length,1)
assert.ok(!Object.hasOwn(forum.single[0],'content'))
console.log('forum search response bytes',Buffer.byteLength(JSON.stringify(forum.single)))

const size=v=>Buffer.byteLength(JSON.stringify(v))
const gzip=v=>gzipSync(JSON.stringify(v)).length
for(const k of ['forum','article','wiki']) console.log(k,{old:size(legacy[k]),cold:size(seed[k]),unchanged:size(warm[k]),oldGzip:gzip(legacy[k]),unchangedGzip:gzip(warm[k])})
JS
