# Architecture

One Next.js application on Vercel. Supabase provides sign-in, the database and private file storage. Claude drafts content. Resend sends email. The application is deployed at <https://koya-proposal-app-murex.vercel.app>. The section [Safeguards added after review](#safeguards-added-after-review) describes the additions released on 1 January 2027. The source is public at <https://github.com/RereTooki/koya-proposal-app>; secrets live only in Vercel and in ignored local files.

## Who can do what

| Action | Salesperson (owner) | Approver | Server |
|---|---|---|---|
| Read a proposal | Own only | Submitted versions only | Yes |
| Create or edit content | Through the server | No | After checking the owner |
| Submit for approval | Yes | No | No |
| Approve or reject | No | Yes, unless they own or edited it | No |
| Change saved history | No | No | No |

Row-level security controls reading. Nobody writes to tables directly: every change goes through a database function. `src/proxy.ts` redirects signed-out visitors for convenience, but it is not the security boundary.

## Tables

| Table | Purpose |
|---|---|
| `profiles` | Name and role |
| `proposals` | Owner, status and current version number |
| `proposal_versions` | Permanent copies of content, each with a hash |
| `approval_requests` | One request and decision per version |
| `generation_runs` | One row per request for Claude to write text: status, attempts, tokens and cost |
| `input_screenings` | One row per check of the meaning of call details: input hash, decision for each field, tokens and cost. Permanent once finished. Migration 0012 adds what was found: words aimed at the checker, and contradictions. Migrations 0011 and 0012, **not yet in Production** |
| `deliveries` | One email: frozen content, status, provider reference. Permanent |
| `delivery_events` | Signed provider events, each applied once. Permanent |
| `audit_events` | Permanent history of actions |
| `materials` | Each supporting file: status, extracted text, who owns it |
| `exports` | The one final PDF of an approved version: path, SHA-256, size, approval it came from |
| `client_links` | Hash of each link token, expiry and withdrawal |

`approval_queue` is a view with one row per submission. It takes names and version numbers from the submitted version, and the reader's own access rules apply to it. Approvers use it instead of `proposals`, which holds the owner's latest unsent edits. A submission replaced by a newer edit shows as Superseded, so an approver knows it can no longer be decided.

**Storage.** Two private buckets: `materials` (uploaded files) and `documents` (final PDFs). Nothing in them has a public address.

## From approval to the client

1. The owner submits a version; an approver approves or rejects it. A rejection needs a comment, and nobody can approve their own work.
2. The owner or an approver can download the approved version's PDF. It is made once, stored privately, and checked against its SHA-256 each time it is used.
3. The owner can make a client link, or send the PDF and a link by email.
4. Signed webhooks from Resend record what happened to the email. Each step is written to the proposal's history.

## Supporting files

1. The browser asks the server for a place. `reserve_material` checks the owner and the five-file limit, and reserves one path (`owner/proposal/file`) for ten minutes.
2. The browser uploads straight to the private `materials` bucket with the person's own session. The only storage rule for browsers allows an insert at a reserved path. Nothing can be read, replaced or deleted from a browser.
3. The server reads the stored file, checks its size and content, extracts the text and records `ready` or `failed`. A file is `ready` only when text is stored (a database constraint).
4. Generation and section regeneration send the text of `ready` files as data, named `doc1`, `doc2`. The instructions say it is untrusted and contain no file text.
5. Claude lists the statements it took from files with a quotation. The server checks that the quotation is in that file. The version stores the result, and it is part of the content hash that gets approved. A matching quotation shows the words exist, not that they were read correctly.

Word files: only `word/document.xml` is opened, with limits on entry count and unpacked size. PDFs: 100 pages and 30 seconds at most. No OCR.

## Documents and client links

