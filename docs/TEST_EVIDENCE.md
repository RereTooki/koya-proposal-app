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
| T01 [P0] [Live] PRD 1: Normal proposal generation from complete input | All six sections present; price and timeline match the intake exactly | Not Run | - | Phase 3 |
| T02 [P0] [Live] PRD 2: Missing price and timeline | Both marked unconfirmed, nothing invented, submission blocked | Not Run | - | Phase 3 |
| T03 [P0] [Live] PRD 3: Supporting file with a unique relevant fact | Fact is used, with filename and excerpt shown | Not Run | - | Phase 5 |
| T04 [P0] [Live] PRD 4: Edit one section, regenerate another | Only the target section changes | Not Run | - | Phase 3 |
| T05 [P0] PRD 5: Send before approval, by UI and by API | Refused; no email request is made | Not Run | - | Phases 4 and 6 |
| T06 [P0] [Live] PRD 6: Approve, export, send and log | PDF matches the approved version; every step is logged | Not Run | - | Phase 6 |
| T07 [P0] [Simulated] PRD 7: PDF, approval, email and logging failures | Each is visible, says what was saved and can be recovered | Not Run | - | Phase 6 |

## Intake and editing

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T10 [P1] Empty form | An error for each required field; nothing saved | Shared rules only, unit test, 30 Dec: a missing client or company name each gives its own error | Partial | Form in step 2.3. tests/unit/intake.test.ts |
| T11 [P2] Whitespace-only fields | Treated as empty | Shared rules only, unit test, 30 Dec: spaces, tabs, line breaks and invisible spaces all count as empty | Partial | Form in step 2.3. tests/unit/intake.test.ts |
| T12 [P1] Invalid client email | Rejected by client and server | Shared rules only, unit test, 30 Dec: 8 invalid addresses refused, 2 valid ones accepted | Partial | Form in step 2.3. tests/unit/intake.test.ts. The same function is written for browser and server, but neither calls it yet |
| T13 [P1] Price without currency | Draft allowed; submission blocked | Database level, real Supabase, 30 Dec: saved, but submission was refused. Shared rules: a price without a currency is kept and listed as missing | Partial | Form in step 2.3. tests/unit/intake.test.ts |
| T14 [P1] Fixed price, range and reversed range | First two are kept exactly; reversed range is rejected | Shared rules only, unit test, 30 Dec: fixed prices and ranges exact in all four currencies; reversed range refused. Real Supabase: amounts read back identical | Partial | Form in step 2.3. tests/unit/intake.test.ts, tests/integration/intake.test.ts |
| T15 [P2] Notes at and over the limit | Accepted at the limit; rejected over it with the count | Shared rules only, unit test, 30 Dec: every text limit accepts the maximum and refuses one more, stating the count | Partial | Form in step 2.3. tests/unit/intake.test.ts |
| T103 [P1] Call date: impossible, future, today and very old | First two refused; today accepted; over 90 days old warns but saves | Shared rules only, unit test, 30 Dec: all as expected, using the date in Lagos | Partial | Form in step 2.3. tests/unit/intake.test.ts |
| T16 [P1] Same form submitted twice | One proposal exists | Database level, real Supabase, 30 Dec: two simultaneous submissions returned one proposal; changed content was refused | Partial | Form in Phase 2 |
| T17 [P2] Refresh with unsaved edits | Warning shown; edits can be recovered | Not Run | - | Phase 2 |
| T18 [P1] Two sessions save the same version | First saves; second gets a conflict and keeps its text | Database level, real Supabase, 30 Dec: one save succeeded; the other got VERSION_CONFLICT | Partial | Browser in Phase 2 |

