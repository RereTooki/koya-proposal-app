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

This is the original plan. Position on 1 January 2027; the current snapshot is `PROJECT_STATUS.md`.

| Phase | State |
|---|---|
| 1 to 7 | Built, tested and deployed to production |
| 8. Acceptance testing | 125 of 125 acceptance rows recorded as Passed. The automated browser suite has no clean complete run (F54) |
| Submission | In progress: see below |

Phases 6 to 8 were done together on 31 December. Deployment and submission are tracked in `FINALISATION_PLAN.md`.

## Finished means

- [x] All seven PRD scenarios are recorded as Passed in `TEST_EVIDENCE.md`, which says where each was run: some use a simulated provider.
- [x] Every test in `TEST_EVIDENCE.md` has an honest recorded result.
- [ ] Remaining failures have been investigated and explained. F54 is only partly explained.
- [x] Email is sent for real through Resend (Free plan) from the verified subdomain, with the approved PDF attached.
- [x] Delivery and bounce webhooks work on the deployed app.
- [x] Client links and revocation work on the deployed app. Expiry was tested on the test project by moving the date.
- [ ] The daily job is deployed and safe to run twice. Done; an unattended timer run is not yet proven.
- [x] `PRD.md` and `assets/` are unchanged.

## Submission deliverables

- [x] Application link
- [ ] Generated proposal sample, with a fictional client, from production
- [ ] Testing evidence copied into the official table
- [ ] Loom walkthrough (`DEMO_SCRIPT.md`)
- [ ] Reflection sheet (`REFLECTION.md`)
- [ ] One-page documentation (`ONE_PAGE_DOCUMENTATION.md`) submitted

Also required, and written: `ARCHITECTURE.md`, `DECISIONS.md`, `SETUP.md`, `DEPLOYMENT.md`, `THREAT_MODEL.md` and `KNOWN_LIMITATIONS.md`.
