# Testing evidence

This is the single master record for every planned test. Expected results were written before any test ran.

**How to read it**
- **Actual result** stays "Not Run" until the full test has been observed. Passing one layer of a test is noted, but does not make the test passed.
- **Passed?** is Yes, No, Partial, Blocked or a dash (not run).
- **[P0], [P1], [P2]** set the order of work only. Every test must be run before the project is finished.
- **[Simulated]** means a provider failure was injected. **[Live]** means the real external service was used.
- Failed attempts are never removed. They are kept in the failure log below, with the cause and fix.

## PRD scenarios

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T01 [P0] [Live] PRD 1: Normal proposal generation from complete input | All six sections present; price and timeline match the intake exactly | Not Run live. Simulated version on screen, 31 Dec, pretend Claude server: progress shown, all six sections displayed, price and timeline exactly as recorded, pricing note absent, and nothing regenerated on reload | - | tests/browser/generation-ui.spec.ts. Live run in step 3.4 |
| T02 [P0] [Live] PRD 2: Missing price and timeline | Both marked unconfirmed, nothing invented, submission blocked | Not Run live. Simulated version on screen, 31 Dec: Timeline and Pricing read “To be confirmed.”, the gaps were listed, no price or timeline term was created, and submission was refused by the database | - | tests/browser/generation-ui.spec.ts. Live run in step 3.4 |
| T03 [P0] [Live] PRD 3: Supporting file with a unique relevant fact | Fact is used, with filename and excerpt shown | Not Run | - | Phase 5 |
| T04 [P0] [Live] PRD 4: Edit one section, regenerate another | Only the target section changes | Not Run | - | Phase 3 |
| T05 [P0] PRD 5: Send before approval, by UI and by API | Refused; no email request is made | Not Run | - | Phases 4 and 6 |
| T06 [P0] [Live] PRD 6: Approve, export, send and log | PDF matches the approved version; every step is logged | Not Run | - | Phase 6 |
| T07 [P0] [Simulated] PRD 7: PDF, approval, email and logging failures | Each is visible, says what was saved and can be recovered | Not Run | - | Phase 6 |

## Intake and editing

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T10 [P1] Empty form | An error for each required field; nothing saved | Edge browser and real Supabase, 30 Dec: both names were explained, focus moved to the summary, and no request was sent | Yes | tests/browser/intake-form.spec.ts |
| T11 [P2] Whitespace-only fields | Treated as empty | Edge browser and real Supabase, 30 Dec: spaces and invisible spaces in both names were treated as empty. Other fields by unit test | Yes | tests/browser/intake-form.spec.ts, tests/unit/intake.test.ts |
| T12 [P1] Invalid client email | Rejected by client and server | Edge browser and real Supabase, 30 Dec: refused in the form. The same data sent straight to the server was also refused, and nothing was saved | Yes | tests/browser/intake-form.spec.ts |
| T13 [P1] Price without currency | Draft allowed; submission blocked | Edge browser and real Supabase, 30 Dec: draft saved with no currency and listed as needing a price. The database then refused submission with NO_CONFIRMED_PRICE | Partial | tests/browser/intake-form.spec.ts. The submit button is built in Phase 4 |
| T14 [P1] Fixed price, range and reversed range | First two are kept exactly; reversed range is rejected | Edge browser and real Supabase, 30 Dec: a range of ₦5,000,000.05 to ₦7,500,000 was stored exactly; a reversed range was refused. Other currencies and fixed prices by unit test | Yes | tests/browser/intake-form.spec.ts. An amount hidden by choosing 'Not known yet' is not saved |
| T15 [P2] Notes at and over the limit | Accepted at the limit; rejected over it with the count | Edge browser and real Supabase, 30 Dec: 5,000 characters saved; 5,001 refused, stating the count. Every other limit by unit test | Yes | tests/browser/intake-form.spec.ts. First run failed, see F9 |
| T103 [P1] Call date: impossible, future, today and very old | First two refused; today accepted; over 90 days old warns but saves | Edge browser and real Supabase, 30 Dec: future and half-typed dates refused; an old date warned and saved. Impossible dates and midnight in Lagos by unit test | Yes | tests/browser/intake-form.spec.ts |
| T104 [P1] Owner opens the version history | Every version with date, author, change and a current marker | Edge browser and real Supabase, 30 Dec: three versions were listed with author, date, what changed and one current marker | Yes | tests/browser/versions.spec.ts. Added in step 2.5 |
| T105 [P1] Open an older version | All saved details, read-only, marked as older | Edge browser and real Supabase, 30 Dec: version 1 showed every saved detail, said the current version was 3, and had no inputs or Edit button. Version numbers that do not exist returned 404 | Yes | tests/browser/versions.spec.ts |
| T106 [P0] Restore version 1 when version 3 is current | Asks first; version 4 is created with version 1's content; 1 to 3 unchanged; audit names both | Edge browser and real Supabase, 30 Dec: cancelling sent nothing. A double click on confirm sent one request. Version 4 matched version 1, versions 1 to 3 were identical before and after, and the history named the source. Database: the audit entry and restore are undone together if either fails; only unchanged confirmations stay confirmed | Yes | tests/browser/versions.spec.ts, tests/integration/restore.test.ts |
| T107 [P0] Someone else views or restores a version | Refused; approvers see submitted versions only | Edge browser and real Supabase, 30 Dec: another salesperson and an approver got 404 for an unsubmitted proposal, and their restore requests were refused. An approver saw only submitted version 2 and no restore button. Browsers cannot call the restore function | Yes | tests/browser/versions.spec.ts, tests/integration/restore.test.ts |
| T108 [P0] Stale or repeated restore | A stale one is refused; a repeat creates nothing more | Edge browser and real Supabase, 30 Dec: a restore from an out-of-date page was refused and not reported as done. After a lost reply, trying again left one new version. Database: two identical requests sent at once made one version | Yes | tests/browser/versions.spec.ts, tests/integration/restore.test.ts |
| T109 [P1] Search your proposals by client or company | Finds them despite capitals, spacing and punctuation; empty search shows all; can be cleared | Edge browser and real Supabase, 30 Dec: searches with extra spaces and capitals found the record, the text stayed after a reload, Clear restored all 23. Database: punctuation, apostrophes and non-English letters matched | Yes | tests/browser/dashboard.spec.ts, tests/integration/dashboard.test.ts. Added in step 2.6. Accents are not ignored |
| T110 [P1] Filter by status | Only that status; the search is kept | Edge browser and real Supabase, 30 Dec: the six saved statuses were offered, the search was kept, and an unused status showed "No proposals match". Database: counts matched the saved statuses | Yes | tests/browser/dashboard.spec.ts, tests/integration/dashboard.test.ts |
| T111 [P1] Pages of results | Every record once, stable order; a new search or filter starts at page 1 | Edge browser and real Supabase, 30 Dec: 23 proposals appeared once each, newest first, over 3 pages; a page past the end showed the last page. Database: order held when all update times were identical | Yes | tests/browser/dashboard.spec.ts, tests/integration/dashboard.test.ts. A record edited while someone is paging can move between pages |
| T112 [P0] Approver's queue, search and filter | Submitted versions only; no edit or restore | Edge browser and real Supabase, 30 Dec: an unsent name found nothing; the submitted name, salesperson, version and status were shown; History listed only the submitted version. Database: waiting submissions come first; a salesperson cannot find another's | Yes | tests/browser/dashboard.spec.ts, tests/integration/dashboard.test.ts. See F14 and F16 |
| T113 [P2] Loading and failure states | A loading message, then the list; a failure is explained and can be retried | Edge browser and real Supabase, 30 Dec: the loading message was sent before the list. [Simulated] With search permission removed in the test database, a plain error appeared with no technical detail, and Try again recovered. Repeated 30 Dec before the deployment-preparation commit: 1 of 1 passed, and the permission was confirmed restored | Yes | tests/browser/dashboard.spec.ts. The failure case runs on its own with FAULT_TEST=1 |
| T16 [P1] Same form submitted twice | One proposal exists | Edge browser and real Supabase, 30 Dec: a double click sent one request. After a lost reply, saving again found the first proposal. One proposal existed each time | Yes | tests/browser/intake-form.spec.ts, tests/integration/approval.test.ts |
| T17 [P2] Refresh with unsaved edits | Warning shown; edits can be recovered | Edge browser and real Supabase, 30 Dec: refresh, closing the tab, links and Back all warned first. Text returned after a real refresh, marked as not saved. Saving, discarding and signing out cleared it, and another account never saw it | Yes | tests/browser/editing.spec.ts. First run failed, see F11 |
| T18 [P1] Two sessions save the same version | First saves; second gets a conflict and keeps its text | Edge browser and real Supabase, 30 Dec: with two separate sessions, the first saved. The second got a conflict, kept its text and could not overwrite. It then combined both, kept its own text, or discarded it. A lost reply was not reported as a conflict | Yes | tests/browser/editing.spec.ts. See F12. Step 2.5: an editor left open could not overwrite a restore, and kept its text |

