-- Phase 3, step 3.3: editing and regenerating one section, confirming the price and timeline,
-- and dismissing a flag with a reason.
--
--   * Every change is a new permanent version made by save_version, so ownership, the
--     expected-version check and superseding a pending approval work as they always did.
--   * Each function changes one kind of thing. Everything else is copied here, in the database,
--     from the version being changed, so a mistake in the app cannot alter it.
--   * The server runs the commitment checks and passes the flags in. The version it checked
--     is permanent, and is still the current one when the change is saved.
--   * Each function is safe to repeat after a lost reply.

alter table public.proposal_versions drop constraint proposal_versions_change_kind_check;
alter table public.proposal_versions add constraint proposal_versions_change_kind_check check (change_kind in (
  'intake', 'manual_edit', 'generation', 'regeneration', 'restore', 'confirmation', 'flag_review'));

-- SHA-256 of each part before the run. section_hashes holds the same after it.
alter table public.generation_runs add column base_section_hashes jsonb;
alter table public.generation_runs add constraint generation_runs_section_hashes
  check (kind = 'full' or base_section_hashes is not null);

-- ---------------------------------------------------------------- helpers

create function private.all_parts() returns text[]
language sql immutable set search_path = '' as $$
  select array['introduction', 'project_scope', 'recommended_approach', 'deliverables', 'timeline', 'pricing', 'next_steps']
$$;

-- The stored parts of a section that Claude writes. Null for anything else.
create function private.target_parts(p_section text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when p_section = 'proposed_solution' then array['project_scope', 'recommended_approach']
    when p_section in ('introduction', 'deliverables', 'next_steps') then array[p_section] end
$$;

-- As before, except that a run for one section vouches only for the parts it wrote. Its hashes
-- also cover the parts it left alone, and those may be a person's words.
create or replace function private.hand_edited_parts(p_proposal_id uuid, p_sections jsonb) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(h.key order by h.key), '{}')
  from jsonb_each_text(private.section_hashes(p_sections)) h
  where h.key not in ('timeline', 'pricing')
    and btrim(coalesce(p_sections ->> h.key, '')) <> ''
    and not exists (select 1 from public.generation_runs r
      where r.proposal_id = p_proposal_id and r.status = 'succeeded'
        and r.section_hashes ->> h.key = h.value
        and (r.kind = 'full' or h.key = any (private.target_parts(r.target_section))))
$$;

create or replace function private.close_run(
  p_run public.generation_runs, p_status text, p_error_code text, p_usage jsonb,
  p_version_id uuid default null, p_hashes jsonb default null
) returns void
language plpgsql set search_path = '' as $$
begin
  update public.generation_runs set
    status = p_status, error_code = p_error_code, finished_at = clock_timestamp(),
    measured_attempts = coalesce((p_usage ->> 'measured_attempts')::integer, 0),
    provider_request_id = p_usage ->> 'provider_request_id',
    elapsed_ms = (p_usage ->> 'elapsed_ms')::integer,
    input_tokens = (p_usage ->> 'input_tokens')::integer,
    output_tokens = (p_usage ->> 'output_tokens')::integer,
    cost_micros = (p_usage ->> 'cost_micros')::bigint,
    result_version_id = p_version_id, section_hashes = p_hashes
  where id = p_run.id;
  perform private.write_audit(p_run.requested_by, p_run.proposal_id, p_version_id, 'generation.' || p_status,
    jsonb_strip_nulls(jsonb_build_object('run_id', p_run.id, 'base_version', p_run.base_version, 'reason', p_error_code, 'section', p_run.target_section)));
end $$;

-- Locks the proposal and finds the version being changed. A repeat of the change that was just
-- saved is allowed through, so the caller can recognise it.
create function private.open_for_change(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_change_kind text,
  out base public.proposal_versions, out latest public.proposal_versions
)
language plpgsql set search_path = '' as $$
declare
  v_proposal public.proposals;
