-- Puts back the two rules that pause_detail_checks.sql paused. Safe to run more than once.
begin;
alter table public.generation_runs enable trigger generation_runs_details_accepted;
alter table public.approval_requests enable trigger approval_requests_details_accepted;
commit;
-- Both rows must say "on".
select tgname as rule, case tgenabled when 'O' then 'on' else 'OFF' end as state
from pg_trigger where tgname in ('generation_runs_details_accepted', 'approval_requests_details_accepted') order by 1;