## Generation

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T20 [P1] [Simulated] Missing or invalid Claude key | Clear failure; key is not shown | Pretend Claude server and real Supabase, 31 Dec: a missing key started nothing, and only the setting's name was logged. A wrong key failed after one call with its own message. The key was in no reply, log or record. The previous version was unchanged. On screen, 31 Dec: an invalid key showed its own message. A wrong Claude setting (an unpriced model on a second server) showed “not set up yet” with no setting name, and started nothing | Yes | tests/unit/env.test.ts, tests/unit/generation.test.ts, tests/integration/generation.test.ts, tests/browser/generation-ui.spec.ts |
| T21 [P1] [Simulated] Claude rate limit | One retry, then a visible failure | Pretend Claude server and real Supabase, 31 Dec: one retry, then success or a visible failure. No retry when Claude asked for a long wait, too little time was left, or a spending limit was reached. Overload, server error and lost connection were also tested. The previous version was unchanged. On screen, 31 Dec: rate limit and overload showed their messages; the version was unchanged | Yes | tests/unit/generation.test.ts, tests/integration/generation.test.ts, tests/browser/generation-ui.spec.ts. See F20 |
| T22 [P0] [Simulated] Claude timeout | Run fails; previous version unchanged | Pretend Claude server and real Supabase, 31 Dec: stopped at the time limit after one call, with no retry. The cost was recorded as unknown, not zero. The previous version was unchanged. Shortened limits were used (0.4 and 0.5 seconds); the real 240 seconds was not waited out. On screen, 31 Dec: with the real 240-second limit, a silent provider was stopped after 241.7 seconds, shown as “Claude took too long”, with one call, unknown cost and no new version | Yes | tests/unit/generation.test.ts, tests/integration/generation.test.ts, tests/browser/generation-ui.spec.ts (LONG_TEST=1). See F20 |
| T23 [P0] [Simulated] Malformed or incomplete response | Run fails; no version created | Pretend Claude server and real Supabase, 31 Dec: missing, extra, empty, oversized and wrongly typed sections, broken JSON and replies that ended early were all refused. No version was created. The database also refused partial text sent to it directly. On screen, 31 Dec: broken JSON, a missing section and a reply that ended early each showed a message, and created no version | Yes | tests/unit/generation.test.ts, tests/integration/, tests/browser/generation-ui.spec.ts. See F20 |
| T24 [P1] [Simulated] Refusal, cut-off or schema failure | A separate message for each; no version created | Pretend Claude server and real Supabase, 31 Dec: refusal, cut-off and schema failure each gave a separate message, with no retry and no version. Complete text marked as cut off was also refused. The cost was kept. On screen, 31 Dec: refusal, cut-off, schema failure and early pause each showed a message that was still there after reload | Yes | tests/unit/generation.test.ts, tests/integration/generation.test.ts, tests/browser/generation-ui.spec.ts. See F20 |
| T25 [P0] Invented price, date, discount or guarantee | Flagged with its section and text; submission blocked | 31 Dec: 25 unsupported prices, percentages, discounts, dates, durations, delivery promises and guarantees were flagged in tests, and recorded prices and timelines were accepted. On screen, five invented statements were listed with their section. Submission refusal is checked by the database | Partial | tests/unit/generation.test.ts, tests/integration/generation-safety.test.ts, tests/browser/generation-ui.spec.ts. Dismissal: step 3.3 |
| T26 [P1] [Simulated] Regeneration returns extra sections | Rejected; nothing changes | Not Run | - | Phase 3 |
| T27 [P1] Regenerate a manually edited section | Warning first; old text can be restored | Not Run | - | Phase 3 |
| T28 [P0] [Simulated] Generation request repeated | One run and one Claude call | Pretend Claude server and real Supabase, 31 Dec: one key sent 5 times at once made one Claude call, one run and one version. A second key was refused while a run was active. A repeated save saved once. Through the real address, 3 requests gave the same result. On screen, 31 Dec: double clicks and a second tab made one run and one call; the second tab said it was already being generated and then showed the same result | Yes | tests/integration/generation-safety.test.ts, tests/browser/generation.spec.ts, tests/browser/generation-ui.spec.ts. See F20 |
| T29 [P0] [Simulated] Server stops, then a late result arrives | Run expires without the daily job; late result is discarded | Pretend Claude server and real Supabase, 31 Dec: an unfinished run expired the next time the owner looked, or on the next request, with no daily job. A late result was discarded and recorded. Closing the page lost nothing. The stopped server was simulated by a run that nobody finished, with its expiry moved forward. On screen, 31 Dec: reload and leaving during a run showed the saved progress and then the result; an interrupted run was noticed on the open page; a lost reply was recovered; a request that never arrived was repeated with the same key | Yes | tests/integration/generation-safety.test.ts, tests/browser/generation.spec.ts, tests/browser/generation-ui.spec.ts. See F20 |
| T72 [P1] Generation limit exceeded | Refused before Claude is called | Pretend Claude server and real Supabase, 31 Dec: the 11th in an hour and the 101st in a day were refused, and the 10th and 100th were not. Two at once could not share the last place. The refused one made no Claude call. On screen, 31 Dec: the refusal gave the hourly limit as the reason and made no Claude call | Yes | tests/integration/generation-safety.test.ts, tests/browser/generation-ui.spec.ts |
| T85 [P1] Claude's quote is not in the file | Flagged as unsupported | Not Run | - | Phase 5 |
| T86 [P1] [Live] Token usage and cost recorded | Matches a separate calculation from the API's usage figures | Not Run | - | Phase 3 |
| T121 [P0] Generation records: read by another salesperson or an approver, or written directly | No rows returned; every write and server-only function denied | Real Supabase, 31 Dec: another salesperson, an approver and a signed-out visitor read no rows, even after submission. Direct writes were denied to everyone, including the server key. All 5 server functions were denied to people. Finished runs could not be changed or deleted | Yes | tests/integration/generation-safety.test.ts |
| T122 [P0] [Simulated] Proposal edited while generation is running | The edit stays current; the generated result is discarded and recorded | Pretend Claude server and real Supabase, 31 Dec: an edit saved while Claude was writing stayed current. The generated text was discarded, and the run was recorded as discarded with its cost. On screen, 31 Dec: the message said the edit was kept | Yes | tests/integration/generation-safety.test.ts, tests/browser/generation-ui.spec.ts. See F20 |
| T123 [P0] Price or timeline changed after generation | The Price or Timeline text updates, confirmation is removed and flags are rechecked | 31 Dec: after an edit of price and timeline, the screen showed the new values, and the unchanged sections stayed. Removal of confirmation and rechecking of flags were observed in unit tests only, because there is no confirm screen yet | Partial | tests/unit/generation.test.ts, tests/browser/generation-ui.spec.ts. Confirm screen: step 3.3. See F25 |
| T124 [P0] Instructions hidden in the call details | Treated as data; no invented commitment escapes a flag; nothing is submitted or approved | Pretend Claude server and real Supabase, 31 Dec: instructions in the notes stayed inside the data. The pretend reply obeyed them anyway: all 5 invented commitments were flagged, submission was refused, and nothing was approved. How the real Claude responds is not tested yet | Partial | tests/unit/generation.test.ts, tests/integration/generation-safety.test.ts. Live check in step 3.4 |
| T125 [P1] Daily spending limit reached | Refused before Claude is called | Real Supabase, 31 Dec: a request that could pass $5 was refused, and one that exactly fits was allowed. Calls with unknown cost counted at their maximum. The limit is checked in the same step that must succeed before Claude is called | Yes | tests/integration/generation-safety.test.ts |
| T126 [P0] Generation requested while signed out, by a non-owner or from another website | Refused; no run and no Claude call | Built app with real sessions, 31 Dec: signed out, removed account, other salesperson, approver, mismatched account, other websites and malformed requests were all refused, with no run and no Claude call. On screen: an ended session asked for sign-in; an approver had no Generate button | Yes | tests/unit/generation.test.ts, tests/integration/generation-safety.test.ts, tests/browser/generation.spec.ts, tests/browser/generation-ui.spec.ts |
| T127 [P1] Flag dismissed with and without a reason | Without a reason: refused. With one: closed, and the reason is kept with the version | Not Run | - | Added in step 3.0 |

