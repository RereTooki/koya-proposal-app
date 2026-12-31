-- Phases 4 and 5: supporting materials, sources for generated text, approved documents and
-- client links.
--
--   * Both file buckets are private. A browser may only add a material file, and only to the
--     exact path the database reserved for it a few minutes earlier. It can never read,
--     replace or delete a stored file.
--   * Documents are written and read by the server alone.
--   * A finished document can never change. One approved version has at most one.

-- ---------------------------------------------------------------- tables

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  filename text not null check (length(filename) between 1 and 150),
  file_type text not null check (file_type in ('pdf', 'docx', 'txt', 'md')),
  size_bytes integer not null check (size_bytes between 1 and 4194304),
  storage_path text not null unique,
  status text not null default 'reserved' check (status in ('reserved', 'extracting', 'ready', 'failed')),
  error_code text,
  content_hash text,
  extracted_text text,
  char_count integer,
  reserved_until timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  -- A file counts as read only when there is text to show for it.
  constraint ready_has_text check ((status = 'ready') = (extracted_text is not null and coalesce(char_count, 0) > 0)),
  constraint failed_has_reason check ((status = 'failed') = (error_code is not null))
);
create index materials_proposal_idx on public.materials (proposal_id, created_at);

create table public.exports (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null,
  version_id uuid not null unique,
  request_id uuid not null unique references public.approval_requests (id) on delete restrict,
  status text not null default 'generating' check (status in ('generating', 'ready', 'failed')),
  storage_path text,
  sha256 text,
  size_bytes integer,
  error_code text,
  attempts integer not null default 1,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (version_id, proposal_id) references public.proposal_versions (id, proposal_id) on delete restrict,
  constraint ready_has_file check (status <> 'ready' or (storage_path is not null and sha256 is not null and size_bytes > 0))
);
create index exports_proposal_idx on public.exports (proposal_id);

create table public.client_links (
  id uuid primary key default gen_random_uuid(),
  export_id uuid not null references public.exports (id) on delete restrict,
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  -- Only the SHA-256 of the token is kept, so a copy of the database opens nothing.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete restrict
);
create index client_links_proposal_idx on public.client_links (proposal_id, created_at desc);

create trigger materials_no_delete before delete on public.materials
  for each row execute function private.block_change();
create trigger exports_no_delete before delete on public.exports
  for each row execute function private.block_change();
create trigger exports_ready_permanent before update on public.exports
  for each row when (old.status = 'ready') execute function private.block_change();
create trigger client_links_no_delete before delete on public.client_links
  for each row execute function private.block_change();

-- ---------------------------------------------------------------- materials (server only)

-- Gives ten minutes to upload one file to one path.
create function public.reserve_material(p_actor_id uuid, p_proposal_id uuid, p_filename text, p_file_type text, p_size integer)
returns table (material_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  c_files constant integer := 5;
  v_owner uuid;
  v_id uuid := gen_random_uuid();
  v_path text;
begin
  -- Locking the proposal makes reservations take turns, so two cannot share the last place.
  select p.owner_id into v_owner from public.proposals p where p.id = p_proposal_id for update;
  if not found or v_owner is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'salesperson') then
    raise exception 'NOT_ALLOWED' using detail = 'Only salespeople can add files.';
  end if;
  if p_size is null or p_size < 1 then raise exception 'FILE_EMPTY'; end if;
  if p_size > 4194304 then raise exception 'FILE_TOO_LARGE'; end if;
  -- A reservation that ran out without an upload no longer takes a place.
  if (select count(*) from public.materials m where m.proposal_id = p_proposal_id and m.removed_at is null
      and not (m.status = 'reserved' and m.reserved_until <= now())) >= c_files then
    raise exception 'FILE_LIMIT';
  end if;
  v_path := p_actor_id || '/' || p_proposal_id || '/' || v_id;
  insert into public.materials (id, proposal_id, owner_id, filename, file_type, size_bytes, storage_path, reserved_until)
  values (v_id, p_proposal_id, p_actor_id, p_filename, p_file_type, p_size, v_path, now() + interval '10 minutes');
  return query select v_id, v_path;
end $$;

