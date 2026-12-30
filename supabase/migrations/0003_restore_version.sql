-- Restoring an earlier version: copy it forward as a new version. Nothing old changes.
--
-- The copy goes through save_version, so ownership, the expected-version check, status,
-- superseding a pending approval and the normal audit entry behave exactly as for an edit.
-- A second audit entry records which version was restored.
--
-- A new version has no approval of its own, so it never inherits an earlier one.

create function public.restore_version(
  p_actor_id uuid, p_proposal_id uuid, p_source_version integer, p_expected_version integer
) returns table (restored_version integer, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.proposals;
  v_current public.proposal_versions;
  v_source public.proposal_versions;
  v_terms jsonb;
  v_saved record;
begin
  -- The lock makes two restores, or a restore and an edit, take turns.
  select * into v_proposal from public.proposals where id = p_proposal_id for update;
  if not found or v_proposal.owner_id is distinct from p_actor_id then
    raise exception 'NOT_FOUND';
  end if;
  select * into v_current from public.proposal_versions v
  where v.proposal_id = p_proposal_id and v.version_number = v_proposal.current_version;

  -- The same request sent twice (double click, or a lost reply) finds the first result.
  if v_proposal.current_version = p_expected_version + 1
    and v_current.author_id = p_actor_id and v_current.change_kind = 'restore'
    and exists (select 1 from public.audit_events a
      where a.version_id = v_current.id and a.action = 'version.restored'
        and (a.details ->> 'source_version')::integer = p_source_version)
  then
    return query select v_current.version_number, 'already_restored'::text;
    return;
  end if;

  if v_proposal.current_version is distinct from p_expected_version then
    raise exception 'VERSION_CONFLICT'
      using detail = format('Current version is %s.', v_proposal.current_version);
  end if;
  select * into v_source from public.proposal_versions v
  where v.proposal_id = p_proposal_id and v.version_number = p_source_version;
  if not found then raise exception 'NOT_FOUND'; end if;

  -- A price or timeline stays confirmed only if the current version confirms exactly the
  -- same term. An older confirmation may no longer be true, so it must be given again.
  select coalesce(jsonb_agg(
    case when t.term ->> 'status' = 'confirmed' and not exists (
        select 1 from jsonb_array_elements(v_current.commercial_terms) c where c = t.term)
      then jsonb_set(t.term, '{status}', '"unresolved"')
      else t.term end
    order by t.position), '[]')
  into v_terms
  from jsonb_array_elements(v_source.commercial_terms) with ordinality as t(term, position);

  if private.content_hash(v_source.intake, v_source.sections, v_terms, v_source.sources, v_source.flags)
    = v_current.content_hash then
    return query select v_current.version_number, 'unchanged'::text;
    return;
  end if;

  select * into v_saved from public.save_version(
    p_actor_id, p_proposal_id, p_expected_version, 'restore',
    v_source.intake, v_source.sections, v_terms, v_source.sources, v_source.flags);
  perform private.write_audit(p_actor_id, p_proposal_id, v_saved.version_id, 'version.restored',
    jsonb_build_object('version', v_saved.version_number, 'source_version', p_source_version));
  return query select v_saved.version_number, 'restored'::text;
end $$;

-- Server only, like the other functions that save content.
revoke all on function public.restore_version(uuid, uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.restore_version(uuid, uuid, integer, integer) to service_role;
