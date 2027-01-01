-- Checks on the call details and files, confirmed submissions, and withdrawal of an approval.
--
--   * Submission now records that the supporting files were compared with the form, for exactly the
--     version and the set of files on screen. The server runs the checks first, so submission
--     becomes a server-only function. The old one, which a browser could call directly and so go
--     round the checks, is removed.
--   * A change to the files after submission stops an approval until the owner looks again.
--   * An approver can withdraw an approval, with a reason, until an email to the client may have
--     been sent. The decision stays in the record. Nothing is deleted.
--
-- APPLY THIS TOGETHER WITH THE MATCHING VERSION OF THE APP. The app before it cannot submit after
-- this runs, and the app after it cannot submit before this runs. No data is changed by either.

-- ---------------------------------------------------------------- new values and columns

alter table public.proposals drop constraint proposals_status_check;
alter table public.proposals add constraint proposals_status_check check (status in (
  'draft', 'needs_clarification', 'ready_for_review', 'pending_approval', 'approved', 'rejected', 'approval_withdrawn'));

alter table public.proposal_versions drop constraint proposal_versions_change_kind_check;
alter table public.proposal_versions add constraint proposal_versions_change_kind_check check (change_kind in (
  'intake', 'manual_edit', 'generation', 'regeneration', 'restore', 'confirmation', 'flag_review', 'checks_refresh'));

alter table public.approval_requests
  -- The files as they were when the salesperson compared them. Null on earlier submissions.
  add column files_hash text,
  add column compared_files jsonb not null default '[]' check (jsonb_typeof(compared_files) = 'array'),
  add column files_compared_at timestamptz,
  add column withdrawn_at timestamptz,
  add column withdrawn_by uuid references public.profiles (id) on delete restrict,
  add column withdrawal_reason text;

alter table public.approval_requests drop constraint approval_requests_status_check;
alter table public.approval_requests add constraint approval_requests_status_check
  check (status in ('pending', 'approved', 'rejected', 'superseded', 'withdrawn'));
alter table public.approval_requests drop constraint decision_is_complete;
alter table public.approval_requests add constraint decision_is_complete check (
  (status in ('approved', 'rejected', 'withdrawn')) = (approver_id is not null and decided_at is not null));
alter table public.approval_requests add constraint withdrawal_is_complete check (
  (status = 'withdrawn') = (withdrawn_at is not null and withdrawn_by is not null and btrim(coalesce(withdrawal_reason, '')) <> ''));
alter table public.approval_requests add constraint compared_files_are_dated check (
  jsonb_array_length(compared_files) = 0 or files_compared_at is not null);

-- A decision stays permanent. The one change allowed is from approved to withdrawn, and it may
-- fill in only the three withdrawal columns.
create function private.keep_decision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'approved' and new.status = 'withdrawn'
    and (to_jsonb(new) - array['status', 'withdrawn_at', 'withdrawn_by', 'withdrawal_reason'])
      = (to_jsonb(old) - array['status', 'withdrawn_at', 'withdrawn_by', 'withdrawal_reason'])
  then
    return new;
  end if;
  raise exception 'HISTORY_IS_PERMANENT';
end $$;
drop trigger approval_requests_decided_permanent on public.approval_requests;
create trigger approval_requests_decided_permanent before update on public.approval_requests
  for each row when (old.status <> 'pending') execute function private.keep_decision();

-- ---------------------------------------------------------------- helpers

-- Names the exact set of files in use. The app works out the same value (fingerprintOf).
create function private.files_fingerprint(p_proposal_id uuid) returns text
language sql stable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(string_agg(
    m.id || ':' || m.status || ':' || coalesce(m.content_hash, ''), ',' order by m.id), ''), 'UTF8')), 'hex')
  from public.materials m where m.proposal_id = p_proposal_id and m.removed_at is null
$$;

-- The least any written reason must be, in any language. The app's own check asks for more.
create function private.says_something(p_text text, p_least integer) returns boolean
language sql immutable set search_path = '' as $$
  select length(btrim(coalesce(p_text, ''))) >= p_least
    and (select count(distinct c) from regexp_split_to_table(lower(p_text), '') c where c !~ '[[:space:][:punct:][:digit:]]') >= 4
