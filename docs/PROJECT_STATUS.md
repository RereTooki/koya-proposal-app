# Project status

This is the current snapshot. Dated notes in other documents describe the day they were written; where they differ from this page, this page is current.

**Submission deadline:** 1 January 2027, 11:59 PM, Africa/Lagos.

**In one line:** the additional reliability and business-safety safeguards (commit `bd9718b`, migration `0010`) and the later checks for gibberish, manipulation and contradictions (commit `b37f19c`, migrations `0011` and `0012`) are **live on Production**. They were tested in the test environment, then checked on Production in a limited way, described below.

## Links

| What | Where |
|---|---|
| Source code (public) | <https://github.com/RereTooki/koya-proposal-app> |
| Application (invite-only) | <https://koya-proposal-app-murex.vercel.app> |

## Deployment

| Item | State |
|---|---|
| Production | Deployed from `main`. Application code: commit `b37f19c` |
| Released on 1 January | The check on call details and the other safeguards below, with migration `0010` |
| Database | Production and test: migrations 0001 to 0012 applied |
| Warning | A push to `main` deploys |
| `verify-live.mjs` | 10 of 10 checks passed on `bd9718b`, and again on `b37f19c` |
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

| Evidence | Earlier release (used for the demonstrations) | Current release, tested in the test environment before deployment |
|---|---|---|
| Acceptance tests | 125 rows, all Passed | Not rerun one by one |
| Automated unit tests | 322 of 322 passed | 451 of 451 passed |
| Database and integration tests | 180 of 180 passed | 244 of 244 passed (full run before the last edits; the affected file then 10 of 10) |
| Lint, type check, build, clean-copy install and build | Passed | Passed |
| Automated browser suite, last complete run | **Not passed:** 105 passed, 3 failed (T46, T28, T29), 2 left out | 116 passed, 0 failed; the 2 run alone passed |

The browser failures were slow responses running past time limits, and test mistakes. The limits are now 90 seconds a test and 20 seconds a check; no check was removed. These are test-environment results. The suites were not run against Production.

## Production verification after the release

On 1 January, without creating business records unless stated:

- Migration `0010` applied after a record backup. The Production schema then matched the test schema, row-level security was on for every table, and record counts were unchanged.
- `verify-live.mjs` passed 10 of 10. The four accounts were present and none blocked.
- Signed in as the salesperson: the dashboard, Greenfield Clinics (approved, Delivered), Harbourline Foods (rejected, with its comment), version history and the new-proposal form loaded. A client-link confirmation appeared and was cancelled.
- The Greenfield PDF downloaded with the same SHA-256 as the sample, and the five stored PDFs matched their recorded fingerprints. The logs read showed no errors.
- One real generation for a fictional proposal, **Verification Record Bakery Ltd (fictional)**: `claude-sonnet-5-6`, succeeded on the first attempt in 5.6 seconds, 1,205 input and 799 output tokens, $0.0104. Saved as version 2, not submitted, status **Needs clarification**. Submission was correctly blocked because price and timeline are unconfirmed.

**Not verified on Production:** refusal of poor input, file comparison, approval withdrawal, the approval and rejection dialogs, email, and the approver's screens. A person found two unrequested wording additions in the generated text (phone and WhatsApp order entry, and a later formal agreement) that the automatic checks did not flag. One generation does not establish that all replies will be accurate.

## Additional safeguards (1 January, deployed)

