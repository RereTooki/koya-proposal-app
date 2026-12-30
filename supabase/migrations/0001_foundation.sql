-- Phase 1: users, proposals, immutable versions, approvals and audit history.
--
-- Access model
--   * Browsers (role "authenticated") can only READ rows allowed by row-level security.
--     They have no insert, update or delete rights on any table.
--   * Approval decisions are functions that identify the caller with auth.uid().
--   * Content is saved by server-only functions, because the server must run the
--     commitment checks first. They still verify the owner themselves.
--   * Each function writes its audit entry in the same transaction as its change,
--     so if the audit entry fails, the change is undone.
--
-- Errors raised for the app use SQLSTATE P0001, with a stable code as the message.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (btrim(full_name) <> ''),
  role text not null default 'salesperson' check (role in ('salesperson', 'approver')),
  created_at timestamptz not null default now()
);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  submission_key uuid not null,
  client_name text not null,
  company_name text not null,
  status text not null default 'draft' check (status in (
    'draft', 'needs_clarification', 'ready_for_review',
    'pending_approval', 'approved', 'rejected')),
  current_version integer not null default 1 check (current_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, submission_key)
);

create table public.proposal_versions (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  version_number integer not null check (version_number > 0),
  author_id uuid not null references public.profiles (id) on delete restrict,
  change_kind text not null check (change_kind in (
    'intake', 'manual_edit', 'generation', 'regeneration', 'restore')),
  intake jsonb not null check (jsonb_typeof(intake) = 'object'),
  sections jsonb not null default '{}' check (jsonb_typeof(sections) = 'object'),
  commercial_terms jsonb not null default '[]' check (jsonb_typeof(commercial_terms) = 'array'),
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  flags jsonb not null default '[]' check (jsonb_typeof(flags) = 'array'),
  content_hash text not null,
  created_at timestamptz not null default now(),
  unique (proposal_id, version_number),
  unique (id, proposal_id)
);

create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null,
  version_id uuid not null unique,
  content_hash text not null,
  checklist jsonb not null check (jsonb_typeof(checklist) = 'array'),
  submitted_by uuid not null references public.profiles (id) on delete restrict,
  submitted_at timestamptz not null default now(),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'superseded')),
  approver_id uuid references public.profiles (id) on delete restrict,
  comment text,
  decided_at timestamptz,
  foreign key (version_id, proposal_id)
    references public.proposal_versions (id, proposal_id) on delete restrict,
  constraint approver_is_not_submitter check (approver_id is distinct from submitted_by),
  constraint decision_is_complete check (
    (status in ('approved', 'rejected')) = (approver_id is not null and decided_at is not null)),
  constraint rejection_has_comment check (
    status <> 'rejected' or btrim(coalesce(comment, '')) <> '')
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  proposal_id uuid references public.proposals (id) on delete restrict,
  version_id uuid references public.proposal_versions (id) on delete restrict,
  actor_id uuid,
  action text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index proposals_owner_idx on public.proposals (owner_id, updated_at desc);
create index approval_requests_proposal_idx on public.approval_requests (proposal_id);
create index approval_requests_pending_idx
  on public.approval_requests (submitted_at) where status = 'pending';
create index audit_events_proposal_idx on public.audit_events (proposal_id, id);

-- ---------------------------------------------------------------- history cannot be rewritten

create function private.block_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'HISTORY_IS_PERMANENT'
    using detail = format('%s rows cannot be changed or deleted.', tg_table_name);
end $$;

create trigger proposal_versions_permanent before update or delete on public.proposal_versions
  for each row execute function private.block_change();
create trigger audit_events_permanent before update or delete on public.audit_events
  for each row execute function private.block_change();
create trigger approval_requests_no_delete before delete on public.approval_requests
  for each row execute function private.block_change();
create trigger approval_requests_decided_permanent before update on public.approval_requests
  for each row when (old.status <> 'pending') execute function private.block_change();

-- ---------------------------------------------------------------- helpers

-- These run with definer rights so policies can call them without recursing
-- into each other's row-level security.
create function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function private.owns_proposal(p_proposal_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.proposals
    where id = p_proposal_id and owner_id = (select auth.uid()))
