# Phases 9 and 10: deployment and submission

Deadline: Friday 1 January 2027, 11:59 PM Africa/Lagos. **Nothing below that touches production has been done.** Each part starts only when the owner approves it. The owner runs every command, commit, push, merge and deployment.

Production today: <https://koya-proposal-app-murex.vercel.app> runs the Phase 2 code from `main`. By our records its database has migrations 0001 to 0004.

## A. Deployment, in this order

The database comes first: merging to `main` publishes the new code at once.

| # | Step | Done when |
|---|---|---|
| 1 | Commit and push `phase-3` | GitHub shows the commit |
| 2 | Vercel > Settings > Environment Variables: Preview holds only **test** Supabase values, and no Resend, Anthropic or cron values | A preview cannot send, spend or reach production |
| 3 | `npm run db:backup:live` (stored files are not included; there are none yet) | A file appears in `backups/` |
| 4 | `npm run db:check:live` | 0001 to 0004 applied, 0005 to 0009 pending, no test accounts. Stop if anything else |
| 5 | `npm run db:migrate:live` | Applies 0005, 0006, 0007, 0008, 0009 |
| 6 | `npm run db:check:live` | All applied, 0 tables without row security, public sign-up disabled. In Supabase > Storage, `materials` and `documents` are private |
| 7 | Add the Production variables below | All present |
| 8 | Merge `phase-3` into `main` (needs your explicit go-ahead) | Vercel deployment is Ready |
| 9 | Resend > Webhooks > Add: `https://koya-proposal-app-murex.vercel.app/api/webhooks/resend`, events `email.sent`, `delivered`, `delivery_delayed`, `bounced`, `complained`, `failed`, `suppressed` | Signing secret shown |
| 10 | Add `RESEND_WEBHOOK_SECRET` to Production, then redeploy | Deployment is Ready |
| 11 | `node scripts/verify-live.mjs https://koya-proposal-app-murex.vercel.app` | All checks pass |

**Production variables** (all server only except the two `NEXT_PUBLIC_` ones):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Already set (production project) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Your key; `claude-sonnet-5-6` |
| `APP_URL` | `https://koya-proposal-app-murex.vercel.app` |
| `RESEND_API_KEY` | Preferably a second sending-only key for `mail.reretooki.com` |
| `EMAIL_FROM` | `Koya Proposal App <proposals@mail.reretooki.com>` |
| `EMAIL_DOMAIN_VERIFIED` | `true` |
| `EMAIL_REPLY_TO` | Your inbox, if the production accounts use `example.com` addresses |
| `CRON_SECRET` | A new random value of 32 or more characters |
| `RESEND_WEBHOOK_SECRET` | From step 9 |

To make a random `CRON_SECRET` and copy it without showing it:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Clipboard
```

**If something fails:** Vercel Instant Rollback restores the old app. The database does not roll back; the old app does not use the new tables. Fix database problems with a new migration.

## B. Acceptance on the deployed site

Production records are permanent, so name every company `Deployment check - ...`. Client email is your own inbox or a Resend test address. **Never a real client.** Needs about two Claude generations (about $0.01 each) and three or four emails.

| Test | Do this | Expect |
|---|---|---|
| T77 | Salesperson: create, add a small text file, generate, confirm terms, submit. Approver: approve. Salesperson: create the PDF and send to your inbox, double-clicking Send | One email (also repeats T56 live). This also shows file reading and PDF creation work on Vercel |
| T99 | Reload after a minute | Status goes from Accepted to Delivered, with a history entry; Resend shows the webhook succeeded |
| Client link | Open the emailed link in a private window on a phone | The approved PDF, no sign-in. Then withdraw it and reload: refused |
| T59 | Two more records, client email `delivered@resend.dev` and `bounced@resend.dev` | Delivered, and Bounced |
| T81 | Open `/api/cron/daily` in a browser; then Vercel > Settings > Cron Jobs > Run | Refused; then succeeds in the logs |
| T95 | Read the Vercel function logs | No keys, link tokens, addresses or email text |
| T115 to T120 | Repeat the earlier production checks | Pass |

A lost reply (T57) cannot be forced against the real Resend; it stays proven by simulation.

## C. Submission

| Deliverable (PRD) | Where | State |
|---|---|---|
| Application link | The address above | Waits for deployment. The app is invite-only, so decide how the assessor signs in, and share passwords privately, never in the repository |
| Proposal sample | `samples/sample-proposal.pdf` | Ready: real app, real Claude, approved, fictional client |
| Testing evidence | `TEST_EVIDENCE.md` | Ready apart from T59, T77, T99. **Copy into the official table from the project page**, which is not in this repository |
| Loom walkthrough | `DEMO_SCRIPT.md` | Script ready; record after deployment |
| Reflection sheet | `REFLECTION.md` | Draft. Check the official sheet's wording and put the answers in your own voice |
| One-page documentation | `ONE_PAGE_DOCUMENTATION.md` | Ready |
| Limitations | `KNOWN_LIMITATIONS.md` | Ready |
