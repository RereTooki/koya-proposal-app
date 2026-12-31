-- Phase 3: a record of every request for Claude to write proposal text.
--
-- A run is reserved here before Claude is called and closed here afterwards, so nothing about
-- it lives only in the server's memory. If the server stops, the run expires.
--
--   * Only the server may start, continue or close a run. Browsers can only read.
--   * Each function checks the owner, locks the proposal, and writes its audit entry in the
--     same transaction as its change.
--   * No function here can submit, approve, export or send a proposal.

create table public.generation_runs (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  -- One key per click. A repeated request finds the first run.
  request_key uuid not null,
  kind text not null default 'full' check (kind in ('full', 'section')),
  target_section text check (target_section in ('introduction', 'proposed_solution', 'deliverables', 'next_steps')),
  base_version integer not null check (base_version > 0),
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed', 'expired', 'discarded')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  finished_at timestamptz,
  model text not null check (model ~ '^[a-z0-9.-]{1,80}$'),
  -- Calls made to Claude, and how many of them reported what they used.
  attempts integer not null default 0 check (attempts between 0 and 2),
  measured_attempts integer not null default 0 check (measured_attempts >= 0),
  -- The most one call could cost. It counts towards the daily limit until the real cost is known.
  reserved_micros bigint not null check (reserved_micros > 0),
  provider_request_id text check (length(provider_request_id) <= 100),
  elapsed_ms integer check (elapsed_ms >= 0),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  -- Millionths of a US dollar, for the measured calls. Null means not known. It never means free.
  cost_micros bigint check (cost_micros >= 0),
  -- A short code only. Never the provider's own message, which could quote client text.
  error_code text check (error_code ~ '^[a-z_]{1,40}$'),
  -- SHA-256 of each part of the text this run produced.
  section_hashes jsonb,
  result_version_id uuid,
  unique (requested_by, request_key),
  foreign key (result_version_id, proposal_id) references public.proposal_versions (id, proposal_id) on delete restrict,
  check ((kind = 'section') = (target_section is not null)),
  check ((status = 'running') = (finished_at is null)),
  check ((status = 'succeeded') = (result_version_id is not null)),
  check ((status = 'succeeded') = (section_hashes is not null)),
  check ((status in ('failed', 'discarded')) = (error_code is not null)),
  check (measured_attempts <= attempts),
  check ((measured_attempts = 0) = (cost_micros is null))
);

create unique index generation_runs_one_active on public.generation_runs (proposal_id) where status = 'running';
create index generation_runs_proposal_idx on public.generation_runs (proposal_id, created_at desc);
create index generation_runs_requester_idx on public.generation_runs (requested_by, created_at desc);
create index generation_runs_created_idx on public.generation_runs (created_at desc);

create trigger generation_runs_no_delete before delete on public.generation_runs
  for each row execute function private.block_change();
create trigger generation_runs_finished_permanent before update on public.generation_runs
  for each row when (old.status <> 'running') execute function private.block_change();

-- ---------------------------------------------------------------- helpers

create function private.section_hashes(p_sections jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, encode(sha256(convert_to(value, 'UTF8')), 'hex')), '{}')
  from jsonb_each_text(p_sections)
$$;

-- Parts whose text no successful run produced, so a person wrote or changed them.
-- The app writes Timeline and Pricing itself, so those are never a person's words.
create function private.hand_edited_parts(p_proposal_id uuid, p_sections jsonb) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(h.key order by h.key), '{}')
  from jsonb_each_text(private.section_hashes(p_sections)) h
  where h.key not in ('timeline', 'pricing')
    and btrim(coalesce(p_sections ->> h.key, '')) <> ''
    and not exists (select 1 from public.generation_runs r
      where r.proposal_id = p_proposal_id and r.status = 'succeeded'
        and r.section_hashes ->> h.key = h.value)
$$;

-- What the last 24 hours could have cost. Calls whose cost is not known count at their maximum.
create function private.recent_generation_cost() returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(coalesce(r.cost_micros, 0) + r.reserved_micros *
    case when r.status = 'running' then 2 else r.attempts - r.measured_attempts end), 0)::bigint
  from public.generation_runs r where r.created_at > now() - interval '24 hours'
$$;

-- Closes a run that is still open. The caller must already hold the proposal lock.
create function private.close_run(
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
    jsonb_strip_nulls(jsonb_build_object('run_id', p_run.id, 'base_version', p_run.base_version, 'reason', p_error_code)));
end $$;

-- A reply for a run that is already closed changes nothing, but what it cost is kept.
create function private.note_late_result(p_run public.generation_runs, p_usage jsonb) returns void
language sql set search_path = '' as $$
  select private.write_audit(p_run.requested_by, p_run.proposal_id, null, 'generation.late_result',
    jsonb_build_object('run_id', p_run.id, 'usage', p_usage))
$$;

-- Locks the proposal first and then the run, in the same order everywhere.
create function private.lock_run(p_run_id uuid) returns public.generation_runs
language plpgsql set search_path = '' as $$
declare
  v_run public.generation_runs;
begin
  perform 1 from public.proposals p
  where p.id = (select r.proposal_id from public.generation_runs r where r.id = p_run_id) for update;
  select * into v_run from public.generation_runs r where r.id = p_run_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  return v_run;
end $$;

-- ---------------------------------------------------------------- server functions

