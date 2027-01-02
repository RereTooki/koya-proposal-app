-- 0011: a check of meaning before any text is generated or submitted.
--
-- Adds one table, its functions, and one rule on each of two existing tables. Nothing already saved
-- is changed or removed, and no existing function is replaced. From now on a new generation run or a
-- new submission needs an accepted check of exactly the details it uses. Runs, submissions and
-- approvals made earlier keep their standing. Release it together with the app that runs the check:
-- the older app cannot generate or submit once these rules are in place.

-- ---------------------------------------------------------------- table

create table public.input_screenings (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  base_version integer not null check (base_version > 0),
  -- What was checked. Worked out here from the saved version, never sent by the app.
  input_hash text not null check (input_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'running' check (status in ('running', 'accept', 'clarify', 'reject', 'failed', 'expired')),
  -- One decision for each field that holds text: {"project_scope": {"decision", "reason", "evidence", "suggestions"}}.
  fields jsonb,
  model text not null check (model ~ '^[a-z0-9.-]{1,80}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 seconds',
  finished_at timestamptz,
  -- Kept apart from generation_runs, so that the two costs are never mixed.
  reserved_micros bigint not null check (reserved_micros > 0),
  provider_request_id text check (length(provider_request_id) <= 100),
  elapsed_ms integer check (elapsed_ms >= 0),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  -- Null means not known. It never means free.
  cost_micros bigint check (cost_micros >= 0),
  error_code text check (error_code ~ '^[a-z_]{1,40}$'),
  check ((status = 'running') = (finished_at is null)),
  check ((status in ('accept', 'clarify', 'reject')) = (fields is not null)),
  check ((status = 'failed') = (error_code is not null))
);

-- The same details are never checked twice at once, and never again once there is an answer.
create unique index input_screenings_one_answer on public.input_screenings (proposal_id, input_hash)
  where status in ('running', 'accept', 'clarify', 'reject');
create index input_screenings_requester_idx on public.input_screenings (requested_by, created_at desc);
create index input_screenings_created_idx on public.input_screenings (created_at desc);

create trigger input_screenings_no_delete before delete on public.input_screenings
  for each row execute function private.block_change();
create trigger input_screenings_finished_permanent before update on public.input_screenings
  for each row when (old.status <> 'running') execute function private.block_change();

-- ---------------------------------------------------------------- helpers

create function private.screened_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['client_needs_summary', 'project_scope', 'goals_and_objectives', 'recommended_services']
$$;

-- Changes with any character of the four fields. 'rules' is raised when the meaning of an answer changes.
create function private.screening_hash(p_intake jsonb) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to((jsonb_build_object('rules', 1) ||
    (select jsonb_object_agg(k, coalesce(p_intake ->> k, '')) from unnest(private.screened_fields()) k))::text, 'UTF8')), 'hex')
$$;

create function private.details_accepted(p_proposal_id uuid, p_intake jsonb) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.input_screenings s
    where s.proposal_id = p_proposal_id and s.status = 'accept' and s.input_hash = private.screening_hash(p_intake))
$$;

