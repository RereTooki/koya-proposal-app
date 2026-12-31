-- Finding F27: a change to one section, or a confirmation, saved whatever list of flags it was
-- given. A mistake in the app could therefore drop an open flag about words that had not changed.
--
-- Fix: the database keeps every flag on unchanged words itself. The list from the app decides only
-- about the words that changed, and may add new findings elsewhere. It can never remove one.

create function private.merge_flags(p_before jsonb, p_after jsonb, p_changed text[]) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_flags jsonb;
begin
  perform private.check_dismissals(p_before, p_after);
  -- New words are judged again, so a reason given for the old words cannot come with them.
  if exists (select 1 from jsonb_array_elements(p_after) f
    where f ->> 'section' = any (p_changed) and coalesce(f ->> 'status', 'open') <> 'open')
  then
    raise exception 'INVALID_FLAGS';
  end if;
  select coalesce(jsonb_agg(m.flag order by m.origin, m.position), '[]') into v_flags from (
    select b.flag, b.position, 1 as origin from jsonb_array_elements(p_before) with ordinality as b(flag, position)
    where not coalesce(b.flag ->> 'section' = any (p_changed), false)
    union all
    select a.flag, a.position, 2 from jsonb_array_elements(p_after) with ordinality as a(flag, position)
    where coalesce(a.flag ->> 'section' = any (p_changed), false)
      or not exists (select 1 from jsonb_array_elements(p_before) b where b ->> 'id' = a.flag ->> 'id')
  ) m;
  return v_flags;
end $$;

