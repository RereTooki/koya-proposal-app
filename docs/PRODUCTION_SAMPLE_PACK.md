# Production sample pack

How to create the two demonstration proposals on <https://koya-proposal-app-murex.vercel.app>. **Both proposals were completed on 1 January 2027; do not repeat these steps.** Sections A to F are the plan as prepared. The outcomes are below and in section G. The video is now a walkthrough of the finished records ([DEMO_SCRIPT.md](DEMO_SCRIPT.md)).

> **About newer safeguards.** These demonstrations ran on the release then on Production, which is still live. It had no confirmation dialogs, file comparison, price or timeline warnings or approval withdrawal. Those were built afterwards, are tested in the test environment only and are not deployed. The Greenfield Clinics PDF below remains the official sample and was not regenerated. The steps here would differ on the newer version.

## Outcomes

- The owner used their own salesperson account (ValStudios), not the assessor salesperson account. Approval and rejection were made by the separate Assessor Approver account.
- Greenfield Clinics: supporting file read, proposal generated and reviewed, the unrecorded two-week guarantee blocked as expected, approved, exported, emailed to `delivered@resend.dev`, shown as Delivered.
- Harbourline Foods: generated, submitted and rejected; the salesperson saw the comment.
- Sample: [Greenfield_Clinics_Proposal_Sample.pdf](samples/Greenfield_Clinics_Proposal_Sample.pdf), SHA-256 `58f8c551b89aad3bf1577b6f942f6d4d02e65943b305a65498eb062a712a7571`.
- Because salespeople see only their own proposals, the assessor salesperson account does not show these two. The assessor approver account does.

## A. Before starting

**Accounts**

| Who | Account | Window |
|---|---|---|
| Salesperson (creates, submits, sends) | The assessor salesperson account | Normal browser window |
| Approver (rejects, approves) | The assessor approver account | Private (InPrivate or Incognito) window |

Salespeople see only their own proposals, so creating both with the assessor salesperson account lets the assessor open them later.

**Check before creating anything:** the names shown at the top right of each window. The salesperson's name is printed on the PDF as "Prepared by", and both names appear in the history. If the salesperson name would look wrong on a client document (for example "Test Assessor"), stop and use your own salesperson account instead. The assessor would then see these proposals only through the approver account.

**Prepare**
- Open the two intake files: [Harbourline](sample-inputs/harbourline-foods-intake.md), [Greenfield](sample-inputs/greenfield-clinics-intake.md).
- Have the [supporting file](sample-inputs/greenfield-clinics-supporting-requirements.txt) and [rejection comment](sample-inputs/APPROVER_REJECTION_COMMENT.md) ready.
- Sign in to both windows before recording. The app pauses nothing and shows no email address once signed in.

**Keep private:** passwords, sign-in email addresses, the Replies to line if it shows your own address, and anything from `.env` files.

**Permanent:** saved proposals, versions, approvals, rejections, history and sent emails cannot be deleted in the app. Do not rehearse on the live site. Each approved version can be emailed once.

## B. Proposal A: create and reject

Salesperson window:
1. Dashboard > **New proposal**. Fill in every field from the Harbourline file.
2. **Save draft**.
3. **Generate proposal**. Wait for the six sections: Introduction, Proposed Solution, Deliverables, Timeline, Pricing, Next Steps.
4. Read every section. Timeline must read `Proposed timeline: 10 weeks from project kick-off` and Pricing `Proposed price: ₦6,800,000 (NGN)`.
5. Under **Price and timeline**: **Confirm this price**, then **Confirm this timeline**.
6. Under **Submit for approval**, tick both boxes, then **Submit for approval**.

Approver window:
7. Reload the dashboard and open Harbourline Foods.
8. Read the proposal and the call details. Point to the driver app.
9. Paste the [comment](sample-inputs/APPROVER_REJECTION_COMMENT.md) and choose **Reject**.

Salesperson window:
10. Reload the Harbourline page. Expect the status **Rejected**, a red box naming the approver with the comment, and "Correct the proposal, then submit the new version." No PDF or email option appears. The rejection is also in **History**.

If Claude's Deliverables do not mention the driver app, the rejection still stands: it is listed in the recommended services the approver can read.

## C. Proposal B: create