-- The caller must already hold the row.
create function private.close_screening(p_row public.input_screenings, p_status text, p_fields jsonb, p_error_code text, p_usage jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  update public.input_screenings set
    status = p_status, fields = p_fields, error_code = p_error_code, finished_at = clock_timestamp(),
    provider_request_id = p_usage ->> 'provider_request_id',
    elapsed_ms = (p_usage ->> 'elapsed_ms')::integer,
    input_tokens = (p_usage ->> 'input_tokens')::integer,
    output_tokens = (p_usage ->> 'output_tokens')::integer,
    cost_micros = (p_usage ->> 'cost_micros')::bigint
  where id = p_row.id;
  perform private.write_audit(p_row.requested_by, p_row.proposal_id, null, 'screening.' || p_status,
    jsonb_strip_nulls(jsonb_build_object('screening_id', p_row.id, 'version', p_row.base_version, 'reason', p_error_code,
      'fields', (select jsonb_object_agg(f.key, f.value ->> 'decision') from jsonb_each(p_fields) f))));
end $$;

-- ---------------------------------------------------------------- server functions

-- Finds the answer for these exact details, or reserves one check. Claude may be called only after
-- the outcome 'started'.
create function public.start_screening(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_model text, p_reserve_micros bigint
) returns table (screening_id uuid, outcome text, status text, fields jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  c_per_hour constant integer := 30;
  c_per_day constant integer := 300;
  c_micros_per_day constant bigint := 500000;
  v_proposal public.proposals;
  v_intake jsonb;
  v_hash text;
  v_row public.input_screenings;
begin
  -- Starts take turns, so two at once cannot both pass the last place under a limit.
  perform pg_advisory_xact_lock(727276);
  select * into v_proposal from public.proposals p where p.id = p_proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_actor_id and p.role = 'salesperson') then
    raise exception 'NOT_ALLOWED' using detail = 'Only salespeople can check details.';
  end if;
  select v.intake into v_intake from public.proposal_versions v
  where v.proposal_id = p_proposal_id and v.version_number = p_expected_version;
  if not found then raise exception 'VERSION_CONFLICT'; end if;
  v_hash := private.screening_hash(v_intake);

  select * into v_row from public.input_screenings s
  where s.proposal_id = p_proposal_id and s.input_hash = v_hash and s.status in ('running', 'accept', 'clarify', 'reject') for update;
  if found then
    if v_row.status <> 'running' then
      return query select v_row.id, 'cached'::text, v_row.status, v_row.fields;
      return;
    end if;
    if clock_timestamp() < v_row.expires_at then
      return query select v_row.id, 'running'::text, v_row.status, null::jsonb;
      return;
    end if;
    perform private.close_screening(v_row, 'expired', null, null, null);
  end if;

  if v_proposal.current_version is distinct from p_expected_version then
    raise exception 'VERSION_CONFLICT' using detail = format('Current version is %s.', v_proposal.current_version);
  end if;
  if btrim(coalesce(v_intake ->> 'client_needs_summary', '')) = '' or btrim(coalesce(v_intake ->> 'project_scope', '')) = '' then
    raise exception 'DETAILS_NEEDED';
  end if;

  if (select count(*) from public.input_screenings s where s.requested_by = p_actor_id and s.created_at > now() - interval '1 hour') >= c_per_hour
    or (select count(*) from public.input_screenings s where s.created_at > now() - interval '24 hours') >= c_per_day
    -- A check whose cost is not known counts at its maximum.
    or (select coalesce(sum(coalesce(s.cost_micros, s.reserved_micros)), 0) from public.input_screenings s
        where s.created_at > now() - interval '24 hours') + p_reserve_micros > c_micros_per_day
  then raise exception 'SCREENING_LIMIT'; end if;

  insert into public.input_screenings (proposal_id, requested_by, base_version, input_hash, model, reserved_micros)
  values (p_proposal_id, p_actor_id, p_expected_version, v_hash, p_model, p_reserve_micros) returning * into v_row;
  return query select v_row.id, 'started'::text, v_row.status, null::jsonb;
end $$;

-- Records an answer. The overall decision is worked out here as the worst of the fields, so one good
-- field cannot hide a bad one. An answer that misses a field, or adds one, is refused.
create function public.complete_screening(p_screening_id uuid, p_fields jsonb, p_usage jsonb) returns text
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
  v_decisions := array(select f.value ->> 'decision' from jsonb_each(p_fields) f);
  v_status := case when 'reject' = any (v_decisions) then 'reject' when 'clarify' = any (v_decisions) then 'clarify' else 'accept' end;
  perform private.close_screening(v_row, v_status, p_fields, null, p_usage);
  return v_status;
end $$;

-- A check that gave no usable answer. It is never an acceptance, and it is not kept as an answer.
create function public.fail_screening(p_screening_id uuid, p_error_code text, p_usage jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.input_screenings;
begin
  select * into v_row from public.input_screenings s where s.id = p_screening_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status <> 'running' then return v_row.status; end if;
  perform private.close_screening(v_row, 'failed', null, p_error_code, p_usage);
  return 'failed';
end $$;

-- The answer for the details as they are now, for their owner. No row means they have not been checked.
create function public.current_screening(p_proposal_id uuid) returns table (status text, fields jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.status, s.fields, s.created_at
  from public.proposals p
  join public.proposal_versions v on v.proposal_id = p.id and v.version_number = p.current_version
  join public.input_screenings s on s.proposal_id = p.id and s.input_hash = private.screening_hash(v.intake)
  where p.id = p_proposal_id and p.owner_id = auth.uid()
    and s.status in ('accept', 'clarify', 'reject')
$$;

-- ---------------------------------------------------------------- the two rules

-- No cost is reserved for writing, and nothing is submitted, until these details have been accepted.
-- As rules on the tables themselves they hold whichever function adds the row.
create function private.guard_generation_details() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.details_accepted(new.proposal_id, (select v.intake from public.proposal_versions v
    where v.proposal_id = new.proposal_id and v.version_number = new.base_version)) then raise exception 'SCREENING_NEEDED'; end if;
  return new;
end $$;
create trigger generation_runs_details_accepted before insert on public.generation_runs
  for each row execute function private.guard_generation_details();

create function private.guard_submitted_details() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.details_accepted(new.proposal_id, (select v.intake from public.proposal_versions v where v.id = new.version_id))
  then raise exception 'SCREENING_NEEDED'; end if;
  return new;
end $$;
create trigger approval_requests_details_accepted before insert on public.approval_requests
  for each row execute function private.guard_submitted_details();

-- ---------------------------------------------------------------- access

alter table public.input_screenings enable row level security;
-- The owner of the proposal only, as for generation runs.
create policy input_screenings_read on public.input_screenings for select to authenticated
  using (private.owns_proposal(proposal_id));
revoke all on public.input_screenings from public, anon, authenticated, service_role;
grant select on public.input_screenings to authenticated, service_role;

revoke all on function
  private.screened_fields(), private.screening_hash(jsonb), private.details_accepted(uuid, jsonb),
  private.close_screening(public.input_screenings, text, jsonb, text, jsonb),
  private.guard_generation_details(), private.guard_submitted_details(),
  public.start_screening(uuid, uuid, integer, text, bigint), public.complete_screening(uuid, jsonb, jsonb),
  public.fail_screening(uuid, text, jsonb), public.current_screening(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.start_screening(uuid, uuid, integer, text, bigint), public.complete_screening(uuid, jsonb, jsonb),
  public.fail_screening(uuid, text, jsonb) to service_role;
grant execute on function public.current_screening(uuid) to authenticated;