-- Reserves a run, or finds the one this key already made. Claude may be called only after
-- the outcome 'started'.
create function public.start_generation(
  p_actor_id uuid, p_proposal_id uuid, p_request_key uuid, p_expected_version integer,
  p_model text, p_reserve_micros bigint, p_replace_edited boolean default false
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
begin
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
    if v_run.proposal_id <> p_proposal_id or v_run.base_version is distinct from p_expected_version then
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
  v_parts := private.hand_edited_parts(p_proposal_id, v_version.sections);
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

  insert into public.generation_runs (proposal_id, requested_by, request_key, base_version, model, reserved_micros, expires_at)
  values (p_proposal_id, p_actor_id, p_request_key, p_expected_version, p_model, p_reserve_micros, now() + interval '330 seconds')
  returning * into v_run;
  perform private.write_audit(p_actor_id, p_proposal_id, null, 'generation.started',
    jsonb_build_object('run_id', v_run.id, 'base_version', p_expected_version));
  return query select v_run.id, 'started'::text;
end $$;

-- Called immediately before each call to Claude. Any answer except 'running' means do not call.
create function public.begin_generation_attempt(p_run_id uuid, p_usage jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.generation_runs := private.lock_run(p_run_id);
begin
  if v_run.status <> 'running' then return v_run.status; end if;
  if clock_timestamp() >= v_run.expires_at then
    perform private.close_run(v_run, 'expired', null, p_usage);
    return 'expired';
  end if;
  if (select current_version from public.proposals where id = v_run.proposal_id) <> v_run.base_version then
    perform private.close_run(v_run, 'discarded', 'edited_during_generation', p_usage);
    return 'discarded';
  end if;
  update public.generation_runs set attempts = attempts + 1 where id = p_run_id;
  return 'running';
end $$;

-- Saves the text as one new version and closes the run, or discards the text if the run
-- expired or the proposal changed. Repeating it after a lost reply finds the first result.
create function public.complete_generation(p_run_id uuid, p_sections jsonb, p_terms jsonb, p_flags jsonb, p_usage jsonb)
returns table (outcome text, version_number integer)
language plpgsql security definer set search_path = '' as $$
declare
  c_parts constant text[] := array['introduction', 'project_scope', 'recommended_approach', 'deliverables', 'timeline', 'pricing', 'next_steps'];
  v_run public.generation_runs := private.lock_run(p_run_id);
  v_proposal public.proposals;
  v_base public.proposal_versions;
  v_saved record;
begin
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
      is distinct from (select array_agg(k order by k) from unnest(c_parts) k)
    or exists (select 1 from jsonb_each(p_sections) e where jsonb_typeof(e.value) <> 'string' or btrim(e.value #>> '{}') = '')
  then
    raise exception 'INVALID_SECTIONS';
  end if;

  select * into v_base from public.proposal_versions v
  where v.proposal_id = v_run.proposal_id and v.version_number = v_run.base_version;
  select * into v_saved from public.save_version(
    v_run.requested_by, v_run.proposal_id, v_run.base_version, 'generation',
    v_base.intake, p_sections, p_terms, v_base.sources, p_flags);
  perform private.close_run(v_run, 'succeeded', null, p_usage, v_saved.version_id, private.section_hashes(p_sections));
  return query select 'succeeded'::text, v_saved.version_number;
end $$;

create function public.fail_generation(p_run_id uuid, p_error_code text, p_usage jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.generation_runs := private.lock_run(p_run_id);
begin
  if v_run.status = 'failed' then return 'failed'; end if;
  if v_run.status <> 'running' then
    perform private.note_late_result(v_run, p_usage);
    return v_run.status;
  end if;
  if clock_timestamp() >= v_run.expires_at then
    perform private.close_run(v_run, 'expired', null, p_usage);
    return 'expired';
  end if;
  perform private.close_run(v_run, 'failed', p_error_code, p_usage);
  return 'failed';
end $$;

-- Called whenever the owner looks, so an interrupted run is closed without a scheduled job.
create function public.expire_generation(p_actor_id uuid, p_proposal_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.generation_runs;
begin
  perform 1 from public.proposals where id = p_proposal_id and owner_id = p_actor_id for update;
  if not found then return false; end if;
  select * into v_run from public.generation_runs r
  where r.proposal_id = p_proposal_id and r.status = 'running' and r.expires_at <= clock_timestamp() for update;
  if not found then return false; end if;
  perform private.close_run(v_run, 'expired', null, null);
  return true;
end $$;

-- ---------------------------------------------------------------- access

alter table public.generation_runs enable row level security;
-- The owner of the proposal only. Being an approver gives no access.
create policy generation_runs_read on public.generation_runs for select to authenticated
  using (private.owns_proposal(proposal_id));

revoke all on public.generation_runs from public, anon, authenticated, service_role;
grant select on public.generation_runs to authenticated, service_role;

revoke all on function
  private.section_hashes(jsonb), private.hand_edited_parts(uuid, jsonb), private.recent_generation_cost(),
  private.close_run(public.generation_runs, text, text, jsonb, uuid, jsonb),
  private.note_late_result(public.generation_runs, jsonb), private.lock_run(uuid),
  public.start_generation(uuid, uuid, uuid, integer, text, bigint, boolean),
  public.begin_generation_attempt(uuid, jsonb),
  public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb),
  public.fail_generation(uuid, text, jsonb),
  public.expire_generation(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.start_generation(uuid, uuid, uuid, integer, text, bigint, boolean),
  public.begin_generation_attempt(uuid, jsonb),
  public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb),
  public.fail_generation(uuid, text, jsonb),
  public.expire_generation(uuid, uuid)
  to service_role;
