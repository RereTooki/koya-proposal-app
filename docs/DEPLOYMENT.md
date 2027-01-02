# Deployment guide

**Status on 1 January 2027: deployed** at <https://koya-proposal-app-murex.vercel.app>, from `main`. The application code was released in commit `8d5da61`, with 10 of 10 live checks passed; later commits change documents only. Later releases, with migrations 0010 to 0012, are recorded in sections 13 and 14. The source is public at <https://github.com/RereTooki/koya-proposal-app>. Current position: `PROJECT_STATUS.md`; results: `TEST_EVIDENCE.md`. Sections 3 to 6 describe how the environments were **first** set up, for anyone repeating it: the empty-database expectations there do not describe production today.

## 1. How the environments are separated

| | Test | Production |
|---|---|---|
| Runs on | Your computer, and Vercel **Preview** | Vercel **Production** |
| Supabase project | `proposal-app-test` | `proposal-app-production` |
| Settings live in | `.env.local`, and Vercel Preview variables | `.env.live.local`, and Vercel Production variables |
| Automated tests | Yes | **Never** |

GitHub holds no secrets, which matters more now that the repository is public. Every `.env` file except `.env.example` is ignored by Git.

## 2. Environment variables

Set these in Vercel. Names only are listed here; never write a value into this repository.

| Name | Environments | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Production, Preview | Safe in the browser. Supabase **Connect** |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production, Preview | Safe in the browser. **Project Settings > API Keys** |
| `SUPABASE_SECRET_KEY` | Production, Preview | **Sensitive.** Server only |
| `ANTHROPIC_API_KEY` | Production | **Sensitive.** Server only |
| `ANTHROPIC_MODEL` | Production | A model listed with its price in `src/lib/generation/models.ts` |
| `APP_URL` | Production | The production address, used in emailed links |
| `RESEND_API_KEY` | Production | **Sensitive.** A sending-only key for the sending subdomain |
| `EMAIL_FROM` | Production | An address at `mail.reretooki.com` |
| `EMAIL_DOMAIN_VERIFIED` | Production | `true` only once Resend shows the domain verified |
| `EMAIL_REPLY_TO` | Production | Optional. Used when the salesperson's address is a made-up one |
| `RESEND_WEBHOOK_SECRET` | Production | **Sensitive.** From the Resend webhook page |
| `CRON_SECRET` | Production | **Sensitive.** At least 16 characters; 32 or more is better |

Preview holds only the three Supabase names, with **test** project values, so a preview cannot generate, send or reach production.

On your computer only, never in Vercel: `SUPABASE_DB_URL` (migrations and backup) and `ALLOW_TEST_DATA` (automated tests, in `.env.local` only).

A change to a variable takes effect only after a new deployment.

## 3. Create the production Supabase project

**First, count your active projects.** The free plan allows two **active** projects across every organisation where you are Owner or Administrator. Paused projects do not count.

1. Sign in at <https://supabase.com/dashboard>.
2. Look at each organisation in the list at the top left and count projects that are not paused.
3. `proposal-app-test` is one. **If you already have two, stop** and decide which to pause. Do not pause the test project: the tests need it.

**Create it.**

1. Click **New project** and choose your free organisation.
2. Name: `proposal-app-production`.
3. Database password: letters and numbers only, at least 24 characters, **different from the test one**. Save it in your password manager.
4. Region: **West EU (Ireland)**, the same as the test project. `vercel.json` places the app's server code in Dublin beside it.
5. Keep the plan **Free**. Leave the Data API enabled.
6. Click **Create new project** and wait until it is ready.

**Turn off public sign-up.**

1. In the left bar, open **Authentication**, then **Sign In / Providers**.
2. Turn **Allow new users to sign up** off, and save.
3. Leave the **Email** provider on. People need it to sign in.

## 4. Connect your computer to production, safely

In PowerShell, in the project folder:

```powershell
notepad .env.live.local
```

Choose **Yes** to create it. Paste these four lines, then replace each value with the **production** one:

```
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_replace_me
SUPABASE_SECRET_KEY=sb_secret_replace_me
SUPABASE_DB_URL=postgresql://postgres.your-project-ref:your-password@your-pooler-host:5432/postgres
```

For `SUPABASE_DB_URL`, use **Connect > Session pooler** and replace the password placeholder. Save and close. Do not edit `.env.local`.