-- Claims the file for reading. A claim older than two minutes was interrupted and can be taken again.
create function public.begin_extraction(p_actor_id uuid, p_material_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.materials;
begin
  select * into v from public.materials m where m.id = p_material_id for update;
  if not found or v.owner_id is distinct from p_actor_id or v.removed_at is not null then raise exception 'NOT_FOUND'; end if;
  if v.status in ('ready', 'failed') or (v.status = 'extracting' and v.updated_at > now() - interval '2 minutes') then
    return 'no';
  end if;
  update public.materials set status = 'extracting', updated_at = now() where id = p_material_id;
  return 'yes';
end $$;

create function public.finish_extraction(p_actor_id uuid, p_material_id uuid, p_error_code text, p_text text, p_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  c_characters constant integer := 60000;
  v public.materials;
  v_error text := p_error_code;
begin
  perform 1 from public.proposals p
  where p.id = (select m.proposal_id from public.materials m where m.id = p_material_id) for update;
  select * into v from public.materials m where m.id = p_material_id for update;
  if not found or v.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if v.status <> 'extracting' or v.removed_at is not null then return v.status; end if;
  if v_error is null and btrim(coalesce(p_text, '')) = '' then v_error := 'no_text'; end if;
  -- Text over the limit is refused whole, never cut.
  if v_error is null and length(p_text) + coalesce((select sum(m.char_count) from public.materials m
      where m.proposal_id = v.proposal_id and m.status = 'ready' and m.removed_at is null), 0) > c_characters then
    v_error := 'text_limit';
  end if;
  update public.materials set
    status = case when v_error is null then 'ready' else 'failed' end,
    error_code = v_error,
    extracted_text = case when v_error is null then p_text end,
    char_count = case when v_error is null then length(p_text) end,
    content_hash = p_hash, updated_at = now()
  where id = p_material_id;
  perform private.write_audit(p_actor_id, v.proposal_id, null,
    case when v_error is null then 'material.read' else 'material.failed' end,
    jsonb_strip_nulls(jsonb_build_object('material_id', v.id, 'filename', v.filename, 'reason', v_error)));
  return case when v_error is null then 'ready' else 'failed' end;
end $$;

-- The row stays, so a version that quoted the file can still say where the words came from.
create function public.remove_material(p_actor_id uuid, p_material_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.materials;
begin
  select * into v from public.materials m where m.id = p_material_id for update;
  if not found or v.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if v.removed_at is null then
    update public.materials set removed_at = now(), updated_at = now() where id = p_material_id;
    perform private.write_audit(p_actor_id, v.proposal_id, null, 'material.removed',
      jsonb_build_object('material_id', v.id, 'filename', v.filename));
  end if;
  return v.storage_path;
end $$;

-- ---------------------------------------------------------------- generation with sources

-- As before, with the sources of the new text. A section run replaces only that section's sources.
drop function public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb);
create function public.complete_generation(p_run_id uuid, p_sections jsonb, p_terms jsonb, p_flags jsonb, p_usage jsonb, p_sources jsonb default '[]')
returns table (outcome text, version_number integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.generation_runs := private.lock_run(p_run_id);
  v_proposal public.proposals;
  v_base public.proposal_versions;
  v_saved record;
  v_parts text[];
  v_sections jsonb;
  v_sources jsonb;
begin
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
  if jsonb_typeof(p_sections) is distinct from 'object'
    or (select array_agg(k order by k) from jsonb_object_keys(p_sections) k)
      is distinct from (select array_agg(k order by k) from unnest(v_parts) k)
    or exists (select 1 from jsonb_each(p_sections) e where jsonb_typeof(e.value) <> 'string' or btrim(e.value #>> '{}') = '')
    or jsonb_typeof(p_sources) is distinct from 'array'
  then
    raise exception 'INVALID_SECTIONS';
  end if;

  select * into v_base from public.proposal_versions v
  where v.proposal_id = v_run.proposal_id and v.version_number = v_run.base_version;
  v_sections := case when v_run.kind = 'section' then v_base.sections || p_sections else p_sections end;
  v_sources := p_sources;
  if v_run.kind = 'section' then
    select coalesce(jsonb_agg(s), '[]') || p_sources into v_sources from jsonb_array_elements(v_base.sources) s
    where not coalesce(s ->> 'part' = any (v_parts), false) and not p_sources @> jsonb_build_array(s);
  end if;
  select * into v_saved from public.save_version(
    v_run.requested_by, v_run.proposal_id, v_run.base_version,
    case when v_run.kind = 'section' then 'regeneration' else 'generation' end,
    v_base.intake, v_sections,
    case when v_run.kind = 'section' then v_base.commercial_terms else p_terms end,
    v_sources,
    case when v_run.kind = 'section' then private.merge_flags(v_base.flags, p_flags,
      array(select k from unnest(v_parts) k where v_base.sections -> k is distinct from p_sections -> k)) else p_flags end);
  perform private.close_run(v_run, 'succeeded', null, p_usage, v_saved.version_id, private.section_hashes(v_sections));
  return query select 'succeeded'::text, v_saved.version_number;
end $$;

-- ---------------------------------------------------------------- documents (server only)

-- Who may work with the approved document of a version: its owner, or an approver it was sent to.
create function private.may_use_version(p_actor_id uuid, p_version_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.proposal_versions v join public.proposals p on p.id = v.proposal_id
    where v.id = p_version_id and (p.owner_id = p_actor_id or (
      exists (select 1 from public.profiles where id = p_actor_id and role = 'approver')
      and exists (select 1 from public.approval_requests r where r.version_id = v.id))))
$$;

-- Claims the right to make the one document of an approved, current version.
create function public.claim_export(p_actor_id uuid, p_version_id uuid)
returns table (export_id uuid, attempt integer, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.proposals;
  v_version public.proposal_versions;
  v_request public.approval_requests;
  v_export public.exports;
begin
  if not private.may_use_version(p_actor_id, p_version_id) then raise exception 'NOT_FOUND'; end if;
  select p.* into v_proposal from public.proposals p
  join public.proposal_versions v on v.proposal_id = p.id where v.id = p_version_id for update of p;
  select * into v_version from public.proposal_versions where id = p_version_id;
  select * into v_export from public.exports e where e.version_id = p_version_id for update;
  if v_export.status = 'ready' then
    return query select v_export.id, v_export.attempts, 'ready'::text;
    return;
  end if;
  select * into v_request from public.approval_requests r where r.version_id = p_version_id and r.status = 'approved';
  if not found or v_proposal.status <> 'approved' or v_proposal.current_version <> v_version.version_number
    or v_request.content_hash is distinct from v_version.content_hash then
    raise exception 'NOT_APPROVED';
  end if;
  if v_export.id is null then
    insert into public.exports (proposal_id, version_id, request_id, created_by)
    values (v_proposal.id, p_version_id, v_request.id, p_actor_id) returning * into v_export;
  elsif v_export.status = 'generating' and v_export.updated_at > now() - interval '2 minutes' then
    return query select v_export.id, v_export.attempts, 'busy'::text;
    return;
  else
    update public.exports set status = 'generating', error_code = null, attempts = attempts + 1, updated_at = now()
    where id = v_export.id returning * into v_export;
  end if;
  return query select v_export.id, v_export.attempts, 'claimed'::text;
end $$;

-- Records the stored file, or why there is none. A late answer from an older attempt changes nothing.
create function public.finish_export(p_actor_id uuid, p_export_id uuid, p_attempt integer, p_path text, p_sha256 text, p_size integer, p_error_code text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.exports;
  v_number integer;
begin
  select * into v from public.exports e where e.id = p_export_id for update;
  if not found or not private.may_use_version(p_actor_id, v.version_id) then raise exception 'NOT_FOUND'; end if;
  if v.status <> 'generating' or v.attempts <> p_attempt then return v.status; end if;
  update public.exports set
    status = case when p_error_code is null then 'ready' else 'failed' end, error_code = p_error_code,
    storage_path = p_path, sha256 = p_sha256, size_bytes = p_size, updated_at = now()
  where id = p_export_id;
  select version_number into v_number from public.proposal_versions where id = v.version_id;
  perform private.write_audit(p_actor_id, v.proposal_id, v.version_id,
    case when p_error_code is null then 'document.created' else 'document.failed' end,
    jsonb_strip_nulls(jsonb_build_object('version', v_number, 'export_id', v.id, 'approval_id', v.request_id, 'sha256', p_sha256, 'reason', p_error_code)));
  return case when p_error_code is null then 'ready' else 'failed' end;
end $$;

-- A link always opens the approved version it was made for. Making one needs that version to be current.
create function public.create_client_link(p_actor_id uuid, p_export_id uuid, p_token_hash text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_export public.exports;
  v_proposal public.proposals;
  v_number integer;
  v_expires timestamptz;
begin
  select * into v_export from public.exports e where e.id = p_export_id;
  select * into v_proposal from public.proposals p where p.id = v_export.proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  select version_number into v_number from public.proposal_versions where id = v_export.version_id;
  if v_export.status <> 'ready' or v_proposal.status <> 'approved' or v_proposal.current_version <> v_number then
    raise exception 'NOT_APPROVED';
  end if;
  insert into public.client_links (export_id, proposal_id, token_hash, created_by)
  values (p_export_id, v_proposal.id, p_token_hash, p_actor_id) returning expires_at into v_expires;
  perform private.write_audit(p_actor_id, v_proposal.id, v_export.version_id, 'client_link.created',
    jsonb_build_object('version', v_number, 'export_id', p_export_id, 'expires_at', v_expires));
  return v_expires;
end $$;

create function public.revoke_client_link(p_actor_id uuid, p_link_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.client_links;
  v_version uuid;
begin
  select l.* into v from public.client_links l join public.proposals p on p.id = l.proposal_id
  where l.id = p_link_id and p.owner_id = p_actor_id for update of l;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v.revoked_at is not null then return; end if;
  update public.client_links set revoked_at = now(), revoked_by = p_actor_id where id = p_link_id;
  select version_id into v_version from public.exports where id = v.export_id;
  perform private.write_audit(p_actor_id, v.proposal_id, v_version, 'client_link.revoked', jsonb_build_object('link_id', v.id));
end $$;

-- ---------------------------------------------------------------- access

alter table public.materials enable row level security;
alter table public.exports enable row level security;
alter table public.client_links enable row level security;

-- Files and their text belong to the owner. An approver sees only the quotations saved in a submitted version.
create policy materials_read on public.materials for select to authenticated
  using (private.owns_proposal(proposal_id));
create policy exports_read on public.exports for select to authenticated
  using (private.owns_proposal(proposal_id) or private.can_review_version(version_id));
create policy client_links_read on public.client_links for select to authenticated
  using (private.owns_proposal(proposal_id));

revoke all on public.materials, public.exports, public.client_links from public, anon, authenticated, service_role;
grant select on public.materials, public.exports, public.client_links to authenticated, service_role;

revoke all on function
  private.may_use_version(uuid, uuid),
  public.reserve_material(uuid, uuid, text, text, integer), public.begin_extraction(uuid, uuid),
  public.finish_extraction(uuid, uuid, text, text, text), public.remove_material(uuid, uuid),
  public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb, jsonb),
  public.claim_export(uuid, uuid), public.finish_export(uuid, uuid, integer, text, text, integer, text),
  public.create_client_link(uuid, uuid, text), public.revoke_client_link(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.reserve_material(uuid, uuid, text, text, integer), public.begin_extraction(uuid, uuid),
  public.finish_extraction(uuid, uuid, text, text, text), public.remove_material(uuid, uuid),
  public.complete_generation(uuid, jsonb, jsonb, jsonb, jsonb, jsonb),
  public.claim_export(uuid, uuid), public.finish_export(uuid, uuid, integer, text, text, integer, text),
  public.create_client_link(uuid, uuid, text), public.revoke_client_link(uuid, uuid)
  to service_role;

-- ---------------------------------------------------------------- storage

insert into storage.buckets (id, name, public, file_size_limit) values
  ('materials', 'materials', false, 4194304),
  ('documents', 'documents', false, 4194304)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create function private.may_upload_material(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.materials m where m.storage_path = p_path and m.owner_id = (select auth.uid())
    and m.status = 'reserved' and m.removed_at is null and m.reserved_until > now())
$$;
revoke all on function private.may_upload_material(text) from public, anon, authenticated, service_role;
grant execute on function private.may_upload_material(text) to authenticated;

-- The only rule for browsers. There is none for reading, replacing or deleting.
create policy materials_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'materials' and private.may_upload_material(name));