begin
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  select * into latest from public.proposal_versions v
  where v.proposal_id = p_proposal_id and v.version_number = v_proposal.current_version;
  if latest.version_number is distinct from p_expected_version
    and not (coalesce(latest.version_number = p_expected_version + 1, false)
      and latest.author_id = p_actor_id and latest.change_kind = p_change_kind)
  then
    raise exception 'VERSION_CONFLICT' using detail = format('Current version is %s.', v_proposal.current_version);
  end if;
  select * into base from public.proposal_versions v
  where v.proposal_id = p_proposal_id and v.version_number = p_expected_version;
  if exists (select 1 from unnest(private.all_parts()) k where btrim(coalesce(base.sections ->> k, '')) = '') then
    raise exception 'TEXT_NEEDED';
  end if;
end $$;

-- A flag is closed only by dismiss_flag. Any other change may keep an earlier dismissal exactly
-- as it was, but can never add or alter one.
create function private.check_dismissals(p_before jsonb, p_after jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(p_after) f where coalesce(f ->> 'status', 'open') <> 'open'
    and not exists (select 1 from jsonb_array_elements(p_before) b where b = f))
  then
    raise exception 'INVALID_FLAGS';
  end if;
end $$;

create function private.conflict(p_current integer) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception 'VERSION_CONFLICT' using detail = format('Current version is %s.', p_current);
end $$;

-- ---------------------------------------------------------------- generation, now for one section too

drop function public.start_generation(uuid, uuid, uuid, integer, text, bigint, boolean);

create function public.start_generation(
  p_actor_id uuid, p_proposal_id uuid, p_request_key uuid, p_expected_version integer,
  p_model text, p_reserve_micros bigint, p_replace_edited boolean default false,
  p_target_section text default null
) returns table (run_id uuid, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  c_per_hour constant integer := 10;
  c_per_day constant integer := 100;
  c_micros_per_day constant bigint := 5000000;
  v_proposal public.proposals;
  v_version public.proposal_versions;
  v_run public.generation_runs;
  v_parts text[];
  v_target text[] := private.target_parts(p_target_section);
begin
  if p_target_section is not null and v_target is null then raise exception 'INVALID_SECTIONS'; end if;
  -- Starts take turns, so two at once cannot both pass the last place under a limit.
  perform pg_advisory_xact_lock(727275);
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'salesperson') then
    raise exception 'NOT_ALLOWED' using detail = 'Only salespeople can generate text.';
  end if;

  select * into v_run from public.generation_runs r
  where r.requested_by = p_actor_id and r.request_key = p_request_key for update;
  if found then
    if v_run.proposal_id <> p_proposal_id or v_run.base_version is distinct from p_expected_version
      or v_run.target_section is distinct from p_target_section then
      raise exception 'KEY_REUSED';
    end if;
    if v_run.status = 'running' and clock_timestamp() >= v_run.expires_at then
      perform private.close_run(v_run, 'expired', null, null);
    end if;
    return query select v_run.id, 'existing'::text;
    return;
  end if;

  select * into v_run from public.generation_runs r
  where r.proposal_id = p_proposal_id and r.status = 'running' for update;
  if found then
    if clock_timestamp() < v_run.expires_at then raise exception 'GENERATION_ACTIVE'; end if;
    perform private.close_run(v_run, 'expired', null, null);
  end if;

  if v_proposal.current_version is distinct from p_expected_version then
    raise exception 'VERSION_CONFLICT' using detail = format('Current version is %s.', v_proposal.current_version);
  end if;
  select * into v_version from public.proposal_versions v
  where v.proposal_id = p_proposal_id and v.version_number = p_expected_version;

  select array_agg(k) into v_parts from unnest(array['client_name', 'company_name', 'client_needs_summary', 'project_scope']) k
  where btrim(coalesce(v_version.intake ->> k, '')) = '';
  if v_parts is not null then
    raise exception 'DETAILS_NEEDED' using detail = array_to_string(v_parts, ',');
  end if;
  if v_target is not null and exists (
    select 1 from unnest(private.all_parts()) k where btrim(coalesce(v_version.sections ->> k, '')) = '')
  then
    raise exception 'TEXT_NEEDED';
  end if;
  v_parts := private.hand_edited_parts(p_proposal_id, v_version.sections);
  -- Only the chosen section will be replaced, so only its words need confirming.
  if v_target is not null then
    v_parts := array(select k from unnest(v_parts) k where k = any (v_target));
  end if;
  if cardinality(v_parts) > 0 and not coalesce(p_replace_edited, false) then
    raise exception 'CONFIRM_REPLACE' using detail = array_to_string(v_parts, ',');
  end if;

  if (select count(*) from public.generation_runs r
      where r.requested_by = p_actor_id and r.created_at > now() - interval '1 hour') >= c_per_hour then
    raise exception 'LIMIT_HOURLY';
  end if;
  if (select count(*) from public.generation_runs r where r.created_at > now() - interval '24 hours') >= c_per_day then
    raise exception 'LIMIT_DAILY';
  end if;
  if private.recent_generation_cost() + 2 * p_reserve_micros > c_micros_per_day then
    raise exception 'LIMIT_SPEND';
  end if;

  insert into public.generation_runs (proposal_id, requested_by, request_key, kind, target_section, base_version, model, reserved_micros, expires_at, base_section_hashes)
  values (p_proposal_id, p_actor_id, p_request_key, case when p_target_section is null then 'full' else 'section' end,
    p_target_section, p_expected_version, p_model, p_reserve_micros, now() + interval '330 seconds', private.section_hashes(v_version.sections))
  returning * into v_run;
  perform private.write_audit(p_actor_id, p_proposal_id, null, 'generation.started',
    jsonb_strip_nulls(jsonb_build_object('run_id', v_run.id, 'base_version', p_expected_version, 'section', p_target_section)));
  return query select v_run.id, 'started'::text;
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
  if v_run.kind = 'section' then
    perform private.check_dismissals(v_base.flags, p_flags);
  end if;
  -- Every other part is taken from the saved version here, never from the request.
  v_sections := case when v_run.kind = 'section' then v_base.sections || p_sections else p_sections end;
  select * into v_saved from public.save_version(
    v_run.requested_by, v_run.proposal_id, v_run.base_version,
    case when v_run.kind = 'section' then 'regeneration' else 'generation' end,
    v_base.intake, v_sections,
    case when v_run.kind = 'section' then v_base.commercial_terms else p_terms end,
    v_base.sources, p_flags);
  perform private.close_run(v_run, 'succeeded', null, p_usage, v_saved.version_id, private.section_hashes(v_sections));
  return query select 'succeeded'::text, v_saved.version_number;