## Generation

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| T20 [P1] [Simulated] Missing or invalid Claude key | Clear failure; key is not shown | Not Run | - | Phase 3 |
| T21 [P1] [Simulated] Claude rate limit | One retry, then a visible failure | Not Run | - | Phase 3 |
| T22 [P0] [Simulated] Claude timeout | Run fails; previous version unchanged | Not Run | - | Phase 3 |
| T23 [P0] [Simulated] Malformed or incomplete response | Run fails; no version created | Not Run | - | Phase 3 |
| T24 [P1] [Simulated] Refusal, cut-off or schema failure | A separate message for each; no version created | Not Run | - | Phase 3 |
| T25 [P0] Invented price, date, discount or guarantee | Flagged with its section and text; submission blocked | Not Run | - | Phase 3 |
| T26 [P1] [Simulated] Regeneration returns extra sections | Rejected; nothing changes | Not Run | - | Phase 3 |
| T27 [P1] Regenerate a manually edited section | Warning first; old text can be restored | Not Run | - | Phase 3 |
| T28 [P0] [Simulated] Generation request repeated | One run and one Claude call | Not Run | - | Phase 3 |
| T29 [P0] [Simulated] Server stops, then a late result arrives | Run expires without the daily job; late result is discarded | Not Run | - | Phase 3 |
| T72 [P1] Generation limit exceeded | Refused before Claude is called | Not Run | - | Phase 3 |
| T85 [P1] Claude's quote is not in the file | Flagged as unsupported | Not Run | - | Phase 5 |
| T86 [P1] [Live] Token usage and cost recorded | Matches a separate calculation from the API's usage figures | Not Run | - | Phase 3 |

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
| T41 [P0] Signed-out access to pages, API and files | No data is returned | Database level, real Supabase: all five tables and the approval queue refused signed-out access. Pages: redirected to sign-in, with no dashboard content | Partial | Files in Phase 5; new tables and API routes as added |
| T42 [P0] Salesperson opens another's proposal by ID | Not found | Database level, real Supabase, 30 Dec: no rows were returned, and saving or submitting returned NOT_FOUND | Partial | Browser in Phase 2 |
| T43 [P1] Approver opens an unsubmitted draft | Not found | Database level, real Supabase, 30 Dec: the draft was hidden. Built app: the draft was absent from the approver's dashboard | Partial | Opening a proposal by its address: Phase 4. See T102 for finding F6 |
| T44 [P1] Reject without, then with, a comment | Only the second is accepted | Database level, real Supabase, 30 Dec: a blank comment was refused; a real one was accepted | Partial | Browser in Phase 4 |
| T45 [P0] Edit after approval | The old approval cannot authorise delivery | Database level, real Supabase, 30 Dec: the new version had no approval and the status left Approved | Partial | Delivery in Phase 6 |
| T46 [P0] Stale tab approves an old version | Refused with an explanation | Database level, real Supabase, 30 Dec: refused with STALE_VERSION | Partial | Browser in Phase 4 |
| T47 [P1] Two approvals at once | One decision is recorded | Real Supabase, 30 Dec: of two simultaneous approvals, one succeeded and one got ALREADY_DECIDED. One audit entry exists | Yes | Phase 1. tests/integration/approval.test.ts |
| T48 [P0] Direct table write, role change or server-only function | Denied | Real Supabase, 30 Dec: writes to all five tables, a role change and server-only functions were denied. The server key could not rewrite history | Yes | Phase 1. First run failed, see F4. Repeat for every new table |
| T49 [P1] Client email changed after approval | Fresh approval is required | Not Run | - | Phase 4 |
| T102 [P0] Proposal edited after submission, seen by an approver (finding F6) | Only the submitted version's details are visible, anywhere | Real Supabase, 30 Dec: failed before migration 0002, passed after. Built app: the later name was nowhere in the approver's dashboard response; the owner still saw it | Yes | tests/integration/submitted-view.test.ts. Dashboard checked over HTTP with real sign-ins. Repeat for each new approver page |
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
| T70 [P1] Script tags in notes, files and output | Shown as text; nothing runs | Real Supabase, 30 Dec: script tags in intake were stored as plain text | Partial | Display on the proposal page in step 2.4; files and AI output in Phases 3 and 5 |
| T71 [P1] SQL injection or malformed request body | Stored as text or rejected; no damage | Real Supabase, 30 Dec: SQL-like text was stored as text. Shared rules: files, lists, objects and unstorable characters are refused | Partial | Malformed web requests in step 2.3 |
| T73 [P1] Session expires while editing | Sign-in requested; text is kept | Not Run | - | Phase 2 |
| T74 [P2] [Simulated] Database unavailable | Clear error; never a false "saved" | Not Run | - | Phase 7 |
| T75 [P0] Secret scan of the built browser code | No secrets found | Interim: fake secrets planted in the build settings did not appear in the browser code | Partial | Repeat every phase; final run in Phase 7 |
| T76 [P0] Lint, type check and production build | All pass | Interim, 30 Dec: lint, type check and production build passed on Node 24.24.0 after fixes F1 and F2 | Partial | Repeat every phase; final run in Phase 7 |
| T77 [P0] [Live] Smoke test on the deployed site, both roles | Main journey works | Not Run | - | Phase 8 |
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