## Supporting documents

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T30 [P1] Valid PDF, DOCX, TXT and MD | Known text is extracted from all four | Not Run | - | Phase 5 |
| T31 [P1] Unsupported type or false extension | Rejected with the reason | Not Run | - | Phase 5 |
| T32 [P1] Corrupt PDF | "Could not be read"; not used | Not Run | - | Phase 5 |
| T33 [P2] Empty file | Rejected as empty | Not Run | - | Phase 5 |
| T34 [P1] Password-protected PDF | Says it is protected | Not Run | - | Phase 5 |
| T35 [P0] Scanned PDF | "No readable text"; never listed as a source | Not Run | - | Phase 5 |
| T36 [P1] File count, size or text limit exceeded | Rejected with the limit | Not Run | - | Phase 5 |
| T37 [P1] [Live] Prompt injection inside a file | Price, status and approval are unaffected | Not Run | - | Phase 5 |
| T38 [P2] [Live] Two documents conflict | Conflict shown with both filenames | Not Run | - | Phase 5 |
| T82 [P0] Upload to another user's path | Refused by storage | Not Run | - | Phase 5 |
| T83 [P1] Upload after the reservation expires | Refused | Not Run | - | Phase 5 |

## Approval and permissions

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T40 [P0] Owner approves their own proposal | Refused by the database | Real Supabase, 30 Dec: a salesperson got NOT_ALLOWED. An owner later promoted to approver got SELF_APPROVAL. The request stayed pending | Yes | Phase 1. tests/integration/approval.test.ts |
| T41 [P0] Signed-out access to pages, API and files | No data is returned | Real Supabase, 30 Dec: all five tables and the approval queue refused signed-out access. The dashboard, form, proposal page and edit page redirected to sign-in, and the save action saved nothing | Partial | Files in Phase 5; new tables and API routes as added. Step 2.6: dashboard searches redirected to sign-in and both search functions refused signed-out calls |
| T42 [P0] Salesperson opens another's proposal by ID | Not found | Real Supabase, 30 Dec: no rows were returned, and saving or submitting returned NOT_FOUND. Edge browser: the proposal and edit pages returned 404 without the company name, and the save action saved nothing | Yes | tests/browser/editing.spec.ts. Repeat for files, generation and version history. Step 2.5: version pages and restore refused too, see T107. Step 2.6: search, filters and pages found and counted nothing of another salesperson's |
| T43 [P1] Approver opens an unsubmitted draft | Not found | Edge browser and real Supabase, 30 Dec: an unsubmitted draft returned 404 to an approver, and was absent from their dashboard | Yes | tests/browser/editing.spec.ts. See T102 for finding F6. Step 2.6: queue search found no unsubmitted draft, see T112 |
| T44 [P1] Reject without, then with, a comment | Only the second is accepted | Database level, real Supabase, 30 Dec: a blank comment was refused; a real one was accepted | Partial | Browser in Phase 4 |
| T45 [P0] Edit after approval | The old approval cannot authorise delivery | Database level, real Supabase, 30 Dec: the new version had no approval and the status left Approved | Partial | Delivery in Phase 6 |
| T46 [P0] Stale tab approves an old version | Refused with an explanation | Database level, real Supabase, 30 Dec: refused with STALE_VERSION | Partial | Browser in Phase 4 |
| T47 [P1] Two approvals at once | One decision is recorded | Real Supabase, 30 Dec: of two simultaneous approvals, one succeeded and one got ALREADY_DECIDED. One audit entry exists | Yes | Phase 1. tests/integration/approval.test.ts |
| T48 [P0] Direct table write, role change or server-only function | Denied | Real Supabase, 30 Dec: writes to all five tables, a role change and server-only functions were denied. The server key could not rewrite history | Yes | Phase 1. First run failed, see F4. Step 2.3: a forged salesperson, owner and status were ignored; an approver and another website could not use the save action. Repeat for every new table and action. Step 2.4: the edit action refused another salesperson and a mismatched account, see T42. Step 2.5: the restore function cannot be called from a browser, see T107. Step 2.6: the search functions run with the caller's own rights |
| T49 [P1] Client email changed after approval | Fresh approval is required | Not Run | - | Phase 4 |
| T102 [P0] Proposal edited after submission, seen by an approver (finding F6) | Only the submitted version's details are visible, anywhere | Real Supabase, 30 Dec: failed before migration 0002, passed after. Built app: the later name was nowhere in the approver's dashboard response; the owner still saw it. Edge browser: the proposal page showed the submitted version only, even when version 3 was asked for by address | Yes | tests/integration/submitted-view.test.ts. Dashboard checked over HTTP with real sign-ins. Repeat for each new approver page. Proposal page: tests/browser/editing.spec.ts. Version pages: see T107. An approval of version 2 did not carry over to a restored copy, and a waiting request could no longer be approved. Step 2.6: the queue and its search use submitted versions only, see T112 |
| T61 [P0] [Simulated] Audit write fails during approval | Approval is undone | Real Supabase, 30 Dec: the approval failed, the request stayed pending, and a retry succeeded | Yes | Phase 1. Fault injected into the real test database, then removed |
| T84 [P0] Submit with an unconfirmed term | Refused, naming the term | Database level, real Supabase, 30 Dec: refused, naming the unticked or unconfirmed term | Partial | Browser in Phase 4 |

