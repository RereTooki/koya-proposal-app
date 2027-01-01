# Phases 9 and 10: deployment and submission

Deadline: Friday 1 January 2027, 11:59 PM Africa/Lagos. Position on 31 December 2026.

Live application: <https://koya-proposal-app-murex.vercel.app>

## A. Deployment: done

| Step | State |
|---|---|
| Production backup, then migrations 0005 to 0009 (0001 to 0004 were already applied) | Done |
| Private storage buckets, row-level security on every table, public sign-up disabled | Done |
| Production and Preview environment variables (names in `DEPLOYMENT.md`) | Done |
| `phase-3` merged and deployed | Done |
| Resend webhook and daily task configured | Done |
| Client-link fix for T95 merged (`a1ac2de`), deployed, and old links withdrawn | Done |
| `verify-live.mjs` on the deployed site | Done: 10 of 10 |

## B. Production testing: done

| Test | Result |
|---|---|
| T77 smoke test, both roles | Passed |
| T99 real webhook | Passed |
| T59 delivered and bounced test addresses | Passed |
| T81 daily task | Passed by manual runs. The 03:00 UTC timer had not yet been seen to fire |
| T95 secrets and client details in logs | Passed, after F51 was fixed |
| T115 to T120 production checks | Passed |

All results, including failures, are in `TEST_EVIDENCE.md`.

## C. Submission

| Deliverable (PRD) | Where | State |
|---|---|---|
| Application link | The address above | Ready. Assessor accounts still to be created by the owner; passwords are shared privately, never in the repository |
| Proposal sample | `samples/sample-proposal.pdf` | A usable sample from the test project. A new fictional-client sample from production is planned |
| Testing evidence | `TEST_EVIDENCE.md` | Ready. Still to be copied into the official table from the project page, which is not in this repository |
| Loom walkthrough | `DEMO_SCRIPT.md` | Script ready. Not yet recorded |
| Reflection sheet | `REFLECTION.md` | Written. Owner to review, and to check the official sheet's wording |
| One-page documentation | `ONE_PAGE_DOCUMENTATION.md` | Ready |
| Limitations | `KNOWN_LIMITATIONS.md` | Ready |
