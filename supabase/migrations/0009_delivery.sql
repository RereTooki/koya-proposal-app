-- Phase 6: email delivery, provider events and the daily maintenance task.
--
--   * A delivery is claimed before the provider is called. Only the current, approved version can
--     be claimed, and only one delivery of it can be live.
--   * What is sent is frozen in the record. A retry must produce the same content.
--   * "Accepted" means the provider took the email. Delivered and bounced come only from a signed
--     provider event, or from a person who checked and wrote down what they saw.
--   * After 23 hours the provider may have forgotten the idempotency key, so nothing is retried.

create table public.deliveries (
  id uuid primary key,
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  version_id uuid not null references public.proposal_versions (id) on delete restrict,
  export_id uuid not null references public.exports (id) on delete restrict,
  link_id uuid not null references public.client_links (id) on delete restrict,
  recipient text not null check (recipient ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$' and length(recipient) <= 254),
  sender text not null,
  reply_to text,
  subject text not null check (length(subject) between 1 and 300),
  -- The words of the email, with {link} where the client link goes. The token is never stored.
  body_template text not null check (position('{link}' in body_template) > 0),
  link_origin text not null,
  attach_pdf boolean not null,
  pdf_sha256 text not null,
  pdf_size integer not null,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'sending' check (status in
    ('sending', 'accepted', 'delayed', 'delivered', 'bounced', 'complained', 'suppressed', 'failed', 'unknown')),
  attempts integer not null default 1,
  first_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  lease_until timestamptz not null default now() + interval '2 minutes',
  provider_id text,
  error_code text,
  accepted_at timestamptz,
  status_at timestamptz not null default now(),
  resolved_by uuid references public.profiles (id) on delete restrict,
  resolved_note text,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
-- The database's own guard against sending an approved version twice.
create unique index deliveries_one_live on public.deliveries (version_id) where status not in ('failed', 'bounced', 'suppressed');
create index deliveries_proposal_idx on public.deliveries (proposal_id, created_at desc);
create index deliveries_provider_idx on public.deliveries (provider_id);

create table public.delivery_events (
  id text primary key,
  delivery_id uuid references public.deliveries (id) on delete restrict,
  type text not null,
  provider_id text,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  effect text not null
);

create function private.freeze_delivery() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.id, new.proposal_id, new.version_id, new.export_id, new.link_id, new.recipient, new.sender, new.reply_to, new.subject,
      new.body_template, new.link_origin, new.attach_pdf, new.pdf_sha256, new.pdf_size, new.payload_hash, new.first_attempt_at,
      new.created_by, new.created_at)
    is distinct from
     (old.id, old.proposal_id, old.version_id, old.export_id, old.link_id, old.recipient, old.sender, old.reply_to, old.subject,
      old.body_template, old.link_origin, old.attach_pdf, old.pdf_sha256, old.pdf_size, old.payload_hash, old.first_attempt_at,
      old.created_by, old.created_at)
  then
    raise exception 'HISTORY_IS_PERMANENT';
  end if;
  return new;
end $$;
create trigger deliveries_frozen before update on public.deliveries
  for each row execute function private.freeze_delivery();
create trigger deliveries_no_delete before delete on public.deliveries
  for each row execute function private.block_change();
create trigger delivery_events_permanent before update or delete on public.delivery_events
  for each row execute function private.block_change();

-- The export must be of the current, approved version, matching the decision. The proposal is locked.
create function private.sendable_export(p_actor_id uuid, p_export_id uuid) returns public.exports
language plpgsql set search_path = '' as $$
declare
  v_export public.exports;
  v_proposal public.proposals;
begin
  select * into v_export from public.exports e where e.id = p_export_id;
  select * into v_proposal from public.proposals p where p.id = v_export.proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'salesperson') then raise exception 'NOT_ALLOWED'; end if;
  if v_export.status <> 'ready' or v_proposal.status <> 'approved' or not exists (
    select 1 from public.proposal_versions v join public.approval_requests r on r.version_id = v.id
    where v.id = v_export.version_id and v.version_number = v_proposal.current_version
      and r.id = v_export.request_id and r.status = 'approved' and r.content_hash = v.content_hash)
  then
    raise exception 'NOT_APPROVED';
  end if;
  return v_export;
end $$;