$$;

create function private.can_review_proposal(p_proposal_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'approver' and exists (
    select 1 from public.approval_requests where proposal_id = p_proposal_id)
$$;

create function private.can_review_version(p_version_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'approver' and exists (
    select 1 from public.approval_requests where version_id = p_version_id)
$$;

create function private.write_audit(
  p_actor uuid, p_proposal uuid, p_version uuid, p_action text, p_details jsonb default '{}'
) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_events (actor_id, proposal_id, version_id, action, details)
  values (p_actor, p_proposal, p_version, p_action, p_details)
$$;

-- jsonb stores keys in one fixed order, so equal content always gives an equal hash.
create function private.content_hash(
  p_intake jsonb, p_sections jsonb, p_terms jsonb, p_sources jsonb, p_flags jsonb
) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'intake', p_intake, 'sections', p_sections, 'terms', p_terms,
    'sources', p_sources, 'flags', p_flags)::text, 'UTF8')), 'hex')
$$;

-- Everything that stops a version being submitted, as stable codes.
-- An empty array means it may be submitted.
create function private.version_blockers(
  p_intake jsonb, p_sections jsonb, p_terms jsonb, p_flags jsonb
) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_blockers text[] := '{}';
  v_key text;
  v_item jsonb;
  v_value jsonb;
  v_has_price boolean := false;
  v_has_timeline boolean := false;
begin
  foreach v_key in array array[
    'client_name', 'client_email', 'company_name', 'date_of_call', 'salesperson_name',
    'client_needs_summary', 'project_scope', 'goals_and_objectives', 'recommended_services']
  loop
    if btrim(coalesce(p_intake ->> v_key, '')) = '' then
      v_blockers := v_blockers || ('MISSING_FIELD:' || v_key);
    end if;
  end loop;

  foreach v_key in array array[
    'introduction', 'project_scope', 'recommended_approach', 'deliverables',
    'timeline', 'pricing', 'next_steps']
  loop
    if btrim(coalesce(p_sections ->> v_key, '')) = '' then
      v_blockers := v_blockers || ('MISSING_SECTION:' || v_key);
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_terms) loop
    v_value := v_item -> 'value';
    if v_item ->> 'status' = 'excluded' then
      continue;
    elsif v_item ->> 'status' is distinct from 'confirmed' then
      v_blockers := v_blockers || ('UNCONFIRMED_TERM:' || coalesce(v_item ->> 'id', 'unknown'));
    elsif v_item ->> 'type' = 'price' then
      if coalesce(v_value ->> 'currency', '') in ('NGN', 'USD', 'GBP', 'EUR')
        and coalesce(v_value ->> 'min_minor', '') ~ '^[0-9]{1,15}$'
        and coalesce(v_value ->> 'max_minor', '') ~ '^[0-9]{1,15}$'
        and (v_value ->> 'min_minor')::bigint > 0
        and (v_value ->> 'max_minor')::bigint >= (v_value ->> 'min_minor')::bigint
      then
        v_has_price := true;
      else
        v_blockers := v_blockers || ('INVALID_TERM:' || coalesce(v_item ->> 'id', 'unknown'));
      end if;
    elsif v_item ->> 'type' = 'duration' then
      if btrim(coalesce(v_value ->> 'text', '')) <> '' then
        v_has_timeline := true;
      else
        v_blockers := v_blockers || ('INVALID_TERM:' || coalesce(v_item ->> 'id', 'unknown'));
      end if;
    end if;
  end loop;

  if not v_has_price then v_blockers := v_blockers || 'NO_CONFIRMED_PRICE'::text; end if;
  if not v_has_timeline then v_blockers := v_blockers || 'NO_CONFIRMED_TIMELINE'::text; end if;

  -- A flag is closed only when it was dismissed with a written reason.
  for v_item in select value from jsonb_array_elements(p_flags) loop
    if coalesce((v_item ->> 'blocking')::boolean, true)
      and not (coalesce(v_item ->> 'status', 'open') = 'dismissed'
               and btrim(coalesce(v_item ->> 'reason', '')) <> '')
    then
      v_blockers := v_blockers || ('OPEN_FLAG:' || coalesce(v_item ->> 'id', 'unknown'));
    end if;
  end loop;

  return v_blockers;
