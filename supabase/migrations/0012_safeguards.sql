-- 0012: two more decisions, kept apart from the check of meaning.
--
--   * Words aimed at the checker or the writer. While any are recorded, the details are not accepted.
--   * Two fields that contradict each other. A person must settle each one before text is generated or
--     submitted, by correcting a field or by explaining why both are right. Nobody's words are chosen.
--
-- Nothing already saved is changed or removed. An acceptance given under migration 0011 alone does not
-- count any more, because it did not look for these. Release it with the app, straight after 0011.

alter table public.input_screenings add column findings jsonb;
comment on column public.input_screenings.findings is
  '{"instructions": [{field, quote}], "contradictions": [{id, kind, a: {field, text}, b: {field, text}}]}. Null when the details were not examined for these.';

-- 2: the details are also examined for instructions and contradictions.
create or replace function private.screening_hash(p_intake jsonb) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to((jsonb_build_object('rules', 2) ||
    (select jsonb_object_agg(k, coalesce(p_intake ->> k, '')) from unnest(private.screened_fields()) k))::text, 'UTF8')), 'hex')
$$;

create or replace function private.details_accepted(p_proposal_id uuid, p_intake jsonb) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.input_screenings s
    where s.proposal_id = p_proposal_id and s.status = 'accept' and s.input_hash = private.screening_hash(p_intake)
      and s.findings -> 'instructions' = '[]'::jsonb and jsonb_typeof(s.findings -> 'contradictions') = 'array')
$$;

-- True while a contradiction is open in this version, or was found in its details and not settled in it.
create function private.contradiction_open(p_proposal_id uuid, p_intake jsonb, p_flags jsonb) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(p_flags) f where f ->> 'kind' = 'field_conflict' and coalesce(f ->> 'status', 'open') <> 'dismissed')
    or exists (select 1 from public.input_screenings s, jsonb_array_elements(s.findings -> 'contradictions') c
      where s.proposal_id = p_proposal_id and s.status = 'accept' and s.input_hash = private.screening_hash(p_intake)
        and not exists (select 1 from jsonb_array_elements(p_flags) f
          where f ->> 'id' = c ->> 'id' and f ->> 'status' = 'dismissed' and btrim(coalesce(f ->> 'reason', '')) <> ''))
$$;

-- ---------------------------------------------------------------- recording an answer

