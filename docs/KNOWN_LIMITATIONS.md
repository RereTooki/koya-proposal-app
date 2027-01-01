# Known limitations

Position on 1 January 2027. `TEST_EVIDENCE.md` has the detail behind each statement.

## The safeguards are live, but only partly verified there

The input check, file comparison, timeline and price warnings, confirmation dialogs and approval withdrawal are deployed to Production (commit `bd9718b`, migration `0010`). Their detailed testing was done against the test database with stand-ins.

- The demonstrations and the sample proposal were made before these safeguards.
- One real generation was made on Production. A person found two unrequested wording additions, about entering phone and WhatsApp orders and about a later formal agreement. The automatic checks did not flag them.
- That proposal is unsubmitted (Needs clarification): price and timeline are unconfirmed, so submission was correctly blocked.
- Refusal of poor input was not re-checked on Production. Nor were file comparison or approval withdrawal.
- One successful generation does not establish that all possible replies will be accurate.

## What has been tested live, and what has not

| Area | Seen with the real service | Only simulated or automated |
|---|---|---|
| Email | One send from a local copy and three from the deployed app, including Resend's `delivered@resend.dev` and `bounced@resend.dev` test addresses | Refusals, lost replies, retries, quota limits |
| Webhooks | `sent`, `delivered` and `bounced` on the deployed app | Delayed, failed, complained, suppressed, repeated, out-of-order and forged events |
| PDF and files on Vercel | One supporting file read and PDFs made on the deployed app | PDF, storage and file failures; the other file types and limits |
| Claude | A small number of real runs, including one with supporting files, and one after the release of the safeguards (no files) | Timeouts, rate limits, refusals, malformed replies, spending limits |
| Client links | Opened and withdrawn on a local copy, a Preview and Production | Expiry, which was tested by moving the date in a test database |
| Daily task | Run by hand through Vercel on 31 December; a successful call recorded on 1 January at 03:48:50 UTC | Whether the timer or a manual Run started that call, so an unattended run is not proven |
| Diagnostic log | Start-up and the events of the 1 January demonstrations, in Vercel's logs | Events that did not happen that day, checked on a local run only |

## Email

- The sending-only key cannot look an email up, so unclear sends are settled by an event, a safe retry, or a person.
- A bounced address cannot be corrected without a new version and approval. After a failed, bounced or suppressed send, the same version may be sent again to the same address.
- A send that failed leaves its unused client link listed; it can be withdrawn.
- The sending subdomain receives no mail. Replies go to the salesperson's sign-in address or the configured reply address, which the client sees.

## Client links

- Anyone who has a link can open it until it expires (30 days) or is withdrawn.
- A link keeps showing the approved version it was made for, even after the proposal is edited, until withdrawn.
- Reloading the page asks the reader to open the link from the email again, because the token is cleared from the address bar. The page needs JavaScript.
- Some phones do not show a PDF inside a page; Download PDF is there for them. Not tried on a real phone.
- Tokens were recorded in Vercel's request logs until the fix of 31 December 2026 (F51). The links made before it have been withdrawn, so a token in an old log no longer opens anything.

## Content

- Claude's wording must be read by a person. Checks find patterns; they do not prove that a statement is true.
- Real Claude ignored a planted instruction and noticed a conflict between files in single runs; this does not show it always will.
- A reported disagreement calls the files doc1 and doc2 in its wording; the heading gives the filenames.
- An unverified quotation is flagged but does not block submission.
- No text recognition for scanned documents.

## Check on call details before generating

Added on 1 January after the Production demonstrations. It is live. Its refusals were tested in the test environment and not re-checked on Production.

- It is a quality gate, not proof of meaning. It counts words and looks for repetition and keyboard mashing. Real words in a senseless order, or invented words that look real, still pass and would be paid for.
- It can refuse genuine text: needs under 5 words ("Orders are missed."), a two-word scope ("Booking portal"), or several unusual strings together. The message says what to add. The draft is kept.
- Only common English filler words are discounted. Other languages are never checked against a dictionary, so filler in them counts as useful.
- A file needs at least one real word. A file of numbers alone is marked as not read, and an optional field holding only "-" must be cleared or filled.
- The rule is in the application's server code, not in the database. The database itself still refuses only blanks, and only the server's secret key can reach that function.
- The spending and hourly limits remain the last protection.

## File comparison and other safeguards

- Conflict detection is not meaning. The rules compare values that sit beside words such as "budget" or "deadline", and a fixed list of kinds of work. Differences worded another way are missed, and a sentence can be flagged wrongly. Claude's report may catch more, but it can be wrong or silent.
- A timeline given as a length is not compared with a date in a file.
- The same disagreement can appear twice, once from the rules and once from Claude.
- Patterns cannot prove that names, prices or explanations are true. A person can write a plausible reason for a real mistake, so the approver must read them.
- The email typing-mistake list covers a few common domains only.
- Proposals saved before these rules may need **Update the checks** before submission.
- Withdrawal is impossible once an email was sent or its outcome is unknown, and a link or PDF already opened cannot be taken back. A withdrawn version needs a new version.
- The new instructions to Claude and the new reply format have had one real run, with no supporting file, so a disagreement reported by real Claude has not been seen.

## Accounts and operation

- Accounts are created by an administrator. There is no screen for changing or resetting a password.
- An approver can see every submitted proposal.
- No sign-in throttling beyond Supabase's own.
- The daily task runs once a day.
- Free Supabase projects pause after a period without activity, and have no automatic backups. Restoring the app's own backup has not been tested.
- Accessibility was checked automatically (WCAG 2 A and AA rules) on the main pages; no screen reader or keyboard-only session was done by a person.
- Submitting one form twice makes one proposal, but nothing warns that another proposal already exists for the same client.

## Diagnostic log

- A local run writes `logs/app.log`. Vercel has no log file: the lines go to its console logs.
- The log file is not rotated. On Vercel the free plan keeps log lines only briefly, and nothing alerts anyone to a failure.
- It records IDs and codes, not names or text, so finding the client behind a line needs the database.

## Tests and local setup

- The earlier release's last complete browser run had 105 passed, 3 failed and 2 left out (F54). The current code had one complete run with 116 passed and 0 failed, after the time limits were raised; the suite is still sensitive to a slow computer or network. The 125 acceptance rows are a separate record.
- The full 244 database tests were not rerun after the final edits; the one affected file was (10 of 10).
- The README's setup steps have not been followed from start to finish against a brand-new Supabase project.