$$;

-- Generating a whole proposal replaces every flag. As with any other change, it may keep an earlier
-- dismissal exactly as it was, but can never add or alter one.
create function private.guard_generated_flags() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.check_dismissals(
    coalesce((select v.flags from public.proposal_versions v
      where v.proposal_id = new.proposal_id and v.version_number = new.version_number - 1), '[]'), new.flags);
  return new;
end $$;
create trigger proposal_versions_generated_flags before insert on public.proposal_versions
  for each row when (new.change_kind = 'generation') execute function private.guard_generated_flags();

-- ---------------------------------------------------------------- flags: refresh and settle

-- Saves the checks on the details and files as they stand now. Only those flags can change: every
-- flag on the text is copied from the version, and no dismissal can be added.
create function public.refresh_checks(p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_flags jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_flags jsonb;
  v_request text;
  v_saved record;
begin
  select * into v from private.open_for_change(p_actor_id, p_proposal_id, p_expected_version, 'checks_refresh');
  v_base := v.base;
  v_latest := v.latest;
  if jsonb_typeof(p_flags) is distinct from 'array'
    or exists (select 1 from jsonb_array_elements(p_flags) f where f ->> 'section' is distinct from 'details') then
    raise exception 'INVALID_FLAGS';
  end if;
  perform private.check_dismissals(v_base.flags, p_flags);
  select coalesce(jsonb_agg(f.flag order by f.position), '[]') || p_flags into v_flags
  from jsonb_array_elements(v_base.flags) with ordinality as f(flag, position) where f.flag ->> 'section' is distinct from 'details';
  if v_latest.version_number <> p_expected_version then
    if v_latest.flags = v_flags then return v_latest.version_number; end if;
    perform private.conflict(v_latest.version_number);
  end if;
  select r.status into v_request from public.approval_requests r where r.version_id = v_base.id;
  -- Looking again at an approved version must not quietly end its approval.
  if v_request = 'approved' then raise exception 'ALREADY_DECIDED' using detail = v_request; end if;
  -- The same checks are saved again only to replace a submission that can no longer be used.
  if v_base.flags = v_flags and coalesce(v_request, '') not in ('pending', 'withdrawn') then raise exception 'NO_CHANGES'; end if;

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'checks_refresh',
    v_base.intake, v_base.sections, v_base.commercial_terms, v_base.sources, v_flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'checks.refreshed',
    jsonb_build_object('version', v_saved.version_number, 'files_hash', private.files_fingerprint(p_proposal_id)));
  return v_saved.version_number;
end $$;