end $$;

-- ---------------------------------------------------------------- user profiles

-- Every new account starts as a salesperson. Role is never read from user-supplied
-- metadata; only an administrator can change it.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(new.email, '@', 1), ''),
    'New user'));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.audit_role_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.write_audit(auth.uid(), null, null, 'user.role_changed',
    jsonb_build_object('user_id', new.id, 'from', old.role, 'to', new.role));
  return new;
end $$;

create trigger profiles_role_audit after update of role on public.profiles
  for each row when (old.role is distinct from new.role)
  execute function private.audit_role_change();

-- ---------------------------------------------------------------- content (server only)

create function public.create_proposal(p_actor_id uuid, p_submission_key uuid, p_intake jsonb)
returns table (proposal_id uuid, version_number integer, created boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_version_id uuid;
  v_original jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'salesperson') then
    raise exception 'NOT_ALLOWED' using detail = 'Only salespeople can create proposals.';
  end if;
  if btrim(coalesce(p_intake ->> 'client_name', '')) = ''
    or btrim(coalesce(p_intake ->> 'company_name', '')) = '' then
    raise exception 'INVALID_INTAKE' using detail = 'Client name and company name are required.';
  end if;

  insert into public.proposals (owner_id, submission_key, client_name, company_name)
  values (p_actor_id, p_submission_key,
    btrim(p_intake ->> 'client_name'), btrim(p_intake ->> 'company_name'))
  on conflict (owner_id, submission_key) do nothing
  returning id into v_id;

  -- The same form was submitted again: return the first proposal, do not create another.
  if v_id is null then
    select p.id, v.intake into v_id, v_original
    from public.proposals p
    join public.proposal_versions v on v.proposal_id = p.id and v.version_number = 1
    where p.owner_id = p_actor_id and p.submission_key = p_submission_key;
    if v_original is distinct from p_intake then
      raise exception 'KEY_REUSED' using detail = 'This form was already submitted with different content.';
    end if;
    return query select p.id, p.current_version, false from public.proposals p where p.id = v_id;
    return;
  end if;

  insert into public.proposal_versions
    (proposal_id, version_number, author_id, change_kind, intake, content_hash)
  values (v_id, 1, p_actor_id, 'intake', p_intake,
    private.content_hash(p_intake, '{}', '[]', '[]', '[]'))
  returning id into v_version_id;

  perform private.write_audit(p_actor_id, v_id, v_version_id, 'proposal.created');
  return query select v_id, 1, true;
end $$;

create function public.save_version(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_change_kind text,
  p_intake jsonb, p_sections jsonb, p_terms jsonb, p_sources jsonb, p_flags jsonb
) returns table (version_id uuid, version_number integer, status text)
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.proposals;
  v_version_id uuid;
  v_number integer;
  v_status text;
begin
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  -- The same answer for "missing" and "not yours", so IDs cannot be probed.
  if not found or v_proposal.owner_id is distinct from p_actor_id then
    raise exception 'NOT_FOUND';
  end if;
  if v_proposal.current_version is distinct from p_expected_version then
    raise exception 'VERSION_CONFLICT'
      using detail = format('Current version is %s.', v_proposal.current_version);
  end if;
  if btrim(coalesce(p_intake ->> 'client_name', '')) = ''
    or btrim(coalesce(p_intake ->> 'company_name', '')) = '' then
    raise exception 'INVALID_INTAKE' using detail = 'Client name and company name are required.';
  end if;

  v_number := v_proposal.current_version + 1;
  v_status := case
    when p_sections = '{}'::jsonb then 'draft'
    when cardinality(private.version_blockers(p_intake, p_sections, p_terms, p_flags)) > 0
      then 'needs_clarification'
    else 'ready_for_review' end;

  insert into public.proposal_versions (proposal_id, version_number, author_id, change_kind,
    intake, sections, commercial_terms, sources, flags, content_hash)
  values (p_proposal_id, v_number, p_actor_id, p_change_kind,
    p_intake, p_sections, p_terms, p_sources, p_flags,
    private.content_hash(p_intake, p_sections, p_terms, p_sources, p_flags))
  returning id into v_version_id;

  -- A request waiting on the old version can no longer be decided.
  update public.approval_requests r set status = 'superseded'
  where r.proposal_id = p_proposal_id and r.status = 'pending';

  update public.proposals p set
    current_version = v_number, status = v_status, updated_at = now(),
    client_name = btrim(p_intake ->> 'client_name'),
    company_name = btrim(p_intake ->> 'company_name')
  where p.id = p_proposal_id;

  perform private.write_audit(p_actor_id, p_proposal_id, v_version_id, 'version.saved',
    jsonb_build_object('version', v_number, 'change', p_change_kind,
      'previous_status', v_proposal.status));
  return query select v_version_id, v_number, v_status;