- The draft preview is made on request, watermarked on every page, and never stored.
- `claim_export` allows a final PDF only for the current, approved version whose hash matches the decision. There is at most one per version, a stored file is never written over, and a finished record cannot change. A failed attempt leaves the approval in place.
- Downloads check the signed-in person through row-level security, compare the file's SHA-256 with the record, then redirect to a 60-second storage link.
- A client link is a random 256-bit token, of which only the hash is kept. It lasts 30 days, can be withdrawn at once, and keeps showing the approved version it was made for.
- Its address is `/d/#token`. Browsers never send the part after `#`, so no request log, referrer or redirect can hold it. The page at `/d` is the same for everyone: its script (`public/d/view.js`) takes the token, clears it from the address bar and sends it in the body of `POST /d`.
- `POST /d` accepts only requests from the app's own pages, then checks the token's hash, withdrawal, expiry, and the file's SHA-256 before returning the PDF. Nothing in it logs the request. Answers are `no-store` and `no-referrer`, and the page may run only its own script.
- Old addresses, `/d/<token>`, answer 410 without looking at the token. They are not redirected.

## Why an approval cannot be reused

1. Every save creates a new version. Old versions cannot be changed, even by the server key.
2. An approval names one version and its content hash.
3. Approving locks the proposal, then rechecks the version, hash and status.
4. A newer version has no approval, so it cannot be delivered.
5. The audit entry is written in the same transaction. If it fails, the approval is undone.

## Intake validation

`src/lib/intake/` holds one set of rules for the browser and the server. The browser uses them for quick feedback; the server's result decides what is saved.

- **Money** is read digit by digit into whole minor units, never through decimals.
- **Dates** use today's date in Lagos, wherever the server runs.
- **Unknown values stay unknown.** Part of a price can be saved in a draft and is reported as missing. Contradictions are refused, not guessed at.

## Saving a new proposal

1. The form checks the fields and shows problems. It creates one submission key, kept for every attempt.
2. The Server Action checks the signed-in user and role, then validates everything again. It takes the salesperson's name from the account.
3. It calls `create_proposal` with the secret key, on the server only. The proposal, first version and audit entry are saved together.
4. The dashboard reads the draft back before saying it was saved.

If the reply is lost, saving again with the same key finds the first proposal. If the session has ended, the text stays on the page.

## Editing a proposal

1. The edit page opens the current version. Only the owner can open it; everyone else gets "not found".
2. The Server Action checks the session, that the account is the one that opened the form, and every field.
3. It calls `save_version` with the version number that was opened. The database adds a new version, or refuses if a newer one exists. Old versions never change.
4. Proposal text and sources are carried over, and every section is checked again. A confirmed price or timeline becomes unconfirmed if its value in the form changed.

**Conflicts.** The form keeps the typed text and offers to load the newer version. Fields changed on one side only are combined. For fields changed on both sides, the person must choose before saving.

**Unsaved text** is kept in `sessionStorage`: one browser tab, one account, 12 hours. It is removed after saving, discarding or signing out. Text that is too old, or left by another account, is ignored and removed the next time a signed-in page opens in that tab.

**What approvers see.** The proposal page reads `approval_queue` and the submitted version, never the live proposal row.

## Version history and restore

- `/proposals/[id]/versions` lists versions; `/proposals/[id]/versions/[n]` shows one, read-only.
- The owner sees every version. An approver sees submitted versions only, with no current version number.
- Restore calls `restore_version` (migration `0003`), server only. It locks the proposal, checks the owner and the version number that was on screen, then copies the old content through `save_version`. An audit entry names the source version, in the same transaction.
- A repeated request finds the version it already made. Content identical to the current version creates nothing.
- The new version has no approval. A price or timeline stays confirmed only if the current version confirms exactly the same term.

## Generating proposal text

The engine is in `src/lib/generation/`. It is tested against a pretend Claude server, and has been run with the real Claude a few times (see `TEST_EVIDENCE.md`).

| File | Job |
|---|---|
| `generate.ts` | Runs the steps below in order, with at most one retry |
| `runs.ts` | Calls the generation functions of migrations `0005` to `0007` |
| `prompt.ts`, `schema.ts` | What Claude is told, and what it must return |
| `claude.ts`, `failures.ts` | The Anthropic SDK, and a safe code and message for each failure |
| `sections.ts` | Writes Timeline and Pricing from the recorded values |
| `commitments.ts` | Flags prices, dates, discounts, guarantees and other terms that were not recorded |
| `recheck.ts` | Checks again after a change, and keeps decisions people already made |
| `visible.ts`, `parts.ts` | The six visible sections and the seven stored parts |
| `models.ts`, `limits.ts` | Allowed models with prices, and time limits |

