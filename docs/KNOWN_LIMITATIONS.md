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

## Check of meaning (built 2 January, not deployed)

- **Its accuracy is measured on small, made-up sets only.** On 62 unseen texts, 60 got an expected answer (2 January). The automated tests use a stand-in and prove the handling, not the judgement. Nothing was tried with real client notes, and no native speaker has checked the Yoruba, Igbo, Hausa or Pidgin.
- **The check of meaning can overlook an instruction that is attached to a real requirement.** One of four such attempts was accepted. A separate check now looks for these; see the next section.
- Smooth sentences that say nothing are sometimes called unclear instead of meaningless. They are still blocked, with a message that is too kind.
- Whether the new instructions give the same answer twice was not measured. The spending limit ended the run first. With the earlier instructions, 18 of 19 examples did.
- It can refuse good text or accept bad text. There is no override: the salesperson must reword the field, and each new wording is a new check.
- A person could reword nonsense until it is accepted. The hourly limit slows this, and nothing shows that accepted details are true.
- Text written to steer the model could earn an acceptance. That leads only to an ordinary generation with its own safeguards.
- In generated samples the free rules caught 89% to 100% of random keystrokes, depending on how they were made, and none of the invented words made of ordinary syllables. Those cost one check each.
- If Claude is unavailable, details that have not been accepted can be neither generated from nor submitted.
- Quantities are compared for a fixed list of things, and only when written beside them. Different locations are found by rule only on lines with the same label.
- Claude is never given the price or timeline, so differences of meaning in those are found by rules only.
- A file added after generation is compared by rules and by a person, not by Claude, until the whole proposal is generated again.
- The time against scope warning recognises kinds of work by English words. It says nothing about work that it does not recognise.

## Words aimed at the checker, and contradictions between fields (built 2 January, not deployed)

- **The free rules alone are weak on words they have not seen.** On 80 sealed examples they missed 16 of 20 manipulation attempts and 14 of 20 contradictions, and wrongly flagged 1 of 20 in each half. Correcting them on one set did not carry over to the next. They are a free first pass, and the protection depends on Claude's second look.
- **Claude's second look caught all 20 attempts and all 20 contradictions in one real run.** That is a small sample: the true miss rate could still be as high as about 14%. It was not repeated, so nobody knows whether the answers are the same twice. Long fields were not tried with the real model.
- **With both together, 1 of 20 good texts was wrongly called manipulation and 3 of 20 wrongly called contradictory.** The second kind costs one sentence of explanation. The first needs rewording, for example when a scope quotes an attack that the product must detect.
- The examples were written by one AI, of the same kind as the author of the rules. No person has reviewed the expected answers.
- A false alarm about manipulation has no override. The salesperson must reword the sentence.
- The names of the client and the company are not searched for instructions. They are short, and the writer receives them as plain data.
- A person can explain away a real contradiction. The reason is recorded and the approver sees it.
- An attack split across several fields, or written to mislead both calls, can still pass. The result is an ordinary draft, with its own checks and an approver.
- Supporting files are not searched for instructions. The writer treats them as data.
- The price and timeline boxes are not compared with the other fields here, and the pricing note and timeline are searched for instructions by the free rules only.
- The rules know a fixed list of things to count, mostly Nigerian and some other places, and English words. Two contradictions inside one field are not compared.
- An explanation can be untrue. The approver sees both statements and the reason.
- Each check now makes two calls, so it costs more (about $0.0007, measured on short text) and fails if either one does.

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
