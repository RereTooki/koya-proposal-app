# Koya Talent proposal application

**Owner:** Rerel'Oluwa Tooki · **Last updated:** 1 January 2027 · **Status:** live, invite-only, including the safeguards added after review

**Links:** [Application](https://koya-proposal-app-murex.vercel.app) · [Source code (public)](https://github.com/RereTooki/koya-proposal-app) · [Sample proposal](https://github.com/RereTooki/koya-proposal-app/blob/main/docs/samples/Greenfield_Clinics_Proposal_Sample.pdf) · [Test evidence](https://github.com/RereTooki/koya-proposal-app/blob/main/docs/TEST_EVIDENCE.md) · [Current status](https://github.com/RereTooki/koya-proposal-app/blob/main/docs/PROJECT_STATUS.md)

## Purpose
**For** Koya Talent's salespeople and the people who approve their work.
**Problem:** proposals written by hand after calls are slow and uneven, and a wrong price or an unapproved promise can reach a client.
**Result:** a draft in seconds that a salesperson owns and a second person approves before the client sees it.

## Success criteria
| Measure | Target |
|---|---|
| Price and timeline | Exactly as recorded, or "To be confirmed". Never invented |
| Approval | Nothing reaches a client without approval of that exact version by someone else |
| Delivery | One live email per approved version; "Delivered" only when the email service reports it |
| Failures | The screen says what was saved and what to do next |

## How it works
Call notes → AI draft → salesperson edits → approver decides → PDF → email or link → history

Three things are kept apart. **Claude writes wording.** **Fixed rules in the application** write the money and dates and check the text. **People decide** what is true, what is approved and what is sent.

1. **Intake and validation.** The salesperson records the client, the call date, needs, scope, goals, suggested services, timeline and price. A draft can be saved with only the client and company names; more is needed to generate and to submit. The server checks the fields before anything is paid for.
2. **Supporting files.** Up to five PDF, Word, text or Markdown files (4 MB each, 60,000 characters of text in total). The app extracts the text; a file it cannot read is marked and not used. Claude gets the text as background, never as instructions, and the proposal page lists sources with the filename and quoted words. A quotation that cannot be found in the file is flagged.
3. **Claude's part.** Claude writes the Introduction, Proposed Solution, Deliverables and Next Steps, and can report a disagreement it notices in the files. It does not write the price or the timeline, approve anything or send anything.
4. **Price and timeline.** The application copies them from the call details, or shows "To be confirmed". The salesperson confirms each one, and changing a value removes its confirmation.
5. **Checks.** Rules flag unrecorded prices, dates and promises, compare the files with the form, and question unusual prices and timelines. An open blocking item stops submission until it is corrected or explained.
6. **Editing and versions.** The salesperson can edit any written section, regenerate just one, or restore an earlier version. Every save is a new permanent version.
7. **Submission and approval.** One exact version is submitted. A different person approves it or rejects it with a comment.
8. **Delivery and history.** The approved version becomes a PDF that is kept. It can be emailed or shared by a client link. Each proposal records who did what and when.

Salespeople see their own proposals; approvers see submitted ones.

## How to use it
**Salesperson**

1. Sign in and choose **New proposal**. Record what was agreed on the call; leave unknown values blank rather than guessing. Save the draft.
2. Add supporting files if there are any, then **Generate proposal**.
3. Read every section and its sources. Edit text or regenerate one section where it is wrong or says something that was not asked for.
4. Work through the checks: correct the form, or keep the value and give a real reason. If the app asks, use **Update the checks**.
5. Confirm the price and the timeline.
6. Choose **Submit for approval**. Tick the commercial terms, tick that you compared any files with the form, read the summary and confirm. Changing the proposal later withdraws the submission.

**Approver**

1. Open a submitted proposal. Read exactly that version, its price and timeline, its sources, and the summary of explanations, settled disagreements and unusual commitments.
2. **Approve** it, or **reject** it with a comment saying what to change. A dialog shows what is being decided and starts on Cancel. Nobody approves their own work.
3. A rejected proposal goes back to the salesperson, who corrects it and submits the new version. An approval given by mistake can be withdrawn, with a reason, until an email may have gone.

**After approval (salesperson)**

1. Create the PDF and check it.
2. Either make a client link (30 days, can be withdrawn; anyone who has it can open it) or send the email. Before sending, check the recipient and attachment in the dialog.
3. Watch the delivery status and History. Making a PDF or a link sends nothing.

## Safety improvements added after review
The instructor specifically asked what happens with meaningless input, with a file that contradicts the form, with a price or timeline that makes no business sense, and when a button is pressed by accident. These safeguards were added on 1 January 2027 in response, and deployed to Production on commit `bd9718b` with database migration 0010.

| Safeguard | What it does |
|---|---|
| Input quality before any paid Claude request | Missing, very short, repetitive or mashed needs and scope are refused (at least 5 and 3 words) before a run, cost or Claude call |
| Names, fields, dates and values | Placeholder or symbol-only names, impossible dates and contradictory price fields are refused |
| Files against the form | Price, timeline, call date and scope are compared. Both values, the filename and the words are shown; submission waits for a correction or a written reason |
| Timeline sanity | Zero, negative and reversed lengths, dates that do not exist and a finish before its start are refused. Very short, very long, past or unclear timelines must be explained |
| Price and pricing note | Very low, near-maximum or placeholder-looking amounts, very wide ranges, and a note naming another amount or saying "free" must be explained. A price is never refused for being unusual |
| Confirmation | Submission, approval, rejection, email and client-link creation each show a dialog first |
| Approval withdrawal | Approver only, with a reason, and not once an email may have gone. That version's links stop working; the approval and withdrawal stay in the history |
| Stale and duplicate actions | A decision names one version and its content, checked again by the database. Files changed after submission stop approval. Repeated sends are limited to one live delivery |
| Records | Explanations, conflict resolutions, files compared and withdrawals are kept with the person and time |

**How far this was verified.** The safeguards were extensively tested in the test environment. Production verification was narrower, and not every safeguard was individually tried there. One real Production generation succeeded ($0.0104); reading it found two unrequested additions, about phone and WhatsApp order entry and a future formal agreement, which the automatic checks missed. Refusal of poor input was not re-verified on Production. The demonstrations and sample PDF predate these safeguards. A person still has to read every proposal.

## Delivery status and what to do
| Status | Meaning | Do |
|---|---|---|
| Accepted | The email service took it | Wait |
| Delivered | It reported delivery | Nothing |
| Failed, Bounced or Suppressed | It did not arrive | Fix the cause. Send the same version again to the same address, or approve a new version to change the address |
| Unknown | No clear answer | Do not send another way. Retry within 23 hours, or record what Resend shows |

## When something goes wrong
| Problem | Do |
|---|---|
| Generate is disabled | Add detail to the fields listed: needs in at least 5 words, scope in at least 3 |
| A file disagrees with the form | Correct the form, or keep it and say why |
| Generation fails | Nothing is lost. Try again; a limit message says when |
| Submit is disabled | Complete the listed items, confirm terms, and fix or explain flagged statements |
| PDF fails | The approval is kept. Try again |
| Anything else | An administrator reads the logs: `logs/app.log` for a local run, Vercel's logs for the live app |

## Assumptions
A person reads every proposal. A different person approves it. Accounts are created by an administrator. Delivery was tested with Resend's test addresses. Volumes stay within free plans (10 generations and 10 emails a person an hour).

## Limitations
The checks find patterns, not truth: conflict detection misses differences worded another way, and the input check cannot prove that call details make sense. Scanned documents are not read. There is no password screen. Two proposals for the same client are not flagged. Free services keep logs briefly and pause when unused. Browser tests are sensitive to slowness. The added safeguards were only partly verified on Production (see above). Full list: [Known limitations](https://github.com/RereTooki/koya-proposal-app/blob/main/docs/KNOWN_LIMITATIONS.md).