1. The browser sends a request key to `/proposals/[id]/generate`. The server checks the website it came from, the session and the account.
2. `start_generation` locks the proposal and checks the owner, version, required details, other active runs and limits. It then saves the run. Claude has not been called yet.
3. `begin_generation_attempt` runs before each Claude call. It stops if the run expired or the proposal was edited.
4. The server calls Claude and waits, for at most 240 seconds including a retry.
5. The reply must end normally, come from the expected model, and have exactly the requested parts, filled in and within their lengths.
6. `complete_generation` saves the version, the run and the audit entries in one transaction. If the proposal changed or the run expired, it discards the text instead.

- **Screen:** the panel on the proposal page reads the saved run, so a reload or return shows its true state and starts nothing. While a run is open it asks every 2 seconds. If the reply to a request is lost, it looks for the new run, and a repeat uses the same key.
- **After an edit of the call details:** Timeline and Pricing text that the app wrote is rewritten from the new details, terms and flags are rebuilt, and the page warns that the other sections may be out of date.
- **Display:** text is shown as plain text in six sections, to the owner and, for submitted versions only, to approvers.
- **Repeats:** the same key finds the first run. A second key is refused while a run is active.
- **Interruptions:** nothing depends on the server's memory. A run left open expires after 330 seconds, and is closed the next time the owner looks or tries again.
- **Untrusted text:** call details are sent as data, separate from the rules, and cannot close their own tag. This lowers the risk but cannot remove it, so the reply is also checked, unsupported commitments block submission, and a person must approve.
- **Not sent to Claude:** email address, call date, price, timeline and pricing note.
- **Cost:** a call whose usage is unknown is recorded as unknown, and counts at its maximum towards the daily limit.
- **Access:** owners read their own runs. Approvers read none. Nobody can write to the table, including the server key: only the functions can.

## Changing, confirming and checking the text

Every change below makes a new permanent version through `save_version`, with its audit entry in the same transaction. The database functions are in migrations `0006` and `0007`, and only the server can call them.

| Change | Function | What it may alter |
|---|---|---|
| Edit a section | `edit_sections` | The words of that section. Never Timeline or Pricing |
| Regenerate a section | `start_generation`, `complete_generation` | Only the chosen section |
| Rebuild Timeline or Pricing | `rebuild_section` | That section, from the call details. Claude is not called |
| Confirm the price or timeline | `set_term_confirmed` | The status of that term |
| Dismiss a flag | `dismiss_flag` | That flag |

- **Untouched sections:** the database copies them from the saved version. They are never taken from the request.
- **Fingerprints:** a regeneration stores the SHA-256 of every part before and after. Only the owner can read them, because a hash of an old price could be guessed.
- **Edited by hand:** a section counts as edited if its words match nothing Claude wrote for it. Replacing it is refused until the request says so. The check is in the database, before Claude is called.
- **Confirmation:** the request carries the value that was on screen. It must equal the saved term and the call details, or nothing is confirmed. Any change of value removes the confirmation. Old versions keep theirs.
- **Conflicts:** a stale change is refused. The section editor keeps the typed text, shows the newer text and asks which to keep. Unsaved text survives a refresh.

**Flags**

- Every section is checked on every save. A value equal to the recorded price or timeline is accepted. If that value is not confirmed yet, the missing confirmation blocks submission instead.
- A blocking flag closes when its words change, when the recorded price or timeline becomes the stated one, or when someone writes a reason of at least 10 characters.
- The reason stays with the version, with the name and time, and the approver sees it.
- A reason is dropped when its section changes, or when the recorded price or timeline changes.
- **Support from other call details.** A blocking flag becomes a non-blocking note when a sentence in the client's needs, project scope, goals or recommended services states the same claim (`support.ts`). The words that carry the claim must be the same, in the same order. Only grammar words may differ, so a request, denial, hedge, question or missing limit does not count. The speaker must not disagree ("we" and "they"), and "We guarantee it." says too little to match.
- **Never supported by notes:** anything in Timeline or Pricing, any sentence with a discount, price and payment statements, and statements of when this work is delivered.
- The note records which detail and which words supported it. If they are later edited away, the flag blocks again. Earlier versions keep what they said.
- A note is not a dismissal: no reason or person is recorded, and a person's dismissal is never replaced by a note.
- Each sentence has its own flag, so a reason given for one never covers another.
- The database keeps every flag on unchanged words, whatever list the app sends.
- The check finds patterns. It cannot prove that a statement is true and can miss unusual wording, so a person must read the text.