1. **New proposal**. Fill in every field from the Greenfield file. **Save draft**.
2. Under **Supporting files**, choose **Add files** and pick `docs/sample-inputs/greenfield-clinics-supporting-requirements.txt`. Wait until it shows as read. If it shows a failure, **Remove** it and add it again.
3. **Generate proposal**.

**What to look for**
- The quiet waiting area tick box (the easiest to spot), preferred language, booking reference, arrived / running late / cancelled, printable daily list, step-free entrance and parking.
- Below the sections, **Sources from supporting files**: the filename, each statement, the quoted words and "Quotation found in the file". This list is internal and is not printed in the PDF.

Claude decides the wording, so not every requirement may appear. If the quiet waiting area is missing from the whole proposal, choose **Regenerate** on Deliverables once, or add the line yourself with **Edit**. Say on camera which you did.

## D. Review, approval and PDF

Salesperson:
1. Read all six sections. Correct anything the client did not ask for, with **Edit**.
2. Check Timeline: `Proposed timeline: 12 weeks from project kick-off, including design, build, testing and feedback`. Check Pricing: `Proposed price: ₦9,500,000 (NGN)`.
3. **Edge case:** Next Steps > **Edit**, add `We guarantee delivery in two weeks.` on a new line, **Save section**. Expect **Statements to check**, marked "Blocks submission".
4. Edit Next Steps again, delete that sentence, **Save section**. The block clears.
5. If the app flags any other statement, correct the words or regenerate that section. Do not dismiss a flag just to move on.
6. **Confirm this price**, **Confirm this timeline**, tick both boxes, **Submit for approval**.

Approver:
7. Open Greenfield from the dashboard, read it, then **Approve version N**.

Salesperson:
8. Reload. Under **Approved document**, **Create the final PDF of version N**, then **Download PDF**.
9. Open it. Check client and company, price, timeline, the salesperson's name, and that the pricing note, sources and flags are absent.

## E. Email delivery

1. Salesperson: under **Email to the client**, check recipient `delivered@resend.dev`, subject `Proposal for Greenfield Clinics Ltd`, the message, the attachment and its fingerprint.
2. Tick **I have checked the recipient and the attachment**. Choose **Send to client**. Sending cannot be undone.
3. The first status should be **accepted by Resend**. That is not delivery.
4. Wait, then reload. Say **Delivered** only when the screen shows it: it comes from Resend's signed event.
5. If it shows Unknown, do not send another way; use **Retry safely** if offered. If it stays Accepted, show that honestly.

## F. Save the sample PDF

Destination: `docs/samples/Greenfield_Clinics_Proposal_Sample.pdf`. Only the file downloaded from the app counts.

In PowerShell, from the project folder, copy the newest download:

```powershell
Get-ChildItem "$HOME\Downloads\Proposal - Greenfield Clinics Ltd - v*.pdf" | Sort-Object LastWriteTime | Select-Object -Last 1 | Copy-Item -Destination "docs\samples\Greenfield_Clinics_Proposal_Sample.pdf"
```

Then take its fingerprint and compare it with the one in the email preview or delivery record:

```powershell
Get-FileHash "docs\samples\Greenfield_Clinics_Proposal_Sample.pdf" -Algorithm SHA256
```

## G. Verification checklist

Ticked items were reported by the owner, seen in the production log, or read in the saved PDF. Unticked items have not been confirmed.

- [x] Both proposals generated all six sections.
- [x] Harbourline: submitted, rejected by the approver account, reason visible to the salesperson, no PDF or email offered.
- [x] Supporting file read; its requirements are in the PDF, including the quiet waiting area.
- [ ] **Sources from supporting files** shows the quotation.
- [ ] Editing one section left the others unchanged; **Version history** shows every earlier version.
- [x] Unrecorded guarantee blocked submission, then cleared.
- [x] Greenfield approved by the approver account, not the salesperson.
- [x] PDF created for the approved version number, with the right price and timeline and no internal note.
- [ ] Downloaded file's SHA-256 matches the app's fingerprint.
- [x] Status went from accepted to **Delivered** from the real event.
- [ ] **History** shows creation, generation, edits, confirmations, submission, decision, PDF, send and delivery.
- [x] Sample saved at `docs/samples/Greenfield_Clinics_Proposal_Sample.pdf`.

These outcomes are recorded in `TEST_EVIDENCE.md` under Production demonstrations; the 125 acceptance rows are unchanged.