**Check the target. This changes nothing:**

```powershell
npm run db:check:live
```

Before going further, confirm all of these:

- [ ] The first line says `PRODUCTION project "..."`.
- [ ] That reference matches the address of **proposal-app-production** in your browser (`supabase.com/dashboard/project/<reference>`).
- [ ] On a new project, every migration says `PENDING`.
- [ ] `public sign-up: disabled`.

**Why this is safe.** The live commands read only `.env.live.local`, never values left in the terminal. They refuse if it points at the test project, if its two addresses belong to different projects, if it holds the test secret key or `ALLOW_TEST_DATA=true`, and they change nothing until you type the project reference. The server address cannot be used to tell projects apart: it is the same for both.

## 5. Create the tables and accounts

**Migrations**, applied in order (0001 to 0012), each all-or-nothing. Sections 13 and 14 record the release of 0010 to 0012:

```powershell
npm run db:migrate:live
```

Type the project reference when asked. It should end with `Database is up to date.` Running it again is safe and changes nothing. Then:

```powershell
npm run db:check:live
```

Expect every migration `Applied`, and `accounts: 0`, `test accounts: 0`, `proposals: 0`, `tables without rls: 0`.

**Accounts.** Replace the example addresses and names with real ones, different from your test accounts:

```powershell
node scripts/create-user.mjs --live --email seller@yourdomain.com --name "Your Seller Name" --role salesperson
```

```powershell
node scripts/create-user.mjs --live --email approver@yourdomain.com --name "Your Approver Name" --role approver
```

Each asks for the project reference and shows a password **once**. Save it in your password manager. No email is sent. Never copy test data into production.

## 6. Vercel

**Before you start:** the latest code must be on GitHub (`git push`), because Vercel builds from GitHub.

**Account.** Go to <https://vercel.com/signup>, choose **Hobby** (free), then **Continue with GitHub**.

Hobby is for personal, non-commercial use. This assessed project fits. Real business use would need a paid plan.

**Import.**

1. On the dashboard click **Add New... > Project**.
2. Under **Import Git Repository**, find `koya-proposal-app` and click **Import**. If it is missing, click **Adjust GitHub App Permissions** and allow access to that one repository.
3. Check: **Framework Preset** `Next.js`; **Root Directory** `./` (leave as it is, `package.json` is at the top). Do not change the build or install commands.
4. Open **Environment Variables** and add the three names from section 2 with the **production** values. If there is an environment choice, pick **Production** only. Mark `SUPABASE_SECRET_KEY` as Secret or Sensitive.
5. Check all three, then click **Deploy**. Do not click it with any of them missing.

**Separate Preview from Production.** Straight after the first deployment:

1. Open the project, then **Settings > Environment Variables**. These steps cover the three Supabase names.
2. Edit each of the three so it applies to **Production** only.
3. Add each again with the **test** project's value, applying to **Preview** only.
4. Leave **Development** empty.

**Other settings.**

| Where | Check |
|---|---|
| Settings > Build and Deployment > Node.js Version | `24.x`. `package.json` also sets this |
| Settings > Functions > Function Regions | Dublin (`dub1`) |
| Settings > Deployment Protection | **Vercel Authentication** on, so preview links are private |
| Settings > Environments > Production | Branch is `main` |
| Git Fork Protection (public repository) | On, so a pull request from a stranger's fork is not built without approval. Not yet checked |

**Supabase address setting.** Copy the production web address from Vercel (the short one under **Domains**, not a long per-deployment one). In the production Supabase project open **Authentication > URL Configuration**, set **Site URL** to it and save. The app sends no sign-in emails, so this is only a safe default.

**Email.** Verify the sending subdomain in Resend (see `SETUP.md`, Part D). Then in Resend add a webhook to `https://<your address>/api/webhooks/resend` for `email.sent`, `delivered`, `delivery_delayed`, `bounced`, `complained`, `failed` and `suppressed`, put its signing secret in `RESEND_WEBHOOK_SECRET`, and redeploy.

**Daily task.** `vercel.json` schedules `/api/cron/daily` at 03:00 UTC. Vercel sends `CRON_SECRET` with it.

## 7. Deploying changes, and rolling back

**Deploying:**