end $$;

-- ---------------------------------------------------------------- a person's changes

-- Replaces the words of one or more sections. Timeline and Pricing are never accepted here.
create function public.edit_sections(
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
  perform private.check_dismissals(v_base.flags, p_flags);

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'manual_edit',
    v_base.intake, v_sections, v_base.commercial_terms, v_base.sources, p_flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'sections.edited',
    jsonb_build_object('version', v_saved.version_number, 'sections', v_changed));
  return v_saved.version_number;
end $$;

-- Writes Timeline or Pricing again from the call details. The server builds the text and terms.
create function public.rebuild_section(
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
  perform private.check_dismissals(v_base.flags, p_flags);
  -- Rebuilding never confirms anything.
  if exists (select 1 from jsonb_array_elements(p_terms) t where t ->> 'status' = 'confirmed'
    and not exists (select 1 from jsonb_array_elements(v_base.commercial_terms) b where b = t))
  then
    raise exception 'TERM_CHANGED';
  end if;

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'regeneration',
    v_base.intake, v_sections, p_terms, v_base.sources, p_flags);
  -- No version_id, so only the owner reads it: a hash of an old price could be guessed from.
  perform private.write_audit(p_actor_id, p_proposal_id, null, 'section.rebuilt',
    jsonb_build_object('version', v_saved.version_number, 'section', p_section,
      'hashes_before', private.section_hashes(v_base.sections), 'hashes_after', private.section_hashes(v_sections)));
  return v_saved.version_number;
end $$;