Implemented and tested: input quality before any paid request, field validation, supporting-file conflict detection and resolution, timeline and commercial warnings, a final review and confirmation before submission, approval and rejection, approval withdrawal, email and client-link confirmation, saved explanations, and protection against stale or repeated actions. Detail: [README](../README.md#additional-reliability-and-business-safety-improvements) and [TEST_EVIDENCE.md](TEST_EVIDENCE.md).

## Check on call details (1 January, deployed)

The server now refuses short, repetitive or meaningless call details before it makes a generation run, reserves a cost or calls Claude. This covers the whole proposal and single sections. Needs must have 5 words and 3 different useful terms; scope 3 words and 2. It needs no migration itself, and was released with the safeguards above, which do. When it was first added the totals were 372 unit and 233 database tests; the current totals are above. Detail: [TEST_EVIDENCE.md](TEST_EVIDENCE.md). Limits: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Check of meaning (deployed)

Built and tested with a pretend Claude: a cheap second check of whether call details mean something, wider comparison with files, and a warning when the time does not fit the scope. On Production it refused a gibberish draft and wrote nothing. It uses migration `0011`; see `DEPLOYMENT.md`, section 14. The real model gave an expected answer for 60 of 62 unseen texts; it accepted one requirement with an instruction to the checker attached. Detail: [TEST_EVIDENCE.md](TEST_EVIDENCE.md) and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Manipulation and contradiction checks (deployed)

Two more decisions, apart from the check of meaning. Words aimed at the checker stop generation until they are removed, and the requirement beside them is kept. Two fields that contradict each other are both shown, and generation waits until one is corrected or a person explains why both are right. Needs migrations `0011` and `0012`. In one real-model test on unseen examples, the app as a whole missed 0 of 40 and wrongly flagged 4 of 40. Released with the check of meaning, but not tried separately on Production; see `DEPLOYMENT.md`, section 14. Detail: [TEST_EVIDENCE.md](TEST_EVIDENCE.md).

## Incidents

| Finding | What happened | State |
|---|---|---|
| F51 | Client-link tokens appeared in Vercel's request logs | Fixed and deployed on 31 December. The three earlier links were withdrawn. A new link showed the approved PDF, its SHA-256 matched, it was refused after withdrawal and the logs held no real token (T95 Passed) |
| F53 | An editing mistake had replaced the recorded results of T130 to T139 | Restored from Git history. The tests were not rerun for the restoration |
| F54 | The complete browser suite had no clean run | The earlier release has none. The current code had one clean complete run on 1 January, after the limits were raised. The suite remains sensitive to slowness |

## Daily task (T81)

Vercel recorded a successful call from its scheduler's user agent on 1 January at 03:48:50 UTC (04:48:50 in Lagos). The log does not show whether the timer or a manual Run in the dashboard started it, so an unattended timer run is not proven. Manual runs on 31 December passed.

## Usage

The application recorded about $0.08 of Claude usage up to 31 December, and the three generations in the 1 January demonstrations cost about $0.07. The one generation after the release cost $0.0104. This is not the total spend on the Anthropic account, which was not checked.

## Production demonstrations

Completed on 1 January with fictional clients. Greenfield Clinics: generated from call notes and a supporting file, approved by a separate account, exported, emailed to `delivered@resend.dev` and shown as Delivered. Harbourline Foods: rejected with a comment. The [sample PDF](samples/Greenfield_Clinics_Proposal_Sample.pdf) is saved. Detail: [TEST_EVIDENCE.md](TEST_EVIDENCE.md). Both were made on the earlier release, before the additional safeguards, and their records and PDFs are intact. Both were created with the owner's salesperson account, so the assessor sees them through the approver account.

## Still to do (owner)

What goes where on the submission page: [SUBMISSION_MAP.md](SUBMISSION_MAP.md).

| Task | State |
|---|---|
| Review the wording of [REFLECTION.md](REFLECTION.md) | Not done |
| Confirm the official reflection format and complete it | Not done |
| Copy the test evidence into the project page's table | Not done |
| Fill in the assessor credentials privately ([template](ASSESSOR_ACCESS_TEMPLATE.md)) | Not confirmed |
| Commit and push the new safeguards | Done (`bd9718b`) |
| Release the code with migration `0010`, then check it on Production | Done; limits above |
| Commit and push this documentation update (a push deploys, with no code change) | Not done |
| Record the Loom walkthrough ([script](DEMO_SCRIPT.md)) | Not done |
| Submit application link, sample, evidence, reflection, video and [one-page document](ONE_PAGE_DOCUMENTATION.md) | Partly: the application link and the Greenfield proposal are on the submission page |