1. Run the checks in `README.md` on your computer.
2. If there is a new migration: back up, apply it to test and then to production (`npm run db:check:live`, then `npm run db:migrate:live`).
3. Push a branch and check its Preview.
4. Merge into `main`. Vercel builds and publishes it. Wait for **Ready**, then verify (section 8).

**Roll back the app:** Vercel project > **Deployments** (or the Production card) > **Instant Rollback**. On Hobby you can return only to the immediately previous deployment. Afterwards Vercel stops publishing new pushes automatically: to resume, open a good deployment and choose **Promote to Production**. A rollback does not change environment variables.

**The database does not roll back.** Migrations only move forward. Fix a database problem with a new, numbered migration, never by editing an applied one.

## 8. Verification after deployment

Run the automatic, read-only checks (replace the address):

```powershell
node scripts/verify-live.mjs https://your-project.vercel.app
```

It checks that the sign-in page loads with its security headers, that signed-out visitors are sent to sign in, and that no secret is in that page or its scripts.

Then check by hand with the production accounts. **Anything saved in production is permanent**, so name records clearly and never use a real client's details.

| Check | Expect |
|---|---|
| Sign in as each role | Each reaches their own dashboard |
| Signed out, open a proposal's address | The sign-in page |
| Generate, submit, approve with the other account, create the PDF | Each step appears in the history |
| Send to `delivered@resend.dev` | Accepted, then Delivered |
| Open a client link, withdraw it, open it again | The PDF, then refused |
| Open `/api/cron/daily` without the secret | Refused |
| Vercel request logs after opening a link | `/d/`, `/d` and `/d/view.js` only; no token |
| `npm run db:check:live` | Every migration applied, no test accounts, sign-up disabled, 0 tables without row security |

Record real results in `TEST_EVIDENCE.md`.

## 9. Backups on the free plan

The free plan has **no automatic backups**.

```powershell
npm run db:backup:live
```

This saves all records and the list of accounts (no passwords) to a file in `backups/`. Do it before every migration and at least weekly while the app is in use. The file holds client information: keep it private, and copy it somewhere other than this computer.

**Restoring is manual and has not been tested.** It would mean: new project, run the migrations, recreate the accounts, then load the records with their original IDs. For real business use, test a restore first, or add `pg_dump` (free, from the PostgreSQL tools) for a standard backup file. It does not include stored files (uploads and PDFs), which would need their own backup.

**Pausing.** Free Supabase projects pause after about a week without activity, and the app stops working until you click **Restore** in the dashboard. Sign in to the live app shortly before any demonstration or review.

## 10. Security checklist

- [ ] Public sign-up is off in **both** Supabase projects.
- [ ] Production and test have different database passwords and keys.
- [ ] Vercel Production holds production values; Preview holds test values.
- [ ] `SUPABASE_DB_URL` and `ALLOW_TEST_DATA` are not in Vercel.
- [ ] No name starting `NEXT_PUBLIC_` holds a secret.
- [ ] `git status` never lists `.env.local`, `.env.live.local` or `backups/`.
- [ ] Two-step sign-in is on for your GitHub, Supabase and Vercel accounts.
- [ ] `db:check:live` shows `tables without rls: 0`.
- [ ] If a secret is ever exposed: create a new one in Supabase, update Vercel and `.env.live.local`, redeploy, then delete the old one.

**Logs.** In production the app writes one JSON line per event to the console. Read them in Vercel under **Logs**. No file is written there; `logs/app.log` exists only for local runs.

## 11. Release record: client links without the token in the path

Done on 31 December 2026 (F51, T95). No database change and no new setting.

1. Checked on a Vercel Preview with the test database: display, download, refused links and request logs. The first Preview showed F52, fixed before release.
2. Merged into `main` as `a1ac2de` and deployed to production.
3. Withdrew all three links made before the deployment. This matters: an old token already in a log would still open the document in the new form of address.
4. Opened a new link on production, checked the PDF's SHA-256, withdrew it, saw it refused, and read the logs.

Rolling back to a deployment from before `a1ac2de` would bring back tokens in paths, and links made since would not open there.

## 13. Release record: safeguards and migration 0010

**Done on 1 January 2027.** Production runs commit `bd9718b` (deployment `dpl_6XjKV6YnqSQ8PCreeBF9GF4o7STW`) with migration `0010_checks_and_withdrawal.sql`.