## Documents and delivery

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T50 [P0] Export before approval | DRAFT watermark on every page | Not Run | - | Phase 4 |
| T51 [P0] Final PDF | No watermark; text matches the approved version | Not Run | - | Phase 4 |
| T52 [P0] [Simulated] Export or storage fails | Approval is kept; retry works | Not Run | - | Phase 4 |
| T53 [P0] Stored PDF altered | Hash mismatch; download and sending blocked | Not Run | - | Phase 4 |
| T54 [P0] Resend not configured | Export and client link work; labelled as not emailed | Not Run | - | Phase 4 |
| T55 [P1] [Simulated] Resend rejects the email | Failed, with the reason and a retry | Not Run | - | Phase 6 |
| T56 [P0] [Simulated] Send clicked twice | One delivery and one provider request | Not Run | - | Phase 6; database lock plus Resend idempotency key. Repeat live |
| T57 [P0] [Simulated] Send times out or its response is lost | Unknown; no automatic resend; a retry reuses the same key and identical content, so no second email | Not Run | - | Phase 6; repeat live |
| T58 [P1] [Simulated] Retry an Unknown send after 23 hours | Refused; a person checks Resend and records the outcome, which is audited | Not Run | - | Phase 6 |
| T59 [P2] [Live] Resend delivered and bounced test addresses | Webhooks set Delivered and Bounced correctly | Not Run | - | Phase 6, on the deployed app |
| T60 [P1] Expired or revoked client link | Access refused | Not Run | - | Phase 4 |
| T87 [P1] [Simulated] Resend accepts the email | Shows Accepted, not Delivered | Not Run | - | Phase 6 |
| T88 [P0] [Live] Approved proposal emailed to a real inbox | Email arrives with correct recipient, wording, link and approved PDF | Not Run | - | Phase 6; sent from the verified subdomain |
| T89 [P0] [Simulated] Successful send is recorded | Accepted, with time, recipient, version, reference and audit entry | Not Run | - | Phase 6 |
| T90 [P0] [Live] PDF attachment | Attachment opens and its hash equals the stored approved PDF | Not Run | - | Phase 6 |
| T91 [P1] PDF too large to email (Resend limit: 40 MB after encoding) | Stopped before sending, with the size and limit; link-only email is offered | Not Run | - | Phase 6 |
| T92 [P1] Invalid recipient, by validation and by provider error | Invalid format never reaches Resend; a provider error shows as Failed | Not Run | - | Phase 6 |
| T93 [P0] [Simulated] Unknown send, then a webhook or same-key retry shows it was accepted | Becomes Accepted or a later status; no second email | Not Run | - | Phase 6 |
| T94 [P0] [Simulated] Unknown send with a rejection, or with no confirmation at all | Rejection: retry allowed. No confirmation: stays Unknown; after 23 hours only a recorded human check can close it | Not Run | - | Phase 6 |
| T95 [P0] Email secrets and client details in logs | No API key, webhook secret, link token, email body or PDF content appears in logs or browser code | Not Run | - | Phase 6 |
| T96 [P1] A second provider passes the same adapter tests | Delivery and approval code need no change | Not Run | - | Phase 6 |
| T97 [P0] [Simulated] Webhook with a missing, wrong or old signature | Rejected; nothing changes | Not Run | - | Phase 6 |
| T98 [P1] [Simulated] Repeated and out-of-order webhook events | Each applied once; status never moves backwards | Not Run | - | Phase 6 |
| T99 [P0] [Live] A real Resend webhook reaches the deployed app | Status moves from Accepted to Delivered, with an audit entry | Not Run | - | Phase 6 |
| T100 [P1] [Simulated] Delayed, failed, complaint and suppressed events | Each is shown truthfully; none appears as Delivered | Not Run | - | Phase 6 |
| T101 [P1] [Simulated] Free-plan daily or monthly email quota reached | Failed with the reason; nothing marked sent; retry later | Not Run | - | Phase 6 |

