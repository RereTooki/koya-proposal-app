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
| Production | Deployed from `main`, commit `8d5da61` (Vercel deployment `dpl_7GEh41bF9VCpKLzkiTtp9BpFJCer`, Ready). A later commit of documents only will change this number |
| Database | Migrations 0001 to 0009 applied |
| `verify-live.mjs` | 10 of 10 checks passed on 1 January |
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
- On Vercel there is no log file: the same lines go to Vercel's console logs. Start-up lines were seen there on 1 January. Other events have not been checked one by one in Production.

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

The application recorded about $0.08 of Claude usage up to 31 December. This is not the total spend on the Anthropic account, which was not checked.

## Still to do (owner)

| Task | State |
|---|---|
| Review the wording of [REFLECTION.md](REFLECTION.md) | Not done |
| Confirm the official reflection format and complete it | Not done |
| Copy the test evidence into the project page's table | Not done |
| Generate a polished sample for a new fictional client on Production, and save the PDF | Not done. [The current sample](samples/sample-proposal.pdf) is from the test project |
| Record the Loom walkthrough ([script](DEMO_SCRIPT.md)) | Not done |
| Submit application link, sample, evidence, reflection, video and [one-page document](ONE_PAGE_DOCUMENTATION.md) | Not done |
