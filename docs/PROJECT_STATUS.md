# Project status

**Position on 1 January 2027.** This is the current snapshot. Dated notes in other documents describe the day they were written; where they differ from this page, this page is current.

**Submission deadline:** 1 January 2027, 11:59 PM, Africa/Lagos.

**In one line:** the live application is the earlier release. The code here adds reliability and business-safety safeguards that are implemented and tested in the test environment, and **not deployed**.

## Links

| What | Where |
|---|---|
| Source code (public) | <https://github.com/RereTooki/koya-proposal-app> |
| Application (invite-only) | <https://koya-proposal-app-murex.vercel.app> |

## Deployment

| Item | State |
|---|---|
| Production | Deployed from `main`, commit `8362d0a` (Vercel deployment `dpl_J89PKtVomhCL2pqB1jN3To3WDT4q`, Ready). It changed documents only since `8d5da61` |
| Waiting to be deployed | The check on call details and the other safeguards below, together with migration `0010` |
| Database | Production: migrations 0001 to 0009 applied. `0010` is applied to the **test** project only |
| Warning | A push to `main` deploys. See [DEPLOYMENT.md](DEPLOYMENT.md), section 13, before pushing |
| `verify-live.mjs` | 10 of 10 checks passed on 1 January, on `8d5da61` |
| Production accounts | 4, of which 2 are approvers. Public sign-up disabled (owner's account check) |
| Assessor access | A separate salesperson account and approver account are provisioned. Credentials are shared privately, never in this repository |

## Four different kinds of access

| Access | How it works |
|---|---|
| Source code | Public. Anyone can clone it, with no invitation |
| Running it locally | The reviewer's own **test** Supabase project and own keys, or the local Claude stand-in. See [README](../README.md) |
| Production application | An account provisioned by the owner |
| Supabase dashboard | Not needed for a local review. No invitation to the Production project has been confirmed |

## Logging

- A local run writes `logs/app.log`, which Git ignores. [Normal](sample-logs/normal-run.log) and [failed](sample-logs/failed-run.log) sample runs are committed, made with fictional data and stand-ins for Claude and Resend.
- On Vercel there is no log file: the same lines go to Vercel's console logs. On 1 January they showed start-up, file reading, generation, confirmation, editing, submission, decision, PDF, email and webhook events. Events that did not occur that day have only been checked locally.

## Test evidence

These are separate sets. Detail is in [TEST_EVIDENCE.md](TEST_EVIDENCE.md).

| Evidence | Version on Production | Current code, not deployed |
|---|---|---|
| Acceptance tests | 125 rows, all Passed | Not rerun one by one |
| Automated unit tests | 322 of 322 passed | 451 of 451 passed |
| Database and integration tests | 180 of 180 passed | 244 of 244 passed (full run before the last edits; the affected file then 10 of 10) |
| Lint, type check, build, clean-copy install and build | Passed | Passed |
| Automated browser suite, last complete run | **Not passed:** 105 passed, 3 failed (T46, T28, T29), 2 left out | 116 passed, 0 failed; the 2 run alone passed |

The browser failures were slow responses running past time limits, and test mistakes. The limits are now 90 seconds a test and 20 seconds a check; no check was removed.

## Additional safeguards (1 January, not deployed)

Implemented and tested: input quality before any paid request, field validation, supporting-file conflict detection and resolution, timeline and commercial warnings, a final review and confirmation before submission, approval and rejection, approval withdrawal, email and client-link confirmation, saved explanations, and protection against stale or repeated actions. Detail: [README](../README.md#additional-reliability-and-business-safety-improvements) and [TEST_EVIDENCE.md](TEST_EVIDENCE.md).

## Check on call details (1 January, not deployed)

The server now refuses short, repetitive or meaningless call details before it makes a generation run, reserves a cost or calls Claude. This covers the whole proposal and single sections. Needs must have 5 words and 3 different useful terms; scope 3 words and 2. It needs no migration itself, but it now ships with the safeguards above, which do. When it was first added the totals were 372 unit and 233 database tests; the current totals are above. Detail: [TEST_EVIDENCE.md](TEST_EVIDENCE.md). Limits: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Incidents

| Finding | What happened | State |
|---|---|---|
| F51 | Client-link tokens appeared in Vercel's request logs | Fixed and deployed on 31 December. The three earlier links were withdrawn. A new link showed the approved PDF, its SHA-256 matched, it was refused after withdrawal and the logs held no real token (T95 Passed) |
| F53 | An editing mistake had replaced the recorded results of T130 to T139 | Restored from Git history. The tests were not rerun for the restoration |
| F54 | The complete browser suite had no clean run | The deployed version has none. The current code had one clean complete run on 1 January, after the limits were raised. The suite remains sensitive to slowness |

## Daily task (T81)

Vercel recorded a successful call from its scheduler's user agent on 1 January at 03:48:50 UTC (04:48:50 in Lagos). The log does not show whether the timer or a manual Run in the dashboard started it, so an unattended timer run is not proven. Manual runs on 31 December passed.

## Usage

The application recorded about $0.08 of Claude usage up to 31 December, and the three generations in the 1 January demonstrations cost about $0.07. This is not the total spend on the Anthropic account, which was not checked.

## Production demonstrations

Completed on 1 January with fictional clients. Greenfield Clinics: generated from call notes and a supporting file, approved by a separate account, exported, emailed to `delivered@resend.dev` and shown as Delivered. Harbourline Foods: rejected with a comment. The [sample PDF](samples/Greenfield_Clinics_Proposal_Sample.pdf) is saved. Detail: [TEST_EVIDENCE.md](TEST_EVIDENCE.md). Both were created with the owner's salesperson account, so the assessor sees them through the approver account.

## Still to do (owner)

What goes where on the submission page: [SUBMISSION_MAP.md](SUBMISSION_MAP.md).

| Task | State |
|---|---|
| Review the wording of [REFLECTION.md](REFLECTION.md) | Not done |
| Confirm the official reflection format and complete it | Not done |
| Copy the test evidence into the project page's table | Not done |
| Fill in the assessor credentials privately ([template](ASSESSOR_ACCESS_TEMPLATE.md)) | Not confirmed |
| Commit and push the new safeguards and these documents, without deploying by accident | Not done |
| Release the code with migration `0010`, then confirm it on Production ([DEPLOYMENT.md](DEPLOYMENT.md), section 13) | Not done |
| Record the Loom walkthrough ([script](DEMO_SCRIPT.md)) | Not done |
| Submit application link, sample, evidence, reflection, video and [one-page document](ONE_PAGE_DOCUMENTATION.md) | Partly: the application link and the Greenfield proposal are on the submission page |