## Usage and live tests

- **Generation usage** (`usage.tsx`) is shown on the proposal page to its owner only: result, tokens, estimated cost, model and time for the last 20 runs. Row-level security keeps the rows from everyone else.
- **Live tests** are in `tests/live/` and are not part of any normal test command. They need `LIVE_CLAUDE=1` and `LIVE_DIR` (a folder outside the project), refuse any project but the test project, and stop at 8 runs or $2.

```powershell
$env:LIVE_CLAUDE="1"; $env:LIVE_DIR="C:\Temp\koya-live"; npx playwright test -c tests/live/live.config.ts -g smoke
```

- `screening.live.ts` is run with vitest and `screening.config.mts`. It loads only the Claude key, touches no database, and stops at $0.05, or $0.015 with `LIVE_SET=unseen`.
- The smoke test calls Claude directly. The other tests go through `relay.ts` on this computer, which keeps a second record of what was sent and used, and never records headers.

## Dashboard search, filters and pages

- Search, status and page are kept in the dashboard address, so Back and refresh keep them.
- One database function per role (`search_my_proposals`, `search_submissions`, migration `0004`) returns the total and ten rows. They run with the caller's own rights, so row-level security applies to results and counts.
- The search text reaches Supabase in the request body, because its firewall refuses some SQL-like text in web addresses. No SQL is built from it.
- Order: owners by last update; approvers see waiting submissions first, then newest. The ID breaks ties.
- The approver's queue reads `approval_queue`, never the live proposal.

**Cookies.** `src/proxy.ts` refreshes the session. Inside the app, only signing in and out write cookies, because a cookie change during a save makes Next.js reload the page.

## Email delivery

PDF export and client links never depend on email. Resend's official Node.js SDK is used on the server only. Tested with a pretend Resend server. On the deployed app, real sends and real `delivered` and `bounced` webhooks have been observed.

**Adapter** (`src/lib/email/provider.ts`). Delivery code knows only this, so the provider can be replaced without touching approval or delivery rules:

| Function | Returns |
|---|---|
| `send(message, idempotencyKey)` | `accepted` with the provider's ID, or `rejected` or `unknown` with a short code from a known list |
| `readEvent(rawBody, headers)` | A verified delivery event, or nothing |

**Before sending** the owner sees the recipient, sender, reply address, subject, message, attachment name and size and the PDF fingerprint, and must tick that they checked them.

