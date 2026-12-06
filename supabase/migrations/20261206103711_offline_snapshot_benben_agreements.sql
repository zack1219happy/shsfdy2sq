-- Include the complete public Benben feed and public agreement pages in the
-- offline snapshot. Session-specific flags are deliberately normalized so
-- this cache can be shared without exposing per-user like/ownership state.
CREATE OR REPLACE FUNCTION public.get_offline_public_snapshot_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
 s jsonb;
 b jsonb := '[]'::jsonb;
 batch jsonb;
 before_time timestamptz;
 before_id uuid;
begin
 s := public.get_offline_public_snapshot_with_resources();

 -- Fetch the whole public feed using the same descending cursor as the UI.
 -- Never store liked_by_me, is_mine or can_delete from the syncing account.
 loop
  select coalesce(
   jsonb_agg(
    to_jsonb(f) || '{"liked_by_me":false,"is_mine":false,"can_delete":false}'::jsonb
    order by f.created_at desc, f.id desc
   ),
   '[]'::jsonb
  )
  into batch
  from public.get_benben_feed_page(before_time, before_id) f;

  b := b || batch;
  exit when jsonb_array_length(batch) < 20;

  before_time := (batch->-1->>'created_at')::timestamptz;
  before_id := (batch->-1->>'id')::uuid;
 end loop;

 s := s || jsonb_build_object(
  'benben', b,
  'agreements', coalesce((
   select jsonb_agg(to_jsonb(a) order by a.slug)
   from public.get_agreement_slugs() t
   cross join lateral public.get_agreement_page(t.slug) a
  ), '[]'::jsonb)
 );

 return s || jsonb_build_object('collections', coalesce((
  with a as (
   select value as row, value->>'author_id' as author,
          public.plaza_title_prefix(value->>'title') as prefix
   from jsonb_array_elements(s->'articles')
  ),
  groups as (
   select author, prefix,
          public.plaza_normalize_collection_name(
           public.plaza_longest_common_prefix(array_agg(btrim(row->>'title') order by row->>'id')),
           array_agg(btrim(row->>'title') order by row->>'id')
          ) as title,
          jsonb_agg(row->>'id' order by row->>'created_at', row->>'id') as members
   from a
   where char_length(prefix)=2
   group by author, prefix
   having count(*)>=2
  )
  select jsonb_agg(jsonb_build_object(
   'author_id', author, 'prefix', prefix, 'title', title, 'members', members
  ))
  from groups
  where char_length(title)>=2
    and not(title=any(public.plaza_excluded_collection_names()))
 ), '[]'::jsonb));
end
$function$;