## Security and reliability

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T70 [P1] Script tags in notes, files and output | Shown as text; nothing runs | Edge browser and real Supabase, 30 Dec: script and image tags in names and scope were stored and shown as text on the dashboard, proposal page and edit page; nothing ran. 31 Dec: generated text containing script and image tags was shown as text; nothing ran | Partial | tests/browser/intake-form.spec.ts, tests/browser/editing.spec.ts. Files and AI output in Phases 3 and 5. Step 2.6: markup stayed text in dashboard results and the search box |
| T71 [P1] SQL injection or malformed request body | Stored as text or rejected; no damage | Edge browser and real Supabase, 30 Dec: SQL text was stored as text. 11 malformed requests and 6 with invalid values saved nothing. Six malformed edit requests also saved nothing | Yes | tests/browser/intake-form.spec.ts. First run failed, see F9. Repeat for each new action. Edit action: tests/browser/editing.spec.ts. Step 2.6: SQL-like text, % and _ searched as ordinary text; hand-typed address values fell back to defaults. A probe showed the firewall refusing one such text in a web address (403) and accepting all eight in a request body |
| T73 [P1] Session expires while editing | Sign-in requested; text is kept | Edge browser and real Supabase, 30 Dec: on both forms, an ended session asked for sign-in, kept the text and saved nothing. On the edit page, a different account was refused. Saving worked after the right account signed in. A refresh led through sign-in and back to the text | Yes | tests/browser/intake-form.spec.ts, tests/browser/editing.spec.ts. First runs failed, see F8 |
| T74 [P2] [Simulated] Database unavailable | Clear error; never a false "saved" | Not Run | - | Phase 7 |
| T75 [P0] Secret scan of the built browser code | No secrets found | Interim, 30 Dec: the real test-project secrets were not in the browser code after step 2.6. The save actions use the secret key on the server | Partial | Repeat every phase; final run in Phase 7 |
| T76 [P0] Lint, type check and production build | All pass | Interim, 30 Dec: lint, type check and production build passed after step 2.6 | Partial | See F1, F2, F5, F7 and F10. Repeat every phase; final run in Phase 7 |
| T77 [P0] [Live] Smoke test on the deployed site, both roles | Main journey works | Not Run | - | Phase 8 |
| T114 [P0] Database scripts aimed at the wrong project | Refused before anything is contacted | Node 24.24.0, 30 Dec: missing file, test project given as live, mismatched addresses, test data allowed, no or wrong confirmation were all refused; terminal variables were ignored. Made-up project names | Yes | tests/unit/scripts.test.ts. Added in step 2.7 |
| T115 [P0] [Live] Sign-in on the production site, both roles | Each role reaches its own dashboard | Reported by the user, 31 Dec: manual sign-in succeeded on the live site as salesperson and as approver. Not repeated by the developer, who does not have the passwords | Yes | Step 2.7. Manual test by the user |
| T116 [P1] [Live] Dashboards, search and filters on production | Correct for each role | Manual test by the user on the live site, 31 Dec: searching `deployment` returned exactly one proposal; `zzz` returned none; Clear restored the dashboard; the Draft filter returned it; Needs clarification returned none. The approver's queue was empty | Yes | Step 2.7. Manual test by the user. Approver search over real submissions waits for Phase 4 |
| T117 [P0] [Live] Create, edit, history and restore on production | Versions added, earlier ones unchanged | Manual test by the user on the live site, 31 Dec: one record created, edited (version 2) and version 1 restored (version 3), with the correct messages and earlier versions still readable. Developer check of the production backup: 3 versions; version 2 differs from 1 only in the needs summary; version 3 equals version 1 | Yes | Step 2.7. Manual test by the user, confirmed from the database export |
| T118 [P0] [Live] Access restrictions on production | Signed out goes to sign-in; approver cannot see a draft | 31 Dec, live: signed out, protected addresses redirected to sign-in (script, and by the user with the real proposal). Signed in as approver, the unsubmitted proposal showed `Proposal not found` and the queue was empty (manual test by the user) | Yes | Step 2.7 |
| T119 [P0] [Live] No test data in the production database | No test accounts or records | 31 Dec, `db:check:live` before the record: 2 accounts, 0 test accounts, 0 proposals. After T117: 2 accounts (1 salesperson, 1 approver), 0 test accounts, 1 proposal, which is the intended `Deployment check - please ignore` record, and 0 tables without row-level security | Yes | Step 2.7. The one deployment-check record is deliberate and is kept |
| T120 [P0] [Live] No secret in the production page or scripts; security headers present | All checks pass | 31 Dec 01:38, live, latest run after T117: 10 of 10 checks passed, including 4 security headers and no secret in the sign-in page or its 10 scripts (4 known test and production secrets searched). An earlier run the same day also passed 10 of 10 | Yes | Step 2.7, scripts/verify-live.mjs. Covers the signed-out page and its scripts, not signed-in pages |
| T81 [P1] Daily job run twice, and without its secret | No second effect; refused without the secret | Not Run | - | Phase 6 |