What was done, in order:

1. Before pushing, Vercel **Ignored Build Step** was set to **Don't build anything**. The push did not reach Production.
2. Backed up with `npm run db:backup:live`; `npm run db:check:live` showed only `0010` pending.
3. `npm run db:migrate:live`, then checked the schema, access rules and record counts.
4. Set the Ignored Build Step back to **Automatic** and redeployed the latest commit (`vercel redeploy`). It reached **Ready**.
5. `verify-live.mjs` passed 10 of 10, followed by read-only checks and one real generation (see `TEST_EVIDENCE.md`). A submission and approval were not made on the new release.

Between steps 3 and 4 the old app could not submit proposals, so keep that gap short in a similar release.

**Pushing to `main` deploys.** Rolling the app back alone would leave submission broken, because the database does not roll back. Fix forward instead.

## 14. Release record: details checks, and migrations 0011 and 0012

**Done.** Production runs commit `b37f19c` with both migrations, released with the steps below. All of them succeeded, and the way back was not needed. No environment variable changes. No new package, service or permission, except that the Production Claude key must be allowed to use `claude-haiku-5-5`.

**Order: the app first, then the migrations at once.** Both halves are needed before anything can be generated or submitted. In this order the gap is about a minute. Pages open and drafts save during it, generating and submitting are refused with a message, and nothing is lost. If a migration fails, the database is as it was and the older app still works with it.

**What the migrations do.** They add one table, its functions, and one rule on new rows in each of two tables. `0012` replaces three functions that `0011` adds. They change, move and delete no existing row. Rehearsed on the test project on 2 January: from the state of `0010`, both took 0.4 seconds, and all 60,616 rows in the other 11 tables were identical afterwards. The rehearsal was then undone.

**Existing Production records.** Versions, approvals, PDFs, links, deliveries and history stay as they are. A proposal that is waiting for approval can still be decided. An unsubmitted one is checked when it is next generated or submitted.

Before:

1. In the Claude Console, check that the workspace of the Production key allows `claude-haiku-5-5`, and that it has credit.
2. In Vercel, check that **Ignored Build Step** is **Automatic**.
3. `npm run db:backup:live`
4. `npm run db:check:live`. Only `0011_input_screening.sql` and `0012_safeguards.sql` may say PENDING.

Release:

5. Commit and push to `main`. Vercel builds and publishes it by itself.
6. When Vercel shows **Ready**, run `npm run db:migrate:live` at once and confirm.
7. `npm run db:check:live`. Nothing may say PENDING, and tables without row security must be 0.
8. `npm run verify:live -- https://koya-proposal-app-murex.vercel.app`. All 10 checks must pass.
9. Sign in and make one draft named as a deployment check, with needs "nmasd msfsj asm soap ksew savv" and scope "A system for the business operations." (The free rules let both through, so Claude is asked.) Choose **Generate proposal**. A request for more detail shows that the key, the model and the database work together. It costs under $0.01 and writes no proposal. If the details are accepted instead, a normal generation follows, at about $0.01.

**If something goes wrong:**

| What | Do |
|---|---|
| The build fails | Nothing was released. Do not run the migrations |
| A migration fails | It undoes itself. Run step 6 again once. If it fails again, use Vercel **Instant Rollback**. If `0011` is listed as applied, also do the next row |
| The new app must be taken back after the migrations | Run `supabase/rollback/pause_detail_checks.sql` in the Production Supabase **SQL Editor**, then Vercel **Instant Rollback**. Without the first step the older app can neither generate nor submit |
| The new app is live again | Run `supabase/rollback/resume_detail_checks.sql`. Both rows must say `on` |
| Every check says the service is unavailable | The key may not be allowed to use the model. Allow it in the Claude Console. No new release is needed |

The pause was tested in the rehearsal: the older kind of request was refused, then allowed, then refused again after the resume.

## 12. Release record: diagnostic log and reviewer documentation

Released on 1 January 2027 from commit `8d5da61`. No database change and no new setting. `verify-live.mjs` passed 10 of 10, and start-up log lines appeared in Vercel's logs. Other log events have not been checked one by one in production. The client-link checks of section 11 were made on `a1ac2de` and were not repeated. Later the same day, the Production demonstrations produced file, generation, approval, PDF, email and webhook events there (see `TEST_EVIDENCE.md`).
