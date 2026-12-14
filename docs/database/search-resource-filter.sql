-- Update only the search predicates while retaining existing function signatures,
-- security settings, access checks, sorting, grouping and pagination.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.searchable_community_content(input text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $function$
  SELECT regexp_replace(
    regexp_replace(coalesce(input, ''),
      $re$https?://iiiyoafpzfqxpaqheojg\.supabase\.co/(storage/v1/object/|functions/v1/file-gateway/download/)[^[:space:]<>"')\]]+$re$, '', 'gi'),
    $re$(\./)?_assets/[^[:space:]<>"')\]]+$re$, '', 'gi')
$function$;

DO $migration$
DECLARE
  item record;
  original text;
  updated text;
  changed_count integer := 0;
BEGIN
  FOR item IN
    SELECT p.oid, n.nspname, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE (n.nspname, p.proname) IN (('public', 'get_plaza_articles'), ('app_private', 'get_plaza_feed_impl'))
  LOOP
    original := pg_get_functiondef(item.oid);
    updated := replace(original, 'lower(pa.content)', 'lower(app_private.searchable_community_content(pa.content))');
    IF updated = original THEN
      RAISE EXCEPTION 'Search predicate not found in %.%', item.nspname, item.proname;
    END IF;
    EXECUTE updated;
    changed_count := changed_count + 1;
  END LOOP;
  IF changed_count <> 2 THEN
    RAISE EXCEPTION 'Expected two plaza search functions, found %', changed_count;
  END IF;
END
$migration$;
COMMIT;