-- As before, and it also records how a disagreement with a file was settled.
create or replace function public.dismiss_flag(
  p_actor_id uuid, p_proposal_id uuid, p_expected_version integer, p_flag_id text, p_reason text
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_base public.proposal_versions;
  v_latest public.proposal_versions;
  v_flag jsonb;
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^\s+|\s+$', '', 'g');
  v_resolution text;
  v_flags jsonb;
  v_saved record;
begin
  select * into v from private.open_for_change(p_actor_id, p_proposal_id, p_expected_version, 'flag_review');
  v_base := v.base;
  v_latest := v.latest;
  if length(v_reason) not between 10 and 1000 or not private.says_something(v_reason, 10) then raise exception 'REASON_REQUIRED'; end if;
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
  v_resolution := case when v_flag ->> 'section' = 'details' then case when v_flag ->> 'kind' = 'conflict' then 'form_kept' else 'explained' end end;

  select jsonb_agg(case when f.flag = v_flag then f.flag || jsonb_strip_nulls(jsonb_build_object(
      'status', 'dismissed', 'reason', v_reason, 'resolution', v_resolution, 'dismissed_at', now(), 'dismissed_by', p_actor_id,
      'dismissed_name', (select p.full_name from public.profiles p where p.id = p_actor_id)))
    else f.flag end order by f.position)
  into v_flags from jsonb_array_elements(v_base.flags) with ordinality as f(flag, position);

  select * into v_saved from public.save_version(p_actor_id, p_proposal_id, p_expected_version, 'flag_review',
    v_base.intake, v_base.sections, v_base.commercial_terms, v_base.sources, v_flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'flag.dismissed',
    jsonb_strip_nulls(jsonb_build_object('version', v_saved.version_number, 'flag_id', p_flag_id,
      'section', v_flag ->> 'section', 'text', v_flag ->> 'text', 'reason', v_reason, 'resolution', v_resolution,
      'form_value', v_flag #>> '{detail,form_value}', 'file_value', v_flag #>> '{detail,file_value}', 'filename', v_flag #>> '{detail,files,0,filename}')));
  return v_saved.version_number;
end $$;

-- ---------------------------------------------------------------- submission (now server only)

drop function public.submit_for_approval(uuid, uuid, text[]);

-- p_content_hash and p_files_hash are what the server has just checked. If either has changed by
-- the time the proposal is locked, nothing is submitted.
create function public.submit_for_approval(
  p_actor_id uuid, p_proposal_id uuid, p_version_id uuid, p_content_hash text, p_confirmed_term_ids text[],
  p_files_hash text, p_files_compared boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.proposals;
  v_version public.proposal_versions;
  v_blockers text[];
  v_unchecked text[];
  v_files jsonb;
  v_request_id uuid;
begin
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'salesperson') then
    raise exception 'NOT_ALLOWED' using detail = 'Only salespeople can submit proposals.';
  end if;

  select * into v_version from public.proposal_versions
  where proposal_id = p_proposal_id and version_number = v_proposal.current_version;
  if v_version.id is distinct from p_version_id or v_version.content_hash is distinct from p_content_hash then
    raise exception 'VERSION_CONFLICT' using detail = format('Current version is %s.', v_proposal.current_version);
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

  -- Locked, so that no file can be removed between this check and the record of it.
  perform 1 from public.materials m where m.proposal_id = p_proposal_id and m.removed_at is null for update;
  if p_files_hash is distinct from private.files_fingerprint(p_proposal_id) then raise exception 'FILES_CHANGED'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'filename', m.filename, 'status', m.status) order by m.created_at, m.id), '[]')
  into v_files from public.materials m where m.proposal_id = p_proposal_id and m.removed_at is null;
  if jsonb_array_length(v_files) > 0 and p_files_compared is distinct from true then raise exception 'FILES_NOT_COMPARED'; end if;

  insert into public.approval_requests
    (proposal_id, version_id, content_hash, checklist, submitted_by, files_hash, compared_files, files_compared_at)
  values (p_proposal_id, v_version.id, v_version.content_hash, to_jsonb(p_confirmed_term_ids), p_actor_id,
    p_files_hash, v_files, case when jsonb_array_length(v_files) > 0 then now() end)
  returning id into v_request_id;

  update public.proposals set status = 'pending_approval', updated_at = now() where id = p_proposal_id;
  if jsonb_array_length(v_files) > 0 then
    perform private.write_audit(p_actor_id, p_proposal_id, v_version.id, 'files.compared',
      jsonb_build_object('version', v_version.version_number, 'files_hash', p_files_hash, 'files', v_files));
  end if;
  perform private.write_audit(p_actor_id, p_proposal_id, v_version.id, 'approval.requested',
    jsonb_build_object('version', v_version.version_number, 'hash', v_version.content_hash));
  return v_request_id;
end $$;

-- ---------------------------------------------------------------- decision and withdrawal (called by approvers)

-- As before, with two more rules: an approval needs the files that the salesperson compared, and a
-- rejection comment must say something.
create or replace function public.decide_approval(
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

  if v_request.status in ('approved', 'rejected', 'withdrawn') then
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
  if p_decision = 'rejected' and not private.says_something(v_comment, 4) then
    raise exception 'COMMENT_TOO_SHORT';
  end if;
  if p_decision = 'approved' then
    perform 1 from public.materials m where m.proposal_id = v_proposal.id and m.removed_at is null for update;
    -- A submission from before this rule has no record of its files, which is the same as having none.
    if coalesce(v_request.files_hash, encode(sha256(''::bytea), 'hex')) is distinct from private.files_fingerprint(v_proposal.id) then
      raise exception 'FILES_CHANGED';
    end if;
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

-- Takes back an approval before the client has been emailed. It needs the same lock on the proposal
-- as sending, making a document and making a link, so only one of them can go first.
create function public.withdraw_approval(p_request_id uuid, p_version_id uuid, p_content_hash text, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_proposal public.proposals;
  v_request public.approval_requests;
  v_version public.proposal_versions;
  v_links integer;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if private.my_role() is distinct from 'approver' then
    raise exception 'NOT_ALLOWED' using detail = 'Only an approver can withdraw an approval.';
  end if;

  select p.* into v_proposal from public.proposals p
  join public.approval_requests r on r.proposal_id = p.id
  where r.id = p_request_id for update of p;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into v_request from public.approval_requests where id = p_request_id for update;
  select * into v_version from public.proposal_versions where id = v_request.version_id;

  if v_proposal.owner_id = v_uid or exists (
    select 1 from public.proposal_versions where proposal_id = v_proposal.id and author_id = v_uid)
  then
    raise exception 'SELF_APPROVAL' using detail = 'You cannot decide on a proposal that you own or edited.';
  end if;
  if v_request.status = 'withdrawn' then raise exception 'ALREADY_WITHDRAWN'; end if;
  if v_request.status <> 'approved' then raise exception 'NOT_APPROVED'; end if;
  if p_version_id is distinct from v_request.version_id or p_content_hash is distinct from v_request.content_hash then
    raise exception 'STALE_VERSION';
  end if;
  if length(v_reason) > 1000 or not private.says_something(v_reason, 10) then raise exception 'REASON_REQUIRED'; end if;
  -- Includes an email that is being sent and one whose outcome is not known. Neither can be recalled.
  if exists (select 1 from public.deliveries d where d.version_id = v_request.version_id
      and (d.status not in ('failed', 'bounced', 'suppressed') or d.accepted_at is not null and d.status = 'failed')) then
    raise exception 'ALREADY_EMAILED';
  end if;

  update public.approval_requests
  set status = 'withdrawn', withdrawn_at = now(), withdrawn_by = v_uid, withdrawal_reason = v_reason
  where id = p_request_id;
  -- An older approved version can be withdrawn too. The state of a newer version is not touched.
  if v_proposal.status = 'approved' and v_proposal.current_version = v_version.version_number then
    update public.proposals set status = 'approval_withdrawn', updated_at = now() where id = v_proposal.id;
  end if;
  update public.client_links l set revoked_at = now(), revoked_by = v_uid
  where l.revoked_at is null and l.export_id in (select e.id from public.exports e where e.version_id = v_request.version_id);
  get diagnostics v_links = row_count;
  perform private.write_audit(v_uid, v_proposal.id, v_version.id, 'approval.withdrawn',
    jsonb_build_object('version', v_version.version_number, 'hash', v_request.content_hash, 'reason', v_reason, 'links_revoked', v_links));
end $$;

-- ---------------------------------------------------------------- access

revoke all on function
  private.keep_decision(), private.files_fingerprint(uuid), private.says_something(text, integer), private.guard_generated_flags(),
  public.refresh_checks(uuid, uuid, integer, jsonb),
  public.submit_for_approval(uuid, uuid, uuid, text, text[], text, boolean),
  public.withdraw_approval(uuid, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.refresh_checks(uuid, uuid, integer, jsonb),
  public.submit_for_approval(uuid, uuid, uuid, text, text[], text, boolean)
  to service_role;
grant execute on function public.withdraw_approval(uuid, uuid, text, text) to authenticated;
-- "create or replace" keeps the access rules of dismiss_flag and decide_approval. The new columns of
-- approval_requests are covered by its existing read-only grants and row-level security.
