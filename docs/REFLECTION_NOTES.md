# Reflection notes

Working notes, updated as the project progresses. Only real decisions and events are recorded here.

**These are not the submission.** The finished answers are in [REFLECTION.md](REFLECTION.md). Some entries below are earlier notes, kept as written.

## 1. In a business setting, what clarifying questions would you ask when assigned this project?

- Who may approve a proposal, and can they approve their own? (Assumed: a different person must approve.)
- Can a proposal be approved without a price, or with a price range? (Assumed: a range yes, no price no.)
- Which currencies are used, and is conversion ever needed? (Assumed: NGN, USD, GBP and EUR, no conversion.)
- What happens if a proposal changes after approval? (Assumed: it needs fresh approval.)
- Does the client receive a link, an attachment or both?
- How long should client links work, and who can withdraw them?
- Which promises, such as discounts or guarantees, may a salesperson make?
- How long must client data be kept?

## 2. What was the most significant challenge you faced while building this application, and what was its root cause?

Answered in [REFLECTION.md](REFLECTION.md). An early candidate:

- **30 Dec, planning:** the first plan ran generation as background work after replying "accepted". Review showed this was not durable. It repeated the Week 2 mistake of treating an acknowledgement as an outcome. It is now one awaited request with a saved, expiring run.

## 3. If you were to start this project again with your current knowledge, what is the one thing you would do differently to make it more robust or efficient?

Answered in [REFLECTION.md](REFLECTION.md).

## 4. What edge cases did you account for, and how did you account for them?

- **Send response lost:** our database allows one active delivery per version, and a retry reuses the same Resend idempotency key.

Built so far. See `TEST_EVIDENCE.md` for which are proven.

- **Salesperson promoted to approver:** still cannot approve their own proposals.
- **Approver has an old version open:** the version and hash are rechecked, so the approval is refused.
- **Two approvals at once:** the proposal is locked, so one decision is recorded.
- **Audit logging fails:** the approval is undone rather than left unrecorded.
- **Same form submitted twice:** the first proposal is returned.
- **Proposal edited after submission:** the approver sees only the submitted version, including in the history.
- **Reply lost while saving:** the form says it could not confirm the save. Saving again finds the first proposal.
- **Session ends while typing:** the text stays, and saving works after signing in from another tab.
- **Two people or tabs edit the same version:** the second save is refused, the text is kept, and the two can be combined.
- **Lost reply looks like a conflict:** if the newer version is identical and by the same person, it is treated as saved.
- **Different account signs in during an edit:** the save is refused.
- **Refresh, closed tab or Back button:** the form warns first. Text returns after a refresh, but not after closing the tab.
- **Price changed after it was confirmed:** it must be confirmed again.
- **Restore clicked twice, or the reply is lost:** one new version, found again on retry.
- **Restore from an out-of-date page:** refused, so a newer edit is never replaced.
- **Restoring an old price:** it must be confirmed again unless the same figure is still confirmed.
- **Restoring after approval:** the new version needs its own approval.
- **SQL-like text or `%` in a search:** treated as ordinary characters.
- **A page number past the end:** the last page is shown.
- **Records with the same update time:** the ID keeps their order fixed.
- **Half-typed date:** browsers report it as blank, so the form asks the browser and refuses it.
- **Windows line breaks:** counted once, so text at the limit is not refused.
- **Call date near midnight:** judged by the date in Lagos, not the server's.

## Model selection

| | Claude Sonnet 5.6 (chosen) | Claude Opus 5.6 | Claude Haiku 5.5 |
|---|---|---|---|
| Input / output price per million tokens | $2 / $10 | $4 / $20 | $0.10 / $0.50, for prompts up to 100,000 tokens |
| Expected fit | Structured business writing from supplied facts | Harder reasoning than this task appears to need | Cheapest, but untested here |
| Measured quality, cost and latency | 31 Dec, 6 synthetic cases: whole proposal 6 to 9 seconds, $0.009 to $0.013; one section about 3 seconds, under $0.005 | Not measured | Not measured |

**Reasoning so far:** the task is medium complexity. Code controls the highest-risk values, such as price and timeline, so the model mainly needs to write well and follow instructions. The measured results and the final reasoning are in [REFLECTION.md](REFLECTION.md).

### Email provider change (30 Dec)

EmailJS was considered and dropped before any code was written, because its free plan cannot attach PDFs. Resend Free is used with a subdomain of a domain the project owner already has. Lesson: check a provider's plan limits against the requirements before planning around it.

### Access gap found by manual checking (30 Dec)

The automated tests passed, but the approver's dashboard showed statuses of later, unsubmitted drafts. The tests checked that draft content was hidden, not the summary row. Recorded as finding F6.

The root cause was one table holding both shared facts and private, changing ones. Writing the test first showed the audit history had the same fault, which the manual check had missed. Approvers now read only what was submitted.

### Text lost when a session expired (30 Dec)

The form kept its text when a session was missing, but lost it when the session was invalid. Clearing old cookies made the framework reload the page. The first fix covered one of two places that did this, and the repeated test caught the second. Lesson: test each way a failure can happen, not one example of it.

### Back button and a wrong version number (30 Dec)

The Back button skipped the "unsaved changes" question. Watching the real browser events showed the framework had already changed the page before the code could ask. Guessing would probably have led to the wrong fix.

All the tests passed on the second run, but a screenshot showed the page naming the wrong version after a conflict. The save was correct; the sentence was not. Lesson: passing tests check only what they were told to check, so look at the screens too.

### Tests that passed only once (30 Dec)

Two database tests passed on their first run and failed on the next, because records from the first run matched their search. A test that shares a database with earlier runs must search for something unique to itself, and be run twice.

### What the real Claude did (31 Dec)

Eight runs, $0.0505 in total. Claude ignored instructions hidden in the call details, left an unknown price and timeline alone, and repeated a recorded promise in its own words, which the checker noted. When rewriting Deliverables it listed more items than before, drawn from the recorded services. Nothing flagged this, so a person still has to read every section. These are few cases and do not show how it behaves in general.

The one failed live call was caused by the test's own relay, which did not pass on the header that carried the key. Lesson: a test tool between the app and a service is one more thing that can be wrong.

