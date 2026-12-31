# Deployment guide

**Status on 31 December 2026: deployed and verified** at <https://koya-proposal-app-murex.vercel.app>. Tests T115 to T120 passed; T115 to T118 include manual testing by the user. Results are in `TEST_EVIDENCE.md`. The production database holds two accounts and one deliberate record, `Deployment check - please ignore`, which is kept. This covers Phase 2 only: generation, approval, PDF, uploads and email are not built yet.

## 1. How the environments are separated

| | Test | Production |
|---|---|---|
| Runs on | Your computer, and Vercel **Preview** | Vercel **Production** |
| Supabase project | `proposal-app-test` | `proposal-app-production` |
| Settings live in | `.env.local`, and Vercel Preview variables | `.env.live.local`, and Vercel Production variables |
| Automated tests | Yes | **Never** |

GitHub holds no secrets. Every `.env` file except `.env.example` is ignored by Git.

## 2. Environment variables

The app reads exactly three (`src/lib/env.ts`):

| Name | In Vercel | Where to find it in Supabase |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Ordinary value. Safe in the browser | **Connect** button at the top of the project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Ordinary value. Safe in the browser | **Project Settings > API Keys**, starts `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | **Secret** (or "Sensitive"). Server only | **Project Settings > API Keys**, starts `sb_secret_` |

On your computer only, never in Vercel:

| Name | Used by |
|---|---|
| `SUPABASE_DB_URL` | Migrations and backup |
| `ALLOW_TEST_DATA` | Automated tests, in `.env.local` only |

For generation and email (all server only): `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `APP_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_DOMAIN_VERIFIED`, `EMAIL_REPLY_TO` (optional), `RESEND_WEBHOOK_SECRET`, `CRON_SECRET`. See `SETUP.md`, Parts D and F. The daily task is declared in `vercel.json`.

**Before deploying this version**, apply migrations 0005 to 0009 to production, after a backup.

A change to a variable in Vercel takes effect only after a new deployment.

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
- [ ] All four migrations say `PENDING`.
- [ ] `public sign-up: disabled`.

**Why this is safe.** The live commands read only `.env.live.local`, never values left in the terminal. They refuse if it points at the test project, if its two addresses belong to different projects, if it holds the test secret key or `ALLOW_TEST_DATA=true`, and they change nothing until you type the project reference. The server address cannot be used to tell projects apart: it is the same for both.

## 5. Create the tables and accounts

**Migrations**, applied in order (0001 to 0009), each all-or-nothing:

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

1. Open the project, then **Settings > Environment Variables**.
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

**Supabase address setting.** Copy the production web address from Vercel (the short one under **Domains**, not a long per-deployment one). In the production Supabase project open **Authentication > URL Configuration**, set **Site URL** to it and save. The app sends no sign-in emails, so this is only a safe default.

Do not add `reretooki.com` or change any DNS record in this phase.

## 7. Deploying changes, and rolling back

**Deploying:** run the tests on your computer, apply any new migration to test and then production (back up first), then `git push`. Vercel builds `main` and publishes it. Other branches become private previews using the test project.

**Roll back the app:** Vercel project > **Deployments** (or the Production card) > **Instant Rollback**. On Hobby you can return only to the immediately previous deployment. Afterwards Vercel stops publishing new pushes automatically: to resume, open a good deployment and choose **Promote to Production**. A rollback does not change environment variables.

**The database does not roll back.** Migrations only move forward. Fix a database problem with a new, numbered migration, never by editing an applied one.

## 8. Verification after deployment

Run the automatic, read-only checks (replace the address):

```powershell
node scripts/verify-live.mjs https://your-project.vercel.app
```

It checks that the sign-in page loads with its security headers, that signed-out visitors are sent to sign in, and that no secret is in that page or its scripts.

Then by hand, using the production accounts. **Anything you save in production is permanent**, so use one record only, named `Deployment check - please ignore`:

| Test | Do this | Expect |
|---|---|---|
| T115 | Sign in as salesperson, then as approver | Each reaches their own dashboard |
| T116 | Try search, a status filter and Clear as both | Correct results. The approver's queue is empty, because submission arrives in Phase 4 |
| T117 | Create the record, edit it, open Version history, restore version 1 | Version 1, then 2, then 3. Earlier ones unchanged |
| T118 | Copy the proposal's address. Open it signed out, then as the approver | Sign-in page; then "Proposal not found" |
| T119 | `npm run db:check:live` | `test accounts: 0`, and only the accounts and record you made |
| T120 | The verify script above | All checks pass |

Record the real results in `TEST_EVIDENCE.md`. The app is "deployed" only when all of T115 to T120 pass.

## 9. Backups on the free plan

The free plan has **no automatic backups**.

```powershell
npm run db:backup:live
```

This saves all records and the list of accounts (no passwords) to a file in `backups/`. Do it before every migration and at least weekly while the app is in use. The file holds client information: keep it private, and copy it somewhere other than this computer.

**Restoring is manual and has not been tested.** It would mean: new project, run the migrations, recreate the accounts, then load the records with their original IDs. For real business use, test a restore first, or add `pg_dump` (free, from the PostgreSQL tools) for a standard backup file. Uploaded files (Phase 5) will need their own backup.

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

## 11. Moving to client links without the token in the path

No database change and no new setting. Deploy first, then withdraw, so that no link in the old form is made in between.

1. **Preview.** Push the branch. In the Preview deployment, signed in with a test account, open an approved proposal and choose **Create client link**. Open the link in a private window. If Vercel asks for a sign-in first, that is Preview's own protection.
2. In Vercel, open **Logs** within the hour. The requests must read `/d/`, `/d` and `/d/view.js` only, with nothing after `/d/` but `view.js`.
3. **Production.** Merge to `main` and wait for the deployment to be Ready.
4. **Withdraw every link made before that deployment**, as the proposal's owner, with **Withdraw** beside each. This matters: an old token already in a log would still open the document in the new form of address.
5. Check that an old link says it no longer works, make one new link, open it, and check the log as in step 2. Then mark T95.

To go back, promote the previous deployment. Links made in the new form do not open there.