end $$;

-- ---------------------------------------------------------------- approval (called by users)

create function public.get_version_blockers(p_version_id uuid) returns text[]
language sql stable security invoker set search_path = '' as $$
  select private.version_blockers(intake, sections, commercial_terms, flags)
  from public.proposal_versions where id = p_version_id
$$;

create function public.submit_for_approval(
  p_proposal_id uuid, p_version_id uuid, p_confirmed_term_ids text[]
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_proposal public.proposals;
  v_version public.proposal_versions;
  v_blockers text[];
  v_unchecked text[];
  v_request_id uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  if not found or v_proposal.owner_id <> v_uid then raise exception 'NOT_FOUND'; end if;

  select * into v_version from public.proposal_versions
  where proposal_id = p_proposal_id and version_number = v_proposal.current_version;
  if v_version.id is distinct from p_version_id then
    raise exception 'VERSION_CONFLICT'
      using detail = format('Current version is %s.', v_proposal.current_version);
  end if;
  if exists (select 1 from public.approval_requests where version_id = v_version.id) then
    raise exception 'ALREADY_SUBMITTED';
  end if;

  v_blockers := private.version_blockers(
    v_version.intake, v_version.sections, v_version.commercial_terms, v_version.flags);
  if cardinality(v_blockers) > 0 then
    raise exception 'NOT_READY' using detail = array_to_string(v_blockers, ',');
  end if;

  -- Every commercial term must have been ticked on the review checklist.
  select array_agg(t ->> 'id') into v_unchecked
  from jsonb_array_elements(v_version.commercial_terms) t
  where t ->> 'status' = 'confirmed'
    and not coalesce(t ->> 'id' = any (p_confirmed_term_ids), false);
  if v_unchecked is not null then
    raise exception 'CHECKLIST_INCOMPLETE' using detail = array_to_string(v_unchecked, ',');
  end if;

  insert into public.approval_requests
    (proposal_id, version_id, content_hash, checklist, submitted_by)
  values (p_proposal_id, v_version.id, v_version.content_hash,
    to_jsonb(p_confirmed_term_ids), v_uid)
  returning id into v_request_id;

  update public.proposals set status = 'pending_approval', updated_at = now()
  where id = p_proposal_id;
  perform private.write_audit(v_uid, p_proposal_id, v_version.id, 'approval.requested',
    jsonb_build_object('version', v_version.version_number, 'hash', v_version.content_hash));
  return v_request_id;
end $$;

create function public.decide_approval(
  p_request_id uuid, p_version_id uuid, p_content_hash text,
  p_decision text, p_comment text default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_proposal public.proposals;
  v_request public.approval_requests;
  v_version public.proposal_versions;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if private.my_role() is distinct from 'approver' then
    raise exception 'NOT_ALLOWED' using detail = 'Only an approver can decide.';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_DECISION';
  end if;

  -- Lock the proposal first, in the same order as every other function.
  select p.* into v_proposal from public.proposals p
  join public.approval_requests r on r.proposal_id = p.id
  where r.id = p_request_id for update of p;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into v_request from public.approval_requests where id = p_request_id for update;
  select * into v_version from public.proposal_versions where id = v_request.version_id;

  -- Applies even if a salesperson was later made an approver.
  if v_proposal.owner_id = v_uid or exists (
    select 1 from public.proposal_versions where proposal_id = v_proposal.id and author_id = v_uid)
  then
    raise exception 'SELF_APPROVAL'
      using detail = 'You cannot decide on a proposal that you own or edited.';
  end if;

  if v_request.status in ('approved', 'rejected') then
    raise exception 'ALREADY_DECIDED' using detail = v_request.status;
  end if;
  if v_request.status <> 'pending'
    or v_proposal.status <> 'pending_approval'
    or v_version.version_number <> v_proposal.current_version
    or p_version_id is distinct from v_version.id
    or p_content_hash is distinct from v_request.content_hash
    or v_request.content_hash is distinct from private.content_hash(
      v_version.intake, v_version.sections, v_version.commercial_terms,
      v_version.sources, v_version.flags)
  then
    raise exception 'STALE_VERSION'
      using detail = 'This proposal changed after you opened it. Review the current version.';
  end if;
  if p_decision = 'rejected' and v_comment is null then
    raise exception 'COMMENT_REQUIRED';
  end if;

  update public.approval_requests
  set status = p_decision, approver_id = v_uid, comment = v_comment, decided_at = now()
  where id = p_request_id;
  update public.proposals set status = p_decision, updated_at = now() where id = v_proposal.id;
  perform private.write_audit(v_uid, v_proposal.id, v_version.id, 'approval.' || p_decision,
    jsonb_build_object('version', v_version.version_number,
      'hash', v_version.content_hash, 'comment', v_comment));
  return p_decision;
end $$;

-- ---------------------------------------------------------------- row-level security

alter table public.profiles enable row level security;
alter table public.proposals enable row level security;
alter table public.proposal_versions enable row level security;
alter table public.approval_requests enable row level security;
alter table public.audit_events enable row level security;

-- Names and roles are visible to signed-in colleagues. No email addresses are stored here.
create policy profiles_read on public.profiles for select to authenticated using (true);

create policy proposals_read on public.proposals for select to authenticated
  using (owner_id = (select auth.uid()) or private.can_review_proposal(id));

-- Approvers see only versions that were submitted to them, never private drafts.
create policy versions_read on public.proposal_versions for select to authenticated
  using (private.owns_proposal(proposal_id) or private.can_review_version(id));

create policy approvals_read on public.approval_requests for select to authenticated
  using (private.owns_proposal(proposal_id) or private.my_role() = 'approver');

create policy audit_read on public.audit_events for select to authenticated
  using (proposal_id is not null
    and (private.owns_proposal(proposal_id) or private.can_review_proposal(proposal_id)));

-- ---------------------------------------------------------------- privileges
-- Supabase grants broad defaults, so remove everything and grant back the minimum.

revoke all on public.profiles, public.proposals, public.proposal_versions,
  public.approval_requests, public.audit_events from public, anon, authenticated, service_role;

grant select on public.profiles, public.proposals, public.proposal_versions,
  public.approval_requests, public.audit_events to authenticated, service_role;
grant update (full_name, role) on public.profiles to service_role;

revoke all on all functions in schema private from public, anon, authenticated, service_role;
grant execute on function
  private.my_role(), private.owns_proposal(uuid),
  private.can_review_proposal(uuid), private.can_review_version(uuid),
  private.version_blockers(jsonb, jsonb, jsonb, jsonb)
  to authenticated, service_role;

revoke all on function
  public.create_proposal(uuid, uuid, jsonb),
  public.save_version(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb),
  public.get_version_blockers(uuid),
  public.submit_for_approval(uuid, uuid, text[]),
  public.decide_approval(uuid, uuid, text, text, text)
  from public, anon, authenticated, service_role;

grant execute on function
  public.create_proposal(uuid, uuid, jsonb),
  public.save_version(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb)
  to service_role;
grant execute on function
  public.get_version_blockers(uuid),
  public.submit_for_approval(uuid, uuid, text[]),
  public.decide_approval(uuid, uuid, text, text, text)
  to authenticated;