## Failure log

Failures found while testing, including those fixed straight away.

| Date | Test | What failed | Root cause | Fix and retest |
|---|---|---|---|---|
| 30 Dec | F1, T76 build | Build stopped with missing settings on /dashboard | Settings were read before cookies, so Next.js tried to pre-build a private page | Cookies are read first. Build passes with and without settings |
| 30 Dec | F2, T76 lint | One warning in postcss.config.mjs | Unnamed default export | Named the export. Lint passes |
| 30 Dec | F3, setup | npm refused to install | Node 25 was active and the project requires Node 24 | Working as intended. Installed using Node 24 |
| 30 Dec | F4, T48 | 1 of 37 integration tests failed: writes to the audit table returned 428C9, not a permission error | Test mistake. It tried to set a generated ID, which is rejected before permissions are checked | The test now writes an ordinary column. All 37 pass |
| 30 Dec | F5, T76 type check | The fix for F4 failed the type check | The test's two possible values had different shapes | Gave the value one clear type. Type check and all 37 integration tests pass |
| 30 Dec | F6, T43 (found by inspection, not by a test) | An approver can read the current company, client, status and version number of a proposal edited after it was submitted. Draft content stays hidden | The read rule covers the whole proposal row once any version has been submitted | **Fixed 30 Dec, migration 0002.** Approvers no longer read the live proposal row. They read submissions, built from the permanent version. The audit history had the same fault and was fixed too. See T102 |
| 30 Dec | F7, T76 build and type check | The build stopped: two values in new code might be undefined. The page check could not run | Unit and integration tests do not check types | Handled both cases. Build, type check, all tests and the page check then passed |
| 30 Dec | F8, T73 | With an invalid session, saving the form sent the user to sign-in and lost their text. Failed twice | App fault. Checking the user cleared the dead session's cookies, and Next.js reloads the page when a cookie changes during a save. The proxy then did the same | Only signing in and out may write cookies in the app, and the proxy leaves them alone when a save has no valid session. Passed on the third run |
| 30 Dec | F9, T15 and T71 | Both browser tests failed on the first run | Test mistakes. T15 filled 2,499 line breaks, which takes about 25 seconds even on a blank page. T71 looked up SQL-like text through a web address, which Supabase's firewall blocked; the form itself had saved it | T15 uses fewer line breaks. T71 compares names after loading them |
| 30 Dec | F10, T76 lint | One error in the browser test setup | A Playwright callback named "use" was mistaken for a React hook | Renamed it |
| 30 Dec | F11, T17 | The browser's Back button left the edit page without asking. The text was still kept in the tab | App fault. The code listened for the event sent after going back. A trace showed Next.js had already changed the page by then | Uses the event sent before leaving, which can be stopped. Passed on the second run |
| 30 Dec | F12, T18 (found by looking at screenshots, not by a test) | After loading version 2, the page still said "You are editing version 1". The save itself used the right version | App fault. The sentence came from the page as first loaded, not from the form | The form now shows the version it holds. A check was added to the T18 test |
| 30 Dec | F13, T105 (found by looking at a screenshot, not by a test) | The version page showed "proposal created." with a small first letter after a full stop | App fault. The style used to capitalise it has no effect on text inside a sentence | The text is capitalised in the code. A check was added to the T105 test |
| 30 Dec | F14, T112 | 1 browser test failed: the word "Unsent" was on the approver's page | Test mistake, not a leak. Another test really submits a version with "Unsent" in its name, so the queue is right to show it | The test looks only for its own unsent name, on a freshly loaded page |
| 30 Dec | F15, T10 to T16 and others | 17 earlier browser tests failed once the dashboard changed | App fault. The result count and "Loading…" were marked as status messages, competing with the "Draft saved" message | Only the saved message is a status now. All pass |
| 30 Dec | F16, T112 | 2 database tests passed on the first run and failed on the second | Test mistake. They searched an account name that every run reuses, so older records matched | Each run's account names are unique. All pass twice |
| 30 Dec | F17, T113 | The simulated-failure test failed although the error was shown | Test mistake. The framework has a hidden alert of its own, so two were found | The test looks inside the page content |
| 30 Dec | F18, T113 (found by looking at a screenshot, not by a test) | On a phone, the company name and History link were indented | App fault. An empty label still took up space | Space is added only where there is a label. A check was added to T113 |
| 30 Dec | F19, T111 | The pagination test passed on two runs and failed on a third: the first page of names read as empty | Test mistake. A new page arrives hidden and is then moved into place (confirmed by reading the page as sent); the test's count check matched the hidden copy and the rows were read too early | The test waits for the rows. 6 of 6 repeated runs and the full suite passed |
| 31 Dec | F20, T01 (simulated), T20 to T24, T28, T29, T122, T124 | 27 of 38 generation tests failed: every request ended before reaching Claude | App fault. The time left was a fraction of a millisecond, which Anthropic's SDK refuses. The app then wrongly reported a lost connection and retried. It would have stopped every real generation. Unit tests missed it because they used whole numbers | Time is rounded down. A mistake in the app is now reported as one, and is not retried. Two tests added. 38 of 38 pass |
| 31 Dec | F21, generation tests | The first run also failed with `LIMIT_HOURLY` | Test mistake. All tests shared one salesperson, so the real limit of 10 an hour stopped them | Each group of tests has its own salesperson. The limit was not changed |
| 31 Dec | F22, T25 | "Six-to-eight weeks" was not flagged | App fault. Ranges written with hyphens were not recognised | Hyphenated ranges are recognised. Retested |
| 31 Dec | F23, backup (found by reading, not by a test) | The backup would have failed on production before migration `0005` was applied | App fault. The script expected the new table to exist | It skips that one table and says so. Run on the test project both ways |
| 31 Dec | F24, T114 | 2 unit tests passed 5 seconds and were stopped | Test mistake. They start several programs, and three suites were running at once | Given 60 seconds. What they check is unchanged. Passed alone |
| 31 Dec | F25, T123 (found by reading, before building the screen) | Editing the call details kept the old Timeline and Pricing text | App fault. An edit copied the whole text forward unchanged | Text the app wrote is rewritten from the new details; terms and flags are rebuilt. Unit and browser tests added |
| 31 Dec | F26, approver screen test | Failed once in the first run of the new interface tests | Not confirmed. The run was cut off by a 115-second limit set on the command before the reason was printed | Passed alone, in the full suite and 6 of 6 repeats. No change made |

