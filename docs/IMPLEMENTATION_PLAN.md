# Implementation plan

**Deadline:** Friday 1 January 2027, 11:59 PM, Africa/Lagos.

## Scope rule

P0, P1 and P2 set the order of work. They do not reduce scope. Everything below is built and tested before the project is called finished.

If an outside limit prevents a live test, the limit is explained in `TEST_EVIDENCE.md` and the strongest alternative check is run and labelled as such.

## Phases

| Phase | Work | Tests |
|---|---|---|
| 1. Foundation | Setup, sign-in, roles, versions, approval rules, audit history | T40, T47, T48, T61; database part of T16, T18, T41-T46, T84 |
| 2. Intake | Form, validation, editing, dashboard, proposal page, first deployment | T10-T18, T42, T70, T71, T73, T102, T103 |
| 3. Generation | Claude, runs, expiry, commercial terms, section regeneration | T01, T02, T04, T20-T29, T72, T86 |
| 4. Approval and PDF | Checklist, review, export, client links | T43, T44, T46, T49-T54, T60, T84 |
| 5. Materials | Direct upload, extraction, sources | T03, T30-T38, T82, T83, T85 |
| 6. Delivery | Resend adapter, webhooks, delivery status, reconciliation, daily job | T05-T07, T45, T55-T59, T81, T87-T101 |
| 7. Hardening | Accessibility, outage tests, full rerun of every test | T74-T76, then all |
| 8. Submission | Live deployment, sample, video, documents | T77 |

## Progress

| Phase | State on 31 December 2026 |
|---|---|
| 1 to 3 | Complete on the test project. Phase 2 is deployed |
| 4. Approval and PDF | Built and tested on the test project. Not deployed |
| 5. Materials | Built and tested with a pretend Claude. T03, T37 and T38 not run with the real Claude. Not deployed |
| 6. Delivery | Built and tested with a pretend Resend. Live send (T06, T88, T90) waits for the owner's Resend setup; T59 and T99 wait for deployment |
| 7. Operations and security | Built and tested on the test project. Not deployed |
| 8. Acceptance testing | Regression run on the test project. Live tests above, T77, and T03, T37, T38 with real Claude remain |

Phases 6 to 8 were done together on 31 December. Live deployment, the sample, video and remaining documents were not started.

## Finished means

- [ ] All seven PRD scenarios work in the deployed application.
- [ ] Every test in `TEST_EVIDENCE.md` has an honest recorded result.
- [ ] Remaining failures have been investigated and explained.
- [ ] Email is sent for real through Resend (Free plan) from the verified subdomain, with the approved PDF attached.
- [ ] Delivery and bounce webhooks work on the deployed app.
- [ ] Client links, expiry and revocation work.
- [ ] The daily job is deployed and safe to run twice.
- [ ] PRD.md, README.md and `assets/` are unchanged.

## Submission deliverables

- [ ] Application link
- [ ] Generated proposal sample, with a fictional client
- [ ] Testing evidence (`TEST_EVIDENCE.md`)
- [ ] Loom walkthrough (`DEMO_SCRIPT.md`, Phase 7)
- [ ] Reflection sheet (`REFLECTION_NOTES.md`)
- [ ] One-page documentation (`ONE_PAGE_DOCUMENTATION.md`, Phase 7)

Also required: `ARCHITECTURE.md`, `DECISIONS.md`, `SETUP.md`, `DEPLOYMENT.md` (Phase 2), `THREAT_MODEL.md` and `KNOWN_LIMITATIONS.md` (Phase 7).
