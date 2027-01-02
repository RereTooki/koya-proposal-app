import "./setup";
import { withDatabase } from "./helpers";

/**
 * The limits of 10 an hour and 100 a day are real in the test project too. This moves finished
 * runs made by earlier test accounts back one day (except the last two minutes, which may belong to a suite running now), so that repeating the tests does not use up
 * today's limit. Nothing is deleted. Runs made by real accounts, and by the live Claude tests, are not touched.
 */
export default async function ageTestRuns() {
  await withDatabase(async (db) => {
    await db.query("begin");
    await db.query("lock table public.generation_runs in exclusive mode");
    await db.query("alter table public.generation_runs disable trigger generation_runs_finished_permanent");
    await db.query(`update public.generation_runs set created_at = created_at - interval '1 day', expires_at = expires_at - interval '1 day', finished_at = finished_at - interval '1 day'
      where created_at between now() - interval '24 hours' and now() - interval '2 minutes' and (status <> 'running' or expires_at < now())
        and requested_by in (select id from auth.users where email like 'test-%@example.com' and email not like 'test-live%')`);
    await db.query("alter table public.generation_runs enable trigger generation_runs_finished_permanent");
    // The same for checks of the call details, which have their own limits.
    await db.query("lock table public.input_screenings in exclusive mode");
    await db.query("alter table public.input_screenings disable trigger input_screenings_finished_permanent");
    await db.query(`update public.input_screenings set created_at = created_at - interval '1 day', expires_at = expires_at - interval '1 day', finished_at = finished_at - interval '1 day'
      where created_at between now() - interval '24 hours' and now() - interval '2 minutes' and (status <> 'running' or expires_at < now())
        and requested_by in (select id from auth.users where email like 'test-%@example.com' and email not like 'test-live%')`);
    await db.query("alter table public.input_screenings enable trigger input_screenings_finished_permanent");
    // The same for the limit on emails. Only test accounts, and the records themselves are kept.
    await db.query(`update public.deliveries set last_attempt_at = last_attempt_at - interval '1 day'
      where last_attempt_at between now() - interval '24 hours' and now() - interval '2 minutes'
        and created_by in (select id from auth.users where email like 'test-%@example.com')`);
    await db.query("commit");
  });
}
