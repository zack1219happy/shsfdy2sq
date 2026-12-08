-- Public Wiki pages are already readable through the individual page RPC.
-- Expose the same public content as one compact index for local search and backlinks.
create or replace function public.get_all_wiki_page_contents()
returns table (
  slug text,
  title text,
  content text,
  frontmatter jsonb,
  revision integer,
  updated_at timestamptz
)
language sql
security definer
set search_path = ''
stable
as $$
  select
    p.slug,
    p.title,
    p.content,
    p.frontmatter,
    p.revision,
    p.updated_at
  from public.wiki_pages p
  order by p.slug;
$$;

revoke execute on function public.get_all_wiki_page_contents() from public;
grant execute on function public.get_all_wiki_page_contents() to anon, authenticated;

notify pgrst, 'reload schema';
