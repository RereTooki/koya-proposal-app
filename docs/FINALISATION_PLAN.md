# Phases 9 and 10: deployment and submission

Deadline: Friday 1 January 2027, 11:59 PM Africa/Lagos. Position on 1 January 2027; the full snapshot is in `PROJECT_STATUS.md`.

Live application: <https://koya-proposal-app-murex.vercel.app> · Source: <https://github.com/RereTooki/koya-proposal-app>

## A. Deployment: done

| Step | State |
|---|---|
| Production backup, then migrations 0005 to 0009 (0001 to 0004 were already applied) | Done |
| Private storage buckets, row-level security on every table, public sign-up disabled | Done |
| Production and Preview environment variables (names in `DEPLOYMENT.md`) | Done |
| `phase-3` merged and deployed | Done |
| Resend webhook and daily task configured | Done |
| Safeguards and migration 0010 released (`bd9718b`); see `DEPLOYMENT.md`, section 13 | Done, 1 January |
| Client-link fix for T95 merged (`a1ac2de`), deployed, and old links withdrawn | Done, 31 December |
| Diagnostic log and reviewer documentation released (`8d5da61`) | Done, 1 January |
| Repository made public | Done, 1 January |
| Assessor salesperson and approver accounts provisioned | Done, 1 January |
| `verify-live.mjs` on the deployed site | Done: 10 of 10 on 1 January |

## B. Production testing

| Test | Result |
|---|---|
| T77 smoke test, both roles | Passed |
| T99 real webhook | Passed |
| T59 delivered and bounced test addresses | Passed |
| T81 daily task | Passed by manual runs. A call was also recorded on 1 January at 03:48:50 UTC; whether the timer started it is not established |
| T95 secrets and client details in logs | Passed, after F51 was fixed |
| T115 to T120 production checks | Passed |

All results, including failures, are in `TEST_EVIDENCE.md`. The automated browser suite has no clean complete run (F54).

## C. Submission

| Deliverable (PRD) | Where | State |
|---|---|---|
| Application link | The address above | Added to the submission page. Assessor credentials are shared privately |
| Proposal sample | `samples/Greenfield_Clinics_Proposal_Sample.pdf` | Made on production on 1 January; added to the submission page |
| Testing evidence | `TEST_EVIDENCE.md` | To do: copy into the official table on the project page |
| Loom walkthrough | `DEMO_SCRIPT.md` | To do: record. The script is ready |
| Reflection sheet | `REFLECTION.md` | To do: owner review, and completion in the official format |
| One-page documentation | `ONE_PAGE_DOCUMENTATION.md` | Written; to be submitted |
| Limitations | `KNOWN_LIMITATIONS.md` | Written |