create function private.check_send_limits(p_actor_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  -- Sending takes turns here, so two requests cannot both take the last place.
  perform pg_advisory_xact_lock(hashtext('delivery-limits'));
  if (select coalesce(sum(attempts), 0) from public.deliveries where created_by = p_actor_id and last_attempt_at > now() - interval '1 hour') >= 10 then
    raise exception 'LIMIT_SEND_HOURLY';
  end if;
  -- Under the provider's free allowance of 100 a day.
  if (select coalesce(sum(attempts), 0) from public.deliveries where last_attempt_at > now() - interval '24 hours') >= 90 then
    raise exception 'LIMIT_SEND_DAILY';
  end if;
end $$;

create function public.claim_delivery(
  p_actor_id uuid, p_delivery_id uuid, p_export_id uuid, p_recipient text, p_sender text, p_reply_to text, p_subject text,
  p_body_template text, p_link_origin text, p_token_hash text, p_attach boolean, p_pdf_sha256 text, p_payload_hash text
) returns table (delivery_id uuid, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  v_export public.exports := private.sendable_export(p_actor_id, p_export_id);
  v_existing uuid;
  v_version public.proposal_versions;
  v_link uuid;
begin
  select d.id into v_existing from public.deliveries d
  where d.version_id = v_export.version_id and d.status not in ('failed', 'bounced', 'suppressed');
  if found then
    return query select v_existing, 'existing'::text;
    return;
  end if;
  select * into v_version from public.proposal_versions where id = v_export.version_id;
  -- The person confirmed an address. It must still be the approved one.
  if p_recipient is distinct from v_version.intake ->> 'client_email' then raise exception 'RECIPIENT_CHANGED'; end if;
  if p_pdf_sha256 is distinct from v_export.sha256 then raise exception 'DOCUMENT_CHANGED'; end if;
  perform private.check_send_limits(p_actor_id);
  insert into public.client_links (export_id, proposal_id, token_hash, created_by)
  values (p_export_id, v_export.proposal_id, p_token_hash, p_actor_id) returning id into v_link;
  insert into public.deliveries (id, proposal_id, version_id, export_id, link_id, recipient, sender, reply_to, subject, body_template,
    link_origin, attach_pdf, pdf_sha256, pdf_size, payload_hash, created_by)
  values (p_delivery_id, v_export.proposal_id, v_export.version_id, p_export_id, v_link, p_recipient, p_sender, p_reply_to, p_subject,
    p_body_template, p_link_origin, p_attach, v_export.sha256, v_export.size_bytes, p_payload_hash, p_actor_id);
  -- In the same transaction: if this cannot be recorded, nothing is claimed and nothing is sent.
  perform private.write_audit(p_actor_id, v_export.proposal_id, v_export.version_id, 'delivery.requested', jsonb_build_object(
    'delivery_id', p_delivery_id, 'version', v_version.version_number, 'recipient', p_recipient, 'attached', p_attach, 'pdf_sha256', v_export.sha256));
  return query select p_delivery_id, 'claimed'::text;
end $$;

-- A retry of a send whose outcome is not known, with the same key and the same content.
create function public.claim_delivery_retry(p_actor_id uuid, p_delivery_id uuid, p_payload_hash text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.deliveries;
  v_export public.exports;
begin
  select * into v from public.deliveries d where d.id = p_delivery_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  v_export := private.sendable_export(p_actor_id, v.export_id);
  select * into v from public.deliveries d where d.id = p_delivery_id for update;
  if not (v.status = 'unknown' or (v.status = 'sending' and v.lease_until < now())) then raise exception 'DELIVERY_SETTLED'; end if;
  if v.first_attempt_at <= now() - interval '23 hours' then raise exception 'RETRY_CLOSED'; end if;
  if exists (select 1 from public.client_links l where l.id = v.link_id and (l.revoked_at is not null or l.expires_at <= now())) then
    raise exception 'LINK_WITHDRAWN';
  end if;
  if p_payload_hash is distinct from v.payload_hash then raise exception 'CONTENT_CHANGED'; end if;
  perform private.check_send_limits(p_actor_id);
  update public.deliveries set status = 'sending', attempts = attempts + 1, last_attempt_at = now(),
    lease_until = now() + interval '2 minutes', status_at = now(), error_code = null where id = p_delivery_id;
  perform private.write_audit(p_actor_id, v.proposal_id, v.version_id, 'delivery.retried',
    jsonb_build_object('delivery_id', v.id, 'attempt', v.attempts + 1));
  return v.attempts + 1;
end $$;

create function public.finish_delivery(p_delivery_id uuid, p_attempt integer, p_outcome text, p_provider_id text, p_error_code text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.deliveries;
  v_status text := p_outcome;
begin
  select * into v from public.deliveries d where d.id = p_delivery_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_outcome not in ('accepted', 'failed', 'unknown') then raise exception 'INVALID_DECISION'; end if;
  -- An older attempt, or a delivery an event has already moved on, only learns its reference.
  if v.attempts <> p_attempt or v.status not in ('sending', 'unknown') then
    if v.provider_id is null and p_provider_id is not null then
      update public.deliveries set provider_id = p_provider_id, accepted_at = coalesce(accepted_at, now()) where id = v.id;
    end if;
    return v.status;
  end if;
  -- A retry being refused does not show that the first try was never accepted.
  if v_status = 'failed' and v.attempts > 1 then v_status := 'unknown'; end if;
  update public.deliveries set status = v_status, provider_id = coalesce(p_provider_id, provider_id), error_code = p_error_code,
    accepted_at = case when v_status = 'accepted' then now() else accepted_at end, status_at = now() where id = v.id;
  perform private.write_audit(v.created_by, v.proposal_id, v.version_id, 'delivery.' || v_status, jsonb_strip_nulls(jsonb_build_object(
    'delivery_id', v.id, 'recipient', v.recipient, 'reference', p_provider_id, 'reason', p_error_code, 'attempt', p_attempt)));
  return v_status;
end $$;

-- What a person saw in the provider's records.
create function public.resolve_delivery(p_actor_id uuid, p_delivery_id uuid, p_outcome text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.deliveries;
  v_open boolean;
begin
  select d.* into v from public.deliveries d join public.proposals p on p.id = d.proposal_id
  where d.id = p_delivery_id and p.owner_id = p_actor_id for update of d;
  if not found then raise exception 'NOT_FOUND'; end if;
  if length(btrim(coalesce(p_note, ''))) not between 10 and 500 then raise exception 'REASON_REQUIRED'; end if;
  v_open := v.status = 'unknown' or (v.status = 'sending' and v.lease_until < now());
  if not ((v_open and p_outcome in ('accepted', 'delivered', 'bounced', 'failed'))
    or (v.status in ('accepted', 'delayed') and p_outcome in ('delivered', 'bounced'))) then
    raise exception 'DELIVERY_SETTLED';
  end if;
  -- While a same-key retry is still safe, "it was never sent" is not accepted on one look.
  if p_outcome = 'failed' and v.first_attempt_at > now() - interval '23 hours' then raise exception 'TOO_SOON'; end if;
  update public.deliveries set status = p_outcome, status_at = now(), resolved_by = p_actor_id, resolved_note = btrim(p_note) where id = v.id;
  perform private.write_audit(p_actor_id, v.proposal_id, v.version_id, 'delivery.verified',
    jsonb_build_object('delivery_id', v.id, 'outcome', p_outcome, 'from', v.status, 'reason', btrim(p_note)));
end $$;

-- One signed provider event. Each is applied once, and a status never moves backwards.
create function public.record_delivery_event(p_event_id text, p_type text, p_provider_id text, p_delivery_id uuid, p_occurred_at timestamptz)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.deliveries;
  v_status text;
  v_from text[] := array['sending', 'unknown', 'accepted', 'delayed'];
  v_effect text;
begin
  -- The same event arriving twice at once waits here, then sees the first one.
  perform pg_advisory_xact_lock(hashtext(p_event_id));
  if exists (select 1 from public.delivery_events where id = p_event_id) then return 'duplicate'; end if;
  select * into v from public.deliveries d
  where d.id = p_delivery_id or (p_delivery_id is null and d.provider_id = p_provider_id) for update;
  v_status := case p_type
    when 'email.sent' then 'accepted' when 'email.delivery_delayed' then 'delayed' when 'email.delivered' then 'delivered'
    when 'email.bounced' then 'bounced' when 'email.complained' then 'complained' when 'email.failed' then 'failed'
    when 'email.suppressed' then 'suppressed' end;
  if v_status = 'accepted' then v_from := array['sending', 'unknown'];
  elsif v_status = 'delayed' then v_from := array['sending', 'unknown', 'accepted'];
  elsif v_status = 'complained' then v_from := v_from || 'delivered'::text;
  end if;
  if v.id is null then v_effect := 'unmatched';
  elsif v.provider_id is not null and p_provider_id is distinct from v.provider_id then v_effect := 'mismatch';
  elsif v_status is null or not v.status = any (v_from) then v_effect := 'ignored';
  else v_effect := 'applied';
  end if;
  insert into public.delivery_events (id, delivery_id, type, provider_id, occurred_at, effect)
  values (p_event_id, v.id, p_type, p_provider_id, p_occurred_at, v_effect);
  if v_effect = 'applied' then
    update public.deliveries set status = v_status, provider_id = coalesce(provider_id, p_provider_id), status_at = now(),
      accepted_at = coalesce(accepted_at, case when v_status not in ('failed', 'suppressed') then p_occurred_at end) where id = v.id;
    perform private.write_audit(null, v.proposal_id, v.version_id, 'delivery.' || v_status,
      jsonb_build_object('delivery_id', v.id, 'recipient', v.recipient, 'reference', p_provider_id, 'source', 'provider event'));
  end if;
  return v_effect;
end $$;

-- Tidies work that was interrupted. Running it again changes nothing.
create function public.run_maintenance() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_delivery public.deliveries;
  v_run public.generation_runs;
  v_export public.exports;
  v_deliveries integer := 0;
  v_runs integer := 0;
  v_exports integer := 0;
  v_files integer;
begin
  for v_delivery in select * from public.deliveries where status = 'sending' and lease_until < now() for update skip locked loop
    update public.deliveries set status = 'unknown', error_code = 'interrupted', status_at = now() where id = v_delivery.id;
    perform private.write_audit(null, v_delivery.proposal_id, v_delivery.version_id, 'delivery.unknown',
      jsonb_build_object('delivery_id', v_delivery.id, 'reason', 'interrupted'));
    v_deliveries := v_deliveries + 1;
  end loop;
  for v_run in select * from public.generation_runs where status = 'running' and expires_at <= clock_timestamp() for update skip locked loop
    perform private.close_run(v_run, 'expired', null, null);
    v_runs := v_runs + 1;
  end loop;
  for v_export in select * from public.exports where status = 'generating' and updated_at < now() - interval '10 minutes' for update skip locked loop
    update public.exports set status = 'failed', error_code = 'interrupted', updated_at = now() where id = v_export.id;
    perform private.write_audit(null, v_export.proposal_id, v_export.version_id, 'document.failed',
      jsonb_build_object('export_id', v_export.id, 'reason', 'interrupted'));
    v_exports := v_exports + 1;
  end loop;
  update public.materials set status = 'failed', error_code = 'extraction_error', updated_at = now()
  where status = 'extracting' and updated_at < now() - interval '10 minutes';
  get diagnostics v_files = row_count;
  return jsonb_build_object('deliveries', v_deliveries, 'generation_runs', v_runs, 'documents', v_exports, 'files', v_files);
end $$;

-- ---------------------------------------------------------------- access

alter table public.deliveries enable row level security;
alter table public.delivery_events enable row level security;
create policy deliveries_read on public.deliveries for select to authenticated
  using (private.owns_proposal(proposal_id) or private.can_review_version(version_id));

revoke all on public.deliveries, public.delivery_events from public, anon, authenticated, service_role;
grant select on public.deliveries to authenticated, service_role;
grant select on public.delivery_events to service_role;

revoke all on function
  private.freeze_delivery(), private.sendable_export(uuid, uuid), private.check_send_limits(uuid),
  public.claim_delivery(uuid, uuid, uuid, text, text, text, text, text, text, text, boolean, text, text),
  public.claim_delivery_retry(uuid, uuid, text), public.finish_delivery(uuid, integer, text, text, text),
  public.resolve_delivery(uuid, uuid, text, text), public.record_delivery_event(text, text, text, uuid, timestamptz),
  public.run_maintenance()
  from public, anon, authenticated, service_role;
grant execute on function
  public.claim_delivery(uuid, uuid, uuid, text, text, text, text, text, text, text, boolean, text, text),
  public.claim_delivery_retry(uuid, uuid, text), public.finish_delivery(uuid, integer, text, text, text),
  public.resolve_delivery(uuid, uuid, text, text), public.record_delivery_event(text, text, text, uuid, timestamptz),
  public.run_maintenance()
  to service_role;