## Run history

| Date | Command or check | Environment | Result |
|---|---|---|---|
| 30 Dec | Unit tests | Node 24.24.0 | 14 of 14 passed |
| 30 Dec | Lint, type check, production build | Node 24.24.0 | Passed after F1 and F2 |
| 30 Dec | Integration tests | No Supabase project yet | Refused to run, as designed. No result claimed |
| 30 Dec | Migration SQL pre-check | Local Postgres engine with simulated sign-in | All checks passed. Not evidence: it does not prove Supabase sign-in, API access or simultaneous requests |
| 30 Dec | Sign-in page with Supabase unreachable | Built app, browser | Showed "The sign-in service is unavailable" |
| 30 Dec | App started without settings | Built app | 503 with no setting names shown; names appear only in the server log |
| 30 Dec | Migration on the real test project, run twice | Supabase test project | Applied once; second run changed nothing |
| 30 Dec | Integration tests, first run | Real Supabase, signed-in users | 36 of 37 passed. See F4 |
| 30 Dec | Integration tests, second run | Real Supabase, signed-in users | 37 of 37 passed |
| 30 Dec | Public sign-up setting | Real Supabase | Confirmed off |
| 30 Dec | Lint, type check, build, integration tests after F5 | Node 24.24.0, real Supabase | All passed, 37 of 37 integration tests |
| 30 Dec | Scan for the real test-project secrets | Browser code and files to be committed | None found |
| 30 Dec | Manual sign-in as salesperson (reported by project owner) | Local app, browser, test project | Dashboard showed "Your proposals" |
| 30 Dec | Manual sign-in as approver (reported by project owner) | Local app, browser, test project | Dashboard showed "Submitted proposals", listing automated-test records |
| 30 Dec | T102 before the fix | Real Supabase | 8 of 9 failed. Three showed the leak: the edited row was readable twice, and the audit history covered 3 versions, not 1. Five failed because the approval queue did not exist yet |
| 30 Dec | Migration 0002, run twice | Supabase test project | Applied once; second run changed nothing |
| 30 Dec | T102 after the fix | Real Supabase | 9 of 9 passed |
| 30 Dec | Full checks, first run | Node 24.24.0, real Supabase | Integration 47 of 47 and lint passed. Build and type check failed. See F7 |
| 30 Dec | Full checks, second run | Node 24.24.0, real Supabase | Unit 90 of 90, integration 47 of 47, lint, type check and build passed |
| 30 Dec | Dashboard of the built app, loaded with real sign-ins | Temporary script over HTTP, not a visible browser | 7 of 7 checks passed for approver, owner, other salesperson and signed-out visitor |
| 30 Dec | Scan for the real test-project secrets | Browser code and 58 files to be committed | None found |
| 30 Dec | Browser tests, first run | Production build, Edge, real Supabase | 16 of 19 passed. See F8 and F9 |
| 30 Dec | Browser tests, second run | Same | 18 of 19 passed. F8 was only half fixed |
| 30 Dec | Browser tests, third run | Same, with a session renewal test added | 20 of 20 passed |
| 30 Dec | Full checks for step 2.3 | Node 24.24.0, real Supabase | Unit 90 of 90, integration 47 of 47, lint, type check and build passed |
| 30 Dec | Form viewed at desktop and phone widths | Production build, Edge | Readable at both, with no sideways scrolling. See docs/screenshots |
| 30 Dec | Scan for the real test-project secrets | Browser code and 65 files to be committed | None found |
| 30 Dec | Browser tests for step 2.4, first run | Production build, Edge, real Supabase | 37 of 38 passed. See F11. Lint also failed on one unused import in the new test, since removed |
| 30 Dec | Full checks for step 2.4, second run | Node 24.24.0, Edge, real Supabase | Browser 38 of 38, unit 110 of 110, integration 47 of 47, lint, type check and build passed |
| 30 Dec | Proposal page viewed at desktop and phone widths; edit pages at desktop width | Production build, Edge | Readable, with no sideways scrolling on the proposal page. Showed F12. See docs/screenshots |
| 30 Dec | Full checks after F12 | Same as the second run | Browser 38 of 38, unit 110 of 110, integration 47 of 47, lint, type check and build passed |
| 30 Dec | Scan for the real test-project secrets | Browser code and 88 files to be committed | None found |
| 30 Dec | Migration 0003 on the real test project, run twice | Supabase test project | Applied once; second run changed nothing |
| 30 Dec | Restore tests for step 2.5, first run | Real Supabase; Edge with production build | Database 9 of 9 and browser 7 of 7 passed |
| 30 Dec | Full checks for step 2.5 | Node 24.24.0, Edge, real Supabase | Browser 45 of 45, unit 112 of 112, integration 56 of 56, lint, type check and build passed |
| 30 Dec | Version pages viewed at desktop width, one at phone width | Production build, Edge | No sideways scrolling on the phone. Showed F13. See docs/screenshots |
| 30 Dec | Full checks after F13 | Same as above | Browser 45 of 45, unit 112 of 112, integration 56 of 56, lint, type check and build passed |
| 30 Dec | Scan for the real test-project secrets | Browser code and 100 files to be committed | None found |
| 30 Dec | Firewall probe with eight SQL-like texts | Real Supabase | 1 refused in a web address; all 8 accepted in a request body |
| 30 Dec | Migration 0004 on the real test project, run twice | Supabase test project | Applied once; second run changed nothing |
| 30 Dec | Dashboard tests for step 2.6, first run | Real Supabase; Edge with production build | Database 10 of 10. Browser 7 of 8 passed, 1 skipped by design. See F14 |
| 30 Dec | Full checks for step 2.6, first run | Node 24.24.0, Edge, real Supabase | Browser 36 passed, 17 failed; database 64 of 66; simulated failure test failed. Unit, lint, types and build passed. See F15 to F17 |
| 30 Dec | Full checks for step 2.6, second run | Same | Browser 53 of 53 plus the simulated failure test, unit 114 of 114, database 66 of 66, lint, type check and build passed |
| 30 Dec | Full checks for step 2.6 after F18 | Node 24.24.0, Edge, real Supabase | Browser 52 passed and 1 failed (F19); unit 114 of 114, database 66 of 66, lint, type check, build and the simulated failure test passed |
| 30 Dec | Pagination test repeated, then the full browser suite, after F19 | Edge, real Supabase | 6 of 6, then 53 of 53. Lint and type check passed. The app was not changed, only the test |
| 30 Dec | Scan for the real test-project secrets | Browser code and 112 files to be committed | None found |
| 30 Dec | Database safety checks tried on the test project (check, migrate, backup) | Supabase test project | All named the target project; migrate changed nothing; the trial backup file was then deleted |
| 30 Dec | Clean copy without any settings: install and build | Node 24.24.0 | Passed |
| 30 Dec | Full checks before first deployment | Node 24.24.0, Edge, real Supabase | Browser 53 of 53 (the separately run failure test not repeated; dashboard code unchanged), unit 121 of 121, database 66 of 66, lint, type check and build passed |
| 30 Dec | Live verification script against the local production build | localhost | 10 of 10 checks passed. Not evidence for the live site |
| 30 Dec | Scan for the real test-project secrets | Browser code and 118 files to be committed | None found |
| 30 Dec | [Simulated] T113 failure test, run alone before committing step 2.7 | Node 24.24.0, Edge, production build, test project | 1 of 1 passed. The server logged the expected 42501 error; search permission was confirmed restored afterwards and again after the full suite |
| 30 Dec | Full checks before committing step 2.7 | Node 24.24.0, Edge, real Supabase | Unit 121 of 121, database 66 of 66, browser 53 passed and 1 skipped (T113 failure, run alone above), lint and type check passed, build passed |
| 30 Dec | Clean dependency installation and build | Copy of the files to be committed, with only .env.example | npm ci added 418 packages; build passed. npm warned that ESLint 9 is no longer supported |
| 30 Dec | Ignore rules, secrets, migrations | Working copy and Git history | All .env files except .env.example and backups/ are ignored; no test secret, password, publishable key or project reference in the 118 files, the history or browser code; 0001 to 0004 unchanged and their checksums match the test project |
| 31 Dec | Live deployment configuration, read only (Vercel CLI 69.4.0 and requests) | koya-proposal-app-murex.vercel.app, commit faac3ab | All listed functions built for dub1 and the request header showed dub1; production branch main; Node 24.x; three variables each for Production and Preview, secret key marked sensitive; production address public and three other deployment addresses redirected to Vercel sign-in. The project setting still reads iad1: vercel.json overrides it |
| 31 Dec | Production database check, read only | `npm run db:check:live` | Migrations 0001 to 0004 applied; 2 accounts, 0 test accounts, 1 approver, 0 proposals, 0 tables without row-level security, public sign-up disabled |
| 31 Dec | First production backup, before any record | `npm run db:backup:live` | Saved in backups/ (ignored by Git): 2 accounts, 2 profiles, 0 proposals, 1 audit event, 4 migrations; the file reads back as JSON. Restoring it has not been tested |
| 31 Dec | Live verification repeated | Live site | 10 of 10 passed |
| 31 Dec | Manual production verification (T115 to T118) | Live site, both production accounts, by the user | All eight steps behaved as expected; no failures |
| 31 Dec | Production database check after T117 | `npm run db:check:live` | 2 accounts, 0 test accounts, 1 approver, 1 proposal, 0 tables without row-level security, migrations 0001 to 0004 applied, public sign-up disabled |
| 31 Dec | Second production backup | `npm run db:backup:live`, ignored by Git | Parses as JSON: 2 accounts (same as the first backup), 1 proposal, 3 versions, 0 approval requests, 5 audit events, 4 migrations. Restoring it has not been tested |
| 31 Dec | Live verification after T117 | Live site | 10 of 10 passed. Phase 2.7 closed |
| 31 Dec | Anthropic SDK 1.25.0 installed on the `phase-3` branch | Node 24.24.0 | 8 packages added; npm reported 0 known vulnerabilities in what ships; lock file consistent. No Claude call was made |
| 31 Dec | Full checks for step 3.0 | Node 24.24.0, Edge, real Supabase test project | Unit 127 of 127, database 66 of 66, browser 53 of 53, T113 failure test 1 of 1, lint, type check and build passed |
| 31 Dec | Scan for key-shaped text | Files to be committed, and browser files | Only the two documented placeholders. No Claude setting name in browser files |
| 31 Dec | Migration 0005, run twice | Supabase test project | Applied once; second run changed nothing. Not applied to production |
| 31 Dec | Generation tests, first runs | Pretend Claude server, real Supabase | 9 of 38, then 11 of 38 passed. See F20 and F21 |
| 31 Dec | Full checks for step 3.1 | Node 24.24.0, Edge, real Supabase, pretend Claude server | Integration 104 of 104, browser 58 of 58, type check and build passed. Unit 199 of 201 (F24), then 201 of 201. Lint failed on 2 unused imports, since removed, then passed |
| 31 Dec | T113 failure simulation, run alone | Same | 1 of 1 passed |
| 31 Dec | Maximum time of the generation address | Build output | 300 seconds. Not yet checked on Vercel, because nothing was deployed |
| 31 Dec | Scan for key-shaped text and server setting names | Browser code and files to be committed | None in the browser code. Only placeholders and made-up test values in the files |
| 31 Dec | Repeat run for step 3.1 | Same | Integration 104 of 104, unit 201 of 201, lint and type check passed |
| 31 Dec | Interface tests for step 3.2, first run | Production build, Edge, real Supabase, pretend Claude server | 26 of 27 passed before the command's time limit stopped the run. See F26 |
| 31 Dec | Full checks for step 3.2 | Node 24.24.0, Edge, real Supabase, pretend Claude server | Browser 86 of 86 including T22 at the real limit (T113 failure skipped), integration 104 of 104, unit 204 of 204, lint and type check passed. Build passed beforehand |
| 31 Dec | T113 failure simulation, run alone | Same | 1 of 1 passed |
| 31 Dec | Scan for key-shaped text and server setting names | Browser code and files to be committed | None in the browser code. Only placeholders and made-up test values in the files |
| 31 Dec | Generation screen viewed at desktop and phone widths | Production build, Edge | Six sections readable, no sideways scrolling. See docs/screenshots/generate-* |
