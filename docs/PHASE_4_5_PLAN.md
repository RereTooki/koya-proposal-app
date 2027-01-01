# Phases 4 and 5: supporting files, approval and documents

> Historical plan, kept as written. The work is deployed, and the checks listed at the end were completed later. Current position: [PROJECT_STATUS.md](PROJECT_STATUS.md).

Built as one batch on 31 December 2026, on branch `phase-3`, against the test Supabase project only. No email, no live Claude calls, no deployment.

## Scope

| Part | Included |
|---|---|
| Supporting files | Direct upload to private storage, PDF, Word, text and Markdown, content checks, reading, statuses, use in generation and section regeneration, checked quotations |
| Approval | Submission checklist, approver review and decision on screen, rejection and correction. The database rules already existed from Phase 1 |
| Documents | Watermarked draft preview, one final PDF per approved version, verified download, client links that expire and can be withdrawn |
| Not included | Email delivery, webhooks, the daily job (Phase 6) |

Client links were not named in the batch instructions. They are included because the implementation plan puts them in Phase 4 (T54, T60).

## Limits

Five files per proposal, 4 MB each, 60,000 characters of extracted text in total. These match the project's first design; a later internal note said 10 MB and was not approved.

## Still to check outside this batch

- T03, T37 and T38 with the real Claude. The request with files (its extra output fields) has never been sent to the real service.
- Upload, reading and PDF on the deployed application (T77).
- The parts of T05, T06, T45 and T53 that concern sending (Phase 6).
