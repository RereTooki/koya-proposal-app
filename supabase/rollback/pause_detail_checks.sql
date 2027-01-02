-- Emergency use only, after an app rollback. Not a migration, and never run by npm run db:migrate.
--
-- After migrations 0011 and 0012 the database takes a generation or a submission only when the details
-- were checked. An app from before them cannot check, so after a rollback it could do neither.
-- This pauses those two rules. Every other rule stays: ownership, versions, flags, limits, approval.
-- It changes no record. Run resume_detail_checks.sql as soon as the new app is live again.
begin;
alter table public.generation_runs disable trigger generation_runs_details_accepted;
alter table public.approval_requests disable trigger approval_requests_details_accepted;
commit;
