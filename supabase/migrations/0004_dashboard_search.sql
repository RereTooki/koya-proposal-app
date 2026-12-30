-- Dashboard lists: search, status filter and pages.
--
-- They are functions so the search text travels in the request body. Supabase's firewall
-- refuses some SQL-like text in web addresses. The text is only ever a value: no SQL is
-- built from it, and % and _ have no special meaning.
--
-- Both run with the caller's own rights (security invoker), so row-level security decides
-- what can be found, counted or paged through.

create index approval_requests_submitted_idx on public.approval_requests (submitted_at desc, id desc);

-- Every word typed must appear, ignoring capitals, extra spaces and (optionally) punctuation,
-- so "acme inc" finds "Acme, Inc." and "obrien" finds "O'Brien".
create function private.search_matches(p_text text, p_search text) returns boolean
language sql immutable set search_path = '' as $$
  with prepared as (
    select lower(translate(p_text, '’‘', '''''')) as plain,
      lower(translate(btrim(coalesce(p_search, '')), '’‘', '''''')) as wanted
  )
  select coalesce(bool_and(
      strpos(plain, word) > 0
      or (regexp_replace(word, '[^[:alnum:]]', '', 'g') <> ''
        and strpos(regexp_replace(plain, '[^[:alnum:][:space:]]', '', 'g'),
          regexp_replace(word, '[^[:alnum:]]', '', 'g')) > 0)
    ), true)
  from prepared, regexp_split_to_table(wanted, '\s+') as word
  where word <> ''
$$;

-- The signed-in salesperson's own proposals, newest change first. The ID breaks ties, so
-- the order is always the same. A page past the end gives the last page.
create function public.search_my_proposals(
  p_search text default '', p_status text default null, p_page integer default 1, p_size integer default 10
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with size as (select least(greatest(coalesce(p_size, 10), 1), 50) as n),
  matching as (
    select id, company_name, client_name, status, current_version, updated_at
    from public.proposals
    where owner_id = (select auth.uid())
      and (p_status is null or status = p_status)
      and private.search_matches(company_name || ' ' || client_name, p_search)
  ),
  counted as (
    select total, n, least(greatest(coalesce(p_page, 1), 1), greatest(ceil(total::numeric / n)::integer, 1)) as page
    from size, (select count(*)::integer as total from matching) as found
  ),
  shown as (
    select * from matching order by updated_at desc, id desc
    limit (select n from counted) offset (select (page - 1) * n from counted)
  )
  select jsonb_build_object('total', total, 'page', page, 'size', n, 'rows', coalesce(
    (select jsonb_agg(to_jsonb(shown) order by updated_at desc, id desc) from shown), '[]'))
  from counted
$$;

-- Submitted versions only, taken from approval_queue (finding F6). Waiting ones come first.
create function public.search_submissions(
  p_search text default '', p_status text default null, p_page integer default 1, p_size integer default 10
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with size as (select least(greatest(coalesce(p_size, 10), 1), 50) as n),
  matching as (
    select q.request_id, q.proposal_id, q.version_number, q.company_name, q.client_name,
      q.status, q.submitted_at, p.full_name as salesperson
    from public.approval_queue q
    join public.profiles p on p.id = q.submitted_by
    where (p_status is null or q.status = p_status)
      and private.search_matches(q.company_name || ' ' || q.client_name || ' ' || p.full_name, p_search)
  ),
  counted as (
    select total, n, least(greatest(coalesce(p_page, 1), 1), greatest(ceil(total::numeric / n)::integer, 1)) as page
    from size, (select count(*)::integer as total from matching) as found
  ),
  shown as (
    select * from matching order by (status = 'pending') desc, submitted_at desc, request_id desc
    limit (select n from counted) offset (select (page - 1) * n from counted)
  )
  select jsonb_build_object('total', total, 'page', page, 'size', n, 'rows', coalesce(
    (select jsonb_agg(to_jsonb(shown) order by (status = 'pending') desc, submitted_at desc, request_id desc) from shown), '[]'))
  from counted
$$;

revoke all on function private.search_matches(text, text) from public, anon, authenticated, service_role;
grant execute on function private.search_matches(text, text) to authenticated;
revoke all on function
  public.search_my_proposals(text, text, integer, integer),
  public.search_submissions(text, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function
  public.search_my_proposals(text, text, integer, integer),
  public.search_submissions(text, text, integer, integer)
  to authenticated;