-- Confirms the price or timeline, or withdraws that. p_value is what the person was looking at:
-- it must be the term as saved and also the value in the call details, or nothing is confirmed.
create function public.set_term_confirmed(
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
  perform private.check_dismissals(v_base.flags, p_flags);

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'confirmation',
    v_base.intake, v_base.sections, v_terms, v_base.sources, p_flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id,
    case when p_confirmed then 'term.confirmed' else 'term.withdrawn' end,
    jsonb_build_object('version', v_saved.version_number, 'term', p_term_id, 'value', p_value));
  return v_saved.version_number;
end $$;

-- Closes one blocking flag with a written reason. The flag stays with the version, with the
-- reason, who gave it and when, for the approver to read.
create function public.dismiss_flag(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_flag_id text, p_reason text
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_flag jsonb;
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^\s+|\s+$', '', 'g');
  v_flags jsonb;
  v_saved record;
begin
  select * into v from private.open_for_change(p_actor_id, p_proposal_id, p_expected_version, 'flag_review');
  v_base := v.base;
  v_latest := v.latest;
  if length(v_reason) not between 10 and 1000 then raise exception 'REASON_REQUIRED'; end if;
  if v_latest.version_number <> p_expected_version then
    if exists (select 1 from jsonb_array_elements(v_latest.flags) f
      where f ->> 'id' = p_flag_id and f ->> 'status' = 'dismissed' and f ->> 'reason' = v_reason)
      and exists (select 1 from jsonb_array_elements(v_base.flags) f where f ->> 'id' = p_flag_id and f ->> 'status' = 'open')
    then
      return v_latest.version_number;
    end if;
    perform private.conflict(v_latest.version_number);
  end if;
  select f into v_flag from jsonb_array_elements(v_base.flags) f
  where f ->> 'id' = p_flag_id and f ->> 'status' = 'open' and coalesce((f ->> 'blocking')::boolean, true);
  if v_flag is null then raise exception 'FLAG_NOT_OPEN'; end if;

  select jsonb_agg(case when f.flag = v_flag then f.flag || jsonb_build_object(
      'status', 'dismissed', 'reason', v_reason, 'dismissed_at', now(), 'dismissed_by', p_actor_id,
      'dismissed_name', (select p.full_name from public.profiles p where p.id = p_actor_id))
    else f.flag end order by f.position)
  into v_flags from jsonb_array_elements(v_base.flags) with ordinality as f(flag, position);

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'flag_review',
    v_base.intake, v_base.sections, v_base.commercial_terms, v_base.sources, v_flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'flag.dismissed',
    jsonb_build_object('version', v_saved.version_number, 'flag_id', p_flag_id,
      'section', v_flag ->> 'section', 'text', v_flag ->> 'text', 'reason', v_reason));
  return v_saved.version_number;
end $$;

-- ---------------------------------------------------------------- access

revoke all on function
  private.all_parts(), private.target_parts(text), private.hand_edited_parts(uuid, jsonb),
  private.close_run(public.generation_runs, text, text, jsonb, uuid, jsonb),
  private.open_for_change(uuid, uuid, integer, text), private.conflict(integer),
  private.check_dismissals(jsonb, jsonb),
  public.start_generation(uuid, uuid, uuid, integer, text, bigint, boolean, text),
  public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb),
  public.edit_sections(uuid, uuid, integer, jsonb, jsonb),
  public.rebuild_section(uuid, uuid, integer, text, text, jsonb, jsonb, boolean),
  public.set_term_confirmed(uuid, uuid, integer, text, jsonb, boolean, jsonb),
  public.dismiss_flag(uuid, uuid, integer, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.start_generation(uuid, uuid, uuid, integer, text, bigint, boolean, text),
  public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb),
  public.edit_sections(uuid, uuid, integer, jsonb, jsonb),
  public.rebuild_section(uuid, uuid, integer, text, text, jsonb, jsonb, boolean),
  public.set_term_confirmed(uuid, uuid, integer, text, jsonb, boolean, jsonb),
  public.dismiss_flag(uuid, uuid, integer, text, text)
  to service_role;
