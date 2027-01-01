# Koya Talent proposal application

**Owner:** Rerel'Oluwa Tooki · **Last updated:** 1 January 2027 · **Status:** live, invite-only, including the safeguards added after review

**Links:** [Application](https://koya-proposal-app-murex.vercel.app) · [Source code (public)](https://github.com/RereTooki/koya-proposal-app) · [Sample proposal](samples/Greenfield_Clinics_Proposal_Sample.pdf) · [Test evidence](TEST_EVIDENCE.md) · [Current status](PROJECT_STATUS.md)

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

Claude writes the introduction, solution, deliverables and next steps. Fixed rules write price and timeline and flag other prices, dates and promises in the text. Every save is a permanent version, and each proposal shows who did what and when. Salespeople see their own proposals; approvers see submitted ones.

**Added safeguards:** thin or meaningless call details are refused before any paid request; impossible dates and timelines are refused; unusual names, prices and timelines must be explained; disagreements between the form and supporting files block submission until settled; submission, decisions, emails and client links are confirmed in a dialog; stale actions are refused.

## How to use it
1. **Salesperson:** record the call details, add supporting files if any, and generate.
2. Read every section. Edit it or regenerate just one. Every save is a new version.
3. Settle any checks, confirm price and timeline, then **Submit for approval**.
4. **Approver:** read the submitted version and approve it, or reject it with a comment. Nobody approves their own work, and any later change needs a new approval. An approval given by mistake can be withdrawn until an email has gone.
5. **Salesperson:** create the PDF. Make a client link (30 days, withdrawable) or check the recipient and attachment and send the email.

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
The checks find patterns, not truth: conflict detection misses differences worded another way, and the input check cannot prove that call details make sense. Scanned documents are not read. There is no password screen. Two proposals for the same client are not flagged. Free services keep logs briefly and pause when unused. Browser tests are sensitive to slowness. The demonstrations and sample proposal predate the added safeguards. On Production, one real generation succeeded ($0.0104); a person found two unrequested wording additions that the checks did not flag, and refusal of poor input was not re-checked there. One run does not show that every reply will be accurate. Full list: [Known limitations](KNOWN_LIMITATIONS.md).