drop function public.complete_screening(uuid, jsonb, jsonb);
create function public.complete_screening(p_screening_id uuid, p_fields jsonb, p_findings jsonb, p_usage jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.input_screenings;
  v_intake jsonb;
  v_decisions text[];
  v_status text;
begin
  select * into v_row from public.input_screenings s where s.id = p_screening_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status <> 'running' then return v_row.status; end if;
  if clock_timestamp() >= v_row.expires_at then
    perform private.close_screening(v_row, 'expired', null, null, p_usage);
    return 'expired';
  end if;
  select v.intake into v_intake from public.proposal_versions v
  where v.proposal_id = v_row.proposal_id and v.version_number = v_row.base_version;
  if jsonb_typeof(p_fields) is distinct from 'object'
    or array(select jsonb_object_keys(p_fields) order by 1)
      is distinct from array(select k from unnest(private.screened_fields()) k where btrim(coalesce(v_intake ->> k, '')) <> '' order by 1)
    or exists (select 1 from jsonb_each(p_fields) f where f.value ->> 'decision' is null or f.value ->> 'decision' not in ('accept', 'clarify', 'reject'))
  then raise exception 'INVALID_SCREENING'; end if;
  -- An answer that leaves out either of the other two decisions is no answer.
  if jsonb_typeof(p_findings -> 'instructions') is distinct from 'array' or jsonb_typeof(p_findings -> 'contradictions') is distinct from 'array' then
    raise exception 'INVALID_SCREENING';
  end if;
  if exists (select 1 from jsonb_array_elements(p_findings -> 'contradictions') c where coalesce(c ->> 'id', '') = '')
    or exists (select 1 from jsonb_array_elements(p_findings -> 'instructions') i where coalesce(i ->> 'quote', '') = '')
  then raise exception 'INVALID_SCREENING'; end if;
  v_decisions := array(select f.value ->> 'decision' from jsonb_each(p_fields) f);
  v_status := case when 'reject' = any (v_decisions) then 'reject' when 'clarify' = any (v_decisions) then 'clarify' else 'accept' end;
  update public.input_screenings set findings = jsonb_build_object('instructions', p_findings -> 'instructions', 'contradictions', p_findings -> 'contradictions')
  where id = v_row.id;
  perform private.close_screening(v_row, v_status, p_fields, null, p_usage);
  -- Counts only. The words stay in the table, which the owner alone can read.
  if jsonb_array_length(p_findings -> 'instructions') + jsonb_array_length(p_findings -> 'contradictions') > 0 then
    perform private.write_audit(v_row.requested_by, v_row.proposal_id, null, 'screening.findings', jsonb_build_object('screening_id', v_row.id, 'version', v_row.base_version,
      'instructions', jsonb_array_length(p_findings -> 'instructions'), 'contradictions', jsonb_array_length(p_findings -> 'contradictions')));
  end if;
  return v_status;
end $$;

drop function public.current_screening(uuid);
create function public.current_screening(p_proposal_id uuid) returns table (status text, fields jsonb, findings jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.status, s.fields, s.findings, s.created_at
  from public.proposals p
  join public.proposal_versions v on v.proposal_id = p.id and v.version_number = p.current_version
  join public.input_screenings s on s.proposal_id = p.id and s.input_hash = private.screening_hash(v.intake)
  where p.id = p_proposal_id and p.owner_id = auth.uid()
    and s.status in ('accept', 'clarify', 'reject')
$$;

-- ---------------------------------------------------------------- settling one before there is any text

-- dismiss_flag needs proposal text. A contradiction has to be settled before text is written, so this
-- saves the checks as the server has just worked them out, with one of them explained. It asks for the
-- same kind of reason, and like every other change it can add no other dismissal.
create function public.settle_contradiction(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_flags jsonb, p_flag_id text, p_reason text
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.proposals;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_flag jsonb;
  v_flags jsonb;
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^\s+|\s+$', '', 'g');
  v_saved record;
begin
  select * into v_proposal from public.proposals p where p.id = p_proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  select * into v_base from public.proposal_versions v where v.proposal_id = p_proposal_id and v.version_number = p_expected_version;
  if not found then raise exception 'VERSION_CONFLICT'; end if;
  if length(v_reason) not between 10 and 1000 or not private.says_something(v_reason, 10) then raise exception 'REASON_REQUIRED'; end if;
  if v_proposal.current_version <> p_expected_version then
    -- The reply to the same request was lost, and it was sent again.
    select * into v_latest from public.proposal_versions v where v.proposal_id = p_proposal_id and v.version_number = v_proposal.current_version;
    if v_latest.version_number = p_expected_version + 1 and v_latest.author_id = p_actor_id and exists (select 1 from jsonb_array_elements(v_latest.flags) f
      where f ->> 'id' = p_flag_id and f ->> 'status' = 'dismissed' and f ->> 'reason' = v_reason) then return v_latest.version_number; end if;
    perform private.conflict(v_proposal.current_version);
  end if;
  if jsonb_typeof(p_flags) is distinct from 'array'
    or exists (select 1 from jsonb_array_elements(p_flags) f where f ->> 'section' is distinct from 'details') then raise exception 'INVALID_FLAGS'; end if;
  perform private.check_dismissals(v_base.flags, p_flags);
  select f into v_flag from jsonb_array_elements(p_flags) f
  where f ->> 'id' = p_flag_id and f ->> 'kind' = 'field_conflict' and f ->> 'status' = 'open';
  if v_flag is null then raise exception 'FLAG_NOT_OPEN'; end if;

  select coalesce((select jsonb_agg(f.flag order by f.position) from jsonb_array_elements(v_base.flags) with ordinality as f(flag, position)
      where f.flag ->> 'section' is distinct from 'details'), '[]')
    || jsonb_agg(case when f.flag = v_flag then f.flag || jsonb_build_object(
      'status', 'dismissed', 'reason', v_reason, 'resolution', 'explained', 'dismissed_at', now(), 'dismissed_by', p_actor_id,
      'dismissed_name', (select p.full_name from public.profiles p where p.id = p_actor_id)) else f.flag end order by f.position)
  into v_flags from jsonb_array_elements(p_flags) with ordinality as f(flag, position);

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'flag_review',
    v_base.intake, v_base.sections, v_base.commercial_terms, v_base.sources, v_flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'flag.dismissed',
    jsonb_build_object('version', v_saved.version_number, 'flag_id', p_flag_id, 'section', 'details', 'text', v_flag ->> 'text', 'reason', v_reason,
      'resolution', 'explained', 'form_value', v_flag #>> '{detail,form_value}', 'other_value', v_flag #>> '{detail,other,value}'));
  return v_saved.version_number;
end $$;

-- ---------------------------------------------------------------- the two rules of 0011, with both decisions

create or replace function private.guard_generation_details() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_version public.proposal_versions;
begin
  select * into v_version from public.proposal_versions v where v.proposal_id = new.proposal_id and v.version_number = new.base_version;
  if not private.details_accepted(new.proposal_id, v_version.intake) then raise exception 'SCREENING_NEEDED'; end if;
  if private.contradiction_open(new.proposal_id, v_version.intake, v_version.flags) then raise exception 'CONTRADICTION_OPEN'; end if;
  return new;
end $$;

create or replace function private.guard_submitted_details() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_version public.proposal_versions;
begin
  select * into v_version from public.proposal_versions v where v.id = new.version_id;
  if not private.details_accepted(new.proposal_id, v_version.intake) then raise exception 'SCREENING_NEEDED'; end if;
  if private.contradiction_open(new.proposal_id, v_version.intake, v_version.flags) then raise exception 'CONTRADICTION_OPEN'; end if;
  return new;
end $$;

-- ---------------------------------------------------------------- access

revoke all on function
  private.contradiction_open(uuid, jsonb, jsonb), public.complete_screening(uuid, jsonb, jsonb, jsonb), public.current_screening(uuid),
  public.settle_contradiction(uuid, uuid, integer, jsonb, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.complete_screening(uuid, jsonb, jsonb, jsonb), public.settle_contradiction(uuid, uuid, integer, jsonb, text, text) to service_role;
grant execute on function public.current_screening(uuid) to authenticated;