create or replace function public.edit_sections(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_changes jsonb, p_flags jsonb
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_sections jsonb;
  v_changed text[];
  v_saved record;
begin
  select * into v from private.open_for_change(p_actor_id, p_proposal_id, p_expected_version, 'manual_edit');
  v_base := v.base;
  v_latest := v.latest;
  if jsonb_typeof(p_changes) is distinct from 'object' or exists (
    select 1 from jsonb_each(p_changes) e
    where e.key not in ('introduction', 'project_scope', 'recommended_approach', 'deliverables', 'next_steps')
      or jsonb_typeof(e.value) <> 'string' or btrim(e.value #>> '{}') = '' or length(e.value #>> '{}') > 20000)
  then
    raise exception 'INVALID_SECTIONS';
  end if;
  v_sections := v_base.sections || p_changes;
  if v_latest.version_number <> p_expected_version then
    if v_latest.sections = v_sections then return v_latest.version_number; end if;
    perform private.conflict(v_latest.version_number);
  end if;
  select array_agg(e.key order by e.key) into v_changed from jsonb_each(p_changes) e
  where v_base.sections -> e.key is distinct from e.value;
  if v_changed is null then raise exception 'NO_CHANGES'; end if;

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'manual_edit',
    v_base.intake, v_sections, v_base.commercial_terms, v_base.sources,
    private.merge_flags(v_base.flags, p_flags, v_changed));
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'sections.edited',
    jsonb_build_object('version', v_saved.version_number, 'sections', v_changed));
  return v_saved.version_number;
end $$;

create or replace function public.rebuild_section(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_section text, p_text text, p_terms jsonb, p_flags jsonb,
  p_replace_edited boolean default false
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_sections jsonb;
  v_saved record;
begin
  select * into v from private.open_for_change(p_actor_id, p_proposal_id, p_expected_version, 'regeneration');
  v_base := v.base;
  v_latest := v.latest;
  if p_section is null or p_section not in ('timeline', 'pricing') or btrim(coalesce(p_text, '')) = '' then
    raise exception 'INVALID_SECTIONS';
  end if;
  v_sections := v_base.sections || jsonb_build_object(p_section, p_text);
  if v_latest.version_number <> p_expected_version then
    if v_latest.sections = v_sections and v_latest.commercial_terms = p_terms then return v_latest.version_number; end if;
    perform private.conflict(v_latest.version_number);
  end if;
  if v_base.sections = v_sections and v_base.commercial_terms = p_terms then raise exception 'NO_CHANGES'; end if;
  -- Words that differ from the details were not written by the app from them.
  if v_base.sections ->> p_section is distinct from p_text and not coalesce(p_replace_edited, false) then
    raise exception 'CONFIRM_REPLACE' using detail = p_section;
  end if;
  -- Rebuilding never confirms anything.
  if exists (select 1 from jsonb_array_elements(p_terms) t where t ->> 'status' = 'confirmed'
    and not exists (select 1 from jsonb_array_elements(v_base.commercial_terms) b where b = t))
  then
    raise exception 'TERM_CHANGED';
  end if;

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'regeneration',
    v_base.intake, v_sections, p_terms, v_base.sources,
    private.merge_flags(v_base.flags, p_flags,
      case when v_base.sections = v_sections then '{}'::text[] else array[p_section] end));
  -- No version_id, so only the owner reads it: a hash of an old price could be guessed from.
  perform private.write_audit(p_actor_id, p_proposal_id, null, 'section.rebuilt',
    jsonb_build_object('version', v_saved.version_number, 'section', p_section,
      'hashes_before', private.section_hashes(v_base.sections), 'hashes_after', private.section_hashes(v_sections)));
  return v_saved.version_number;
end $$;

create or replace function public.set_term_confirmed(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_term_id text, p_value jsonb, p_confirmed boolean, p_flags jsonb
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_term jsonb;
  v_recorded jsonb;
  v_status text := case when p_confirmed then 'confirmed' else 'unresolved' end;
  v_terms jsonb;
  v_saved record;
begin
  select * into v from private.open_for_change(p_actor_id, p_proposal_id, p_expected_version, 'confirmation');
  v_base := v.base;
  v_latest := v.latest;
  select t into v_term from jsonb_array_elements(v_base.commercial_terms) t where t ->> 'id' = p_term_id;
  v_recorded := case v_term ->> 'type'
    when 'price' then jsonb_build_object(
      'currency', v_base.intake #> '{estimated_pricing,currency}',
      'min_minor', v_base.intake #> '{estimated_pricing,min_minor}',
      'max_minor', v_base.intake #> '{estimated_pricing,max_minor}')
    when 'duration' then jsonb_build_object('text', v_base.intake -> 'proposed_timeline') end;
  if v_term is null or p_confirmed is null or v_term -> 'value' is distinct from p_value or v_recorded is distinct from p_value then
    raise exception 'TERM_CHANGED';
  end if;
  select jsonb_agg(case when t.term ->> 'id' = p_term_id then jsonb_set(t.term, '{status}', to_jsonb(v_status)) else t.term end order by t.position)
  into v_terms from jsonb_array_elements(v_base.commercial_terms) with ordinality as t(term, position);
  if v_latest.version_number <> p_expected_version then
    if v_latest.commercial_terms = v_terms then return v_latest.version_number; end if;
    perform private.conflict(v_latest.version_number);
  end if;
  if v_term ->> 'status' = v_status then raise exception 'NO_CHANGES'; end if;

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'confirmation',
    v_base.intake, v_base.sections, v_terms, v_base.sources,
    private.merge_flags(v_base.flags, p_flags, '{}'));
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id,
    case when p_confirmed then 'term.confirmed' else 'term.withdrawn' end,
    jsonb_build_object('version', v_saved.version_number, 'term', p_term_id, 'value', p_value));
  return v_saved.version_number;
end $$;

create or replace function public.complete_generation(p_run_id uuid, p_sections jsonb, p_terms jsonb, p_flags jsonb, p_usage jsonb)
returns table (outcome text, version_number integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.generation_runs := private.lock_run(p_run_id);
  v_proposal public.proposals;
  v_base public.proposal_versions;
  v_saved record;
  v_parts text[];
  v_sections jsonb;
begin
  -- For one section, only its own parts are accepted. Anything more is refused.
  v_parts := coalesce(private.target_parts(v_run.target_section), private.all_parts());
  if v_run.status = 'succeeded' then
    return query select 'succeeded'::text, v.version_number from public.proposal_versions v where v.id = v_run.result_version_id;
    return;
  end if;
  if v_run.status <> 'running' then
    perform private.note_late_result(v_run, p_usage);
    return query select v_run.status, null::integer;
    return;
  end if;
  if clock_timestamp() >= v_run.expires_at then
    perform private.close_run(v_run, 'expired', null, p_usage);
    return query select 'expired'::text, null::integer;
    return;
  end if;
  select * into v_proposal from public.proposals where id = v_run.proposal_id;
  if v_proposal.current_version <> v_run.base_version then
    perform private.close_run(v_run, 'discarded', 'edited_during_generation', p_usage);
    return query select 'discarded'::text, null::integer;
    return;
  end if;

  -- The app checks this first. The database refuses anything partial even if the app is wrong.
  if jsonb_typeof(p_sections) is distinct from 'object'
    or (select array_agg(k order by k) from jsonb_object_keys(p_sections) k)
      is distinct from (select array_agg(k order by k) from unnest(v_parts) k)
    or exists (select 1 from jsonb_each(p_sections) e where jsonb_typeof(e.value) <> 'string' or btrim(e.value #>> '{}') = '')
  then
    raise exception 'INVALID_SECTIONS';
  end if;

  select * into v_base from public.proposal_versions v
  where v.proposal_id = v_run.proposal_id and v.version_number = v_run.base_version;
  -- Every other part is taken from the saved version here, never from the request.
  v_sections := case when v_run.kind = 'section' then v_base.sections || p_sections else p_sections end;
  select * into v_saved from public.save_version(
    v_run.requested_by, v_run.proposal_id, v_run.base_version,
    case when v_run.kind = 'section' then 'regeneration' else 'generation' end,
    v_base.intake, v_sections,
    case when v_run.kind = 'section' then v_base.commercial_terms else p_terms end,
    v_base.sources,
    case when v_run.kind = 'section' then private.merge_flags(v_base.flags, p_flags,
      array(select k from unnest(v_parts) k where v_base.sections -> k is distinct from p_sections -> k)) else p_flags end);
  perform private.close_run(v_run, 'succeeded', null, p_usage, v_saved.version_id, private.section_hashes(v_sections));
  return query select 'succeeded'::text, v_saved.version_number;
end $$;

-- "create or replace" keeps the access rules of the replaced functions. Only the new one needs them.
revoke all on function private.merge_flags(jsonb, jsonb, text[]) from public, anon, authenticated, service_role;
