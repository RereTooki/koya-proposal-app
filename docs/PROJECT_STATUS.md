# Project status

**Position on 1 January 2027.** This is the current snapshot. Dated notes in other documents describe the day they were written; where they differ from this page, this page is current.

**Submission deadline:** 1 January 2027, 11:59 PM, Africa/Lagos.

## Links

| What | Where |
|---|---|
| Source code (public) | <https://github.com/RereTooki/koya-proposal-app> |
| Application (invite-only) | <https://koya-proposal-app-murex.vercel.app> |

## Deployment

| Item | State |
|---|---|
| Production | Deployed from `main`, commit `8362d0a` (Vercel deployment `dpl_J89PKtVomhCL2pqB1jN3To3WDT4q`, Ready). It changed documents only since `8d5da61` |
| Database | Migrations 0001 to 0009 applied |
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

| Evidence | Result |
|---|---|
| Acceptance tests | 125 rows, all Passed |
| Automated unit tests, including the logger | 322 of 322 passed |
| Automated database and storage tests | 180 of 180 passed |
| Lint, type check, build, clean-copy install and build | Passed |
| Automated browser suite, last complete run | **Not passed:** 105 passed, 3 failed (T46, T28, T29), 2 left out |

The three browser failures were traced to slow responses on the test computer running past the tests' time limits. Failed tests have passed on some isolated reruns, but there has been no clean complete run, and T46 has also failed alone.

## Incidents

| Finding | What happened | State |
|---|---|---|
| F51 | Client-link tokens appeared in Vercel's request logs | Fixed and deployed on 31 December. The three earlier links were withdrawn. A new link showed the approved PDF, its SHA-256 matched, it was refused after withdrawal and the logs held no real token (T95 Passed) |
| F53 | An editing mistake had replaced the recorded results of T130 to T139 | Restored from Git history. The tests were not rerun for the restoration |
| F54 | The complete browser suite has no clean run | Open. No test or time limit was changed |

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
| Commit and push the sample PDF and updated documents | Not done |
| Record the Loom walkthrough ([script](DEMO_SCRIPT.md)) | Not done |
| Submit application link, sample, evidence, reflection, video and [one-page document](ONE_PAGE_DOCUMENTATION.md) | Partly: the application link and the Greenfield proposal are on the submission page |
