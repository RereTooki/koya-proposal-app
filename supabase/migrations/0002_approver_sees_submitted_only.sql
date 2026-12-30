-- Finding F6: an approver could read details of edits that were never submitted.
--
-- Cause: public.proposals holds the owner's latest names, status and version number,
-- and its read rule opened the whole row to approvers once any version had been
-- submitted. Audit history used the same proposal-wide rule.
--
-- Fix: the live proposal row belongs to its owner. Approvers read submissions, and
-- each submission takes its details from the permanent version it names.

drop policy proposals_read on public.proposals;
create policy proposals_read on public.proposals for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy audit_read on public.audit_events;
create policy audit_read on public.audit_events for select to authenticated
  using (private.owns_proposal(proposal_id) or private.can_review_version(version_id));

-- Only the two policies above used this, and its proposal-wide check was the mistake.
drop function private.can_review_proposal(uuid);

-- One row per submission. security_invoker makes the reader's own row-level security
-- apply to both tables, so this view cannot reveal anything the tables would not.
create view public.approval_queue with (security_invoker = true) as
  select r.id as request_id, r.proposal_id, r.version_id, v.version_number,
    btrim(v.intake ->> 'company_name') as company_name,
    btrim(v.intake ->> 'client_name') as client_name,
    r.status, r.submitted_by, r.submitted_at, r.decided_at
  from public.approval_requests r
  join public.proposal_versions v on v.id = r.version_id;

revoke all on public.approval_queue from public, anon, authenticated, service_role;
grant select on public.approval_queue to authenticated;