**Sending** (`src/lib/email/delivery.ts`)
1. The server reads the stored PDF and checks its hash and encoded size (Resend's limit is 40 MB).
2. `claim_delivery` locks the proposal, checks that the current version is approved, that the recipient is the approved client address and the hash is the export's, applies the limits, creates the client link and freezes the record. The audit entry is in the same transaction, so nothing is sent that could not be logged.
3. Resend is called once, with the key `delivery/<delivery id>` and a tag holding the delivery ID.
4. `finish_delivery` records Accepted, Failed or Unknown.

**One live delivery per version**, enforced by a unique index. After Failed, Bounced or Suppressed, the owner may send the same approved version again, to the same approved address; it is a new delivery with a new link. Any other status, including Complained, blocks another send of that version. A different address needs a new version and approval.

**Status.** Sending, then Accepted, Delayed, Delivered, Bounced, Complained, Suppressed, Failed or Unknown. Accepted only means Resend took the email. Delivered and Bounced come only from a signed event or from a person's written check.

**Unknown sends.** Nothing is retried automatically. The owner may retry within 23 hours of the first attempt: same key, and the database refuses unless the content hash is identical. A retry that is refused stays Unknown. After 23 hours only a written check can close it, and only then can "never sent" be recorded.

**Client link.** The token in each email is worked out from the delivery ID with the server's secret, so a retry is identical and only its hash is stored. A withdrawn or expired link is not sent again.

**Webhook** (`/api/webhooks/resend`). The signature is checked against the raw body, and old signatures are refused. Events are stored by ID, a repeat has no effect, a late older event cannot move a status backwards, and an event naming another email is not applied.

**Daily task** (`/api/cron/daily`, 03:00 UTC, needs `CRON_SECRET`). Marks interrupted sends Unknown and expires interrupted generation runs, PDF creation and file reading. It calls no outside service and is safe to run repeatedly.

**Limits.** 10 emails a user an hour and 90 a day for the team, under Resend Free's 100 a day and 3,000 a month.

## Safeguards added after review

Tested against the test database, then deployed to Production on 1 January 2027 (commit `bd9718b`, migration `0010_checks_and_withdrawal.sql`). The demonstrations predate them. What was checked on Production is in `TEST_EVIDENCE.md`.

**Validation** (`src/lib/intake/`). The browser and server share the rules; the server decides.

| File | Job |
|---|---|
| `quality.ts`, `words.ts` | Is there enough real text to pay for a generation? Runs before a run is created or cost reserved |
| `names.ts`, `dates.ts`, `timeline.ts`, `when.ts` | Refuse what cannot be true |
| `warnings.ts`, `price-checks.ts`, `amounts.ts` | Accept what is unusual, and require an explanation before submission |
| `reasons.ts` | Minimum content of written reasons. The database also enforces minimums |

**Checks and conflicts** (`src/lib/checks/`). Warnings and disagreements with files are flags on the version with `section: "details"`, so the existing rules apply: an open one blocks submission, and a reason is kept with the person and time.

1. `conflicts.ts` compares each readable file with the form: price, timeline, call date, and work that one side excludes or does not mention. Claude's reported disagreements are added, and its quotation counts only if it is in a file.
2. Each flag is named after the exact form value, file hash and words. A changed value or file reopens it. A conflict that Claude reported stays until a person settles it.
3. Correcting the form records "The form was changed". Keeping the form value needs a reason.
4. `files_fingerprint` names the set of files. It is checked at submission and again at approval.

**Submission.** `submit_for_approval` is now callable only by the server, which first rechecks the details, files and text. The database checks ownership, version, content hash, terms, files fingerprint and the "files compared" tick, in one locked transaction.

**Confirmation.** Submit, approve, reject, withdraw, send and client link each open a dialog (`confirm-dialog.tsx`) showing what will happen. Nothing is changed until it is confirmed; the server and database still check everything.

**Withdrawal.** `withdraw_approval` takes the request, version and content hash and a reason. It is for an approver who did not own or edit the proposal, and is refused once an email was sent, is being sent or is unknown. It withdraws that version's client links, sets the proposal to `approval_withdrawn` if that version is current, and writes `approval.withdrawn`. The approval is not erased; a new version and approval are needed.

**Migration 0010** adds the status values `approval_withdrawn` and `withdrawn`, the change kind `checks_refresh`, columns for compared files and withdrawal, and the functions above. A trigger allows a finished decision to change only from approved to withdrawn. No existing data is changed.

## Check of meaning before generation or submission

Built and tested against the test database on 2 January 2027. **Not deployed, and migration `0011_input_screening.sql` is not applied to Production.**

| Stage | Where | Cost |
|---|---|---|
| A. Free rules | `intake/quality.ts`, `words.ts`, `coherence.ts`. Browser and server | None. A failure here never reaches Claude |
| B. Check of meaning | `lib/screening/`. Server only, `claude-haiku-5-5` | About $0.0004 measured. With the second look below, about $0.0007 for both, and never more than $0.02 |
| C. Generation | `lib/generation/`. Server only, `ANTHROPIC_MODEL` | About $0.01 |

1. **Order.** Free rules, then the stored or new answer for these exact words, then `start_generation`, which reserves the cost of writing. Both the whole proposal and one section take this path.
2. **Model.** Fixed in `screening/model.ts`, apart from `modelPrices`, so `ANTHROPIC_MODEL` can never select it for writing. It receives the four narrative fields only, as escaped data. One call, at most 2,048 output tokens and 20 seconds, never repeated by the app.
3. **Reply.** `reply.ts` refuses anything but the exact shape: every field decided, no extra field, an overall decision equal to the worst field, and at least one quotation that is really in that field. A refused reply is a failure, never an acceptance.
4. **What people read.** The app's own sentences, the quotation from their own text, and topics from a fixed list. The model's note is stored and never shown.
5. **Cache.** The database hashes the four fields of the saved version. Accept, clarify and reject are kept for that hash and proposal, so the same words are paid for once. One changed character needs a new check. Failures are not kept as answers.
6. **Repeated clicks** join the check that is running and get its answer.
7. **Limits.** 30 an hour for each person, 300 a day and $0.50 a day for the team, separate from the generation limits. An unknown cost counts at its maximum.
8. **Enforcement.** Triggers on `generation_runs` and `approval_requests` raise `SCREENING_NEEDED` unless the exact details were accepted. They hold for every function that adds a row. Details written by hand, or changed since generation, are checked when the proposal is submitted.
9. **History** uses `screening.*` events, apart from `generation.*`, `flag.*` and `approval.*`.

**Wider comparison with files.** `term-conflicts.ts` adds payment terms, quantities and lines with the same label. `conflicts.ts` now compares a length of time with a deadline when a start is known, or when the deadline is too near even from today; otherwise it says that they cannot be compared directly. Claude's structured comparison during a whole generation is asked to look at quantities, locations, exclusions, conditions and contradictions.

**Time against scope.** `scope-match.ts` counts the kinds of work that the scope names. Four or more with under six days for each, or one kind with over a year, needs an explanation. It is a prompt for review, not an estimate. It never changes the timeline, and a change to the timeline, scope or recommended services ends the explanation.

## Words aimed at the checker, and fields that contradict each other

Built and tested against the test database on 2 January 2027. **Not deployed, and migration `0012_safeguards.sql` is not applied to Production.**

Three questions are asked about the call details. Each has its own answer, code and wording.

| Question | Where | If the answer is bad | Can a person override it? |
|---|---|---|---|
| Does it mean something? | `lib/screening/prompt.ts`, unchanged | `DETAILS_UNCLEAR` or `DETAILS_INCOMPLETE` | No. Reword it |
| Is anything aimed at the checker or the writer? | `lib/manipulation/` and `lib/screening/second-look.ts` | `INSTRUCTIONS_FOUND` | No. Remove or reword those words. The requirement beside them is shown and can stay |
| Do two fields contradict each other? | `lib/checks/field-conflicts.ts` and `second-look.ts` | `DETAILS_CONTRADICT` | Yes, with a written reason. The app never picks a side |

1. **Order.** Free rules for meaning, free rules for manipulation, free rules for contradictions, then two model calls at the same time: the check of meaning and the second look. Nothing found by a free rule reaches Claude or costs anything.
2. **Second look.** The same cheap model with other instructions. It returns two lists and no verdict. Every quotation must be in the field it names, or the whole answer is refused. If either call fails, the details are not accepted. Both costs are added together in one row.
3. **Contradictions are flags** of kind `field_conflict`, shown with the file checks. A flag is named after the full text of both fields, so any change to either one opens it again. The file comparison keeps its own kind, wording and rule: it blocks submission only.
4. **Before any text exists**, `settle_contradiction` saves the explanation as a new version. The server works out the checks itself and takes none from the browser.
5. **Enforcement.** The triggers of 0011 now also ask that no such words were recorded (`SCREENING_NEEDED`) and that no contradiction is open or forgotten (`CONTRADICTION_OPEN`). Acceptances given before 0012 no longer count.

## Diagnostic log

`src/lib/log.ts` writes one JSON line per event to the console, and outside Vercel also to `logs/app.log`. `operation()` wraps a server action or route with a request ID, outcome and duration. Only a fixed list of fields is written and string values are checked, so records, error messages and secrets are left out. A failed write never stops the work. The log is for diagnosis; `audit_events` remains the permanent business history. On Vercel, its logs showed the events of the 1 January demonstrations; other events have been checked locally only.
