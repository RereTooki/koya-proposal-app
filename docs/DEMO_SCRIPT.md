# Demo video script (about 6 minutes, 8 at most)

Not yet recorded. This walks through the two finished demonstrations, so it changes nothing on <https://koya-proposal-app-murex.vercel.app>.

**What is live and what is not.** This script shows only the release on Production, which is what the demonstrations used. Newer safeguards (input quality, file conflicts, price and timeline warnings, confirmation dialogs, approval withdrawal) are implemented and tested but **not deployed**: do not show or describe them as part of the live app. If you mention them, use the closing line below.

## Before recording
- Turn on Do Not Disturb; silence and turn over the phone.
- Close email, password manager, chat, Vercel, Supabase, Resend and any `.env` file. Hide the bookmarks bar.
- Your salesperson account in a normal window and the approver in a private window, **both already signed in**. Never show the sign-in form filled in.
- Open tabs in advance: Greenfield (salesperson), Greenfield (approver), Harbourline (salesperson), and the sample PDF.
- Do not open the older "Deployment check" proposal, and keep the dashboard list off screen if it shows it.

**Do not press** Save, Edit, Regenerate, Generate, Confirm, Submit, Approve, Reject, Create client link or Send to client on the finished proposals. They are records now.

## Script
Say each line only when the thing is on screen.

| Time | Show | Say |
|---|---|---|
| 0:00 | Greenfield's page | "I'm Rerel'Oluwa Tooki. Koya's salespeople write proposals after client calls. It is slow, and a wrong price or an unapproved promise can reach a client." |
| 0:20 | Same | "Here AI drafts, the salesperson owns the text, and a different person approves it. Watch for a fact taken from a file, a blocked promise, a rejection and a delivery." |
| 0:40 | New proposal: type `five million` as a fixed amount, leave the names empty, Save draft, then Cancel | "Bad input is refused with a reason, and nothing is saved." |
| 1:10 | Greenfield: Call details and Supporting files | "These are the call notes, and a note from the clinic. The file is background, never instructions." |
| 1:35 | Proposal text, the quiet waiting area, then Sources from supporting files | "Claude wrote the prose. This requirement came only from the file, and here are the quoted words." |
| 2:05 | Price and timeline | "These are copied from what was recorded, not written by AI, and a person confirmed them." |
| 2:25 | Version history: open the version with the guarantee sentence | "I tried adding a delivery guarantee nobody recorded. It was flagged and submission was blocked. Every version is kept." |
| 3:05 | Approver window: Greenfield, the approval | "A different person approved this exact version. Nobody can approve their own work." |
| 3:25 | Download PDF, open it | "This is what the client received. The internal pricing note and sources are not in it." |
| 3:55 | Email to the client: Delivered | "It was sent to Resend's test address. Delivered appears only when the email service reports it." |
| 4:20 | Harbourline: red rejection box and History | "This one was rejected. The salesperson sees why, and nothing could be sent." |
| 4:55 | Greenfield's History | "Who did what, and when." |
| 5:20 | Stay | "One security lesson: client link tokens once appeared in the hosting logs. I moved them to a part of the address that browsers never send, and withdrew the old links. One limit: the checks find patterns, not truth, so a person must still read every proposal." |
| 5:50 | Stay | Optional: "After review I also built checks for weak input, conflicting files and unusual prices, and confirmations before decisions. They are tested in my test environment and not yet live." |
| 6:05 | End | "Thank you." |

If a screen does not show what a line says, skip the line. Before the rejection line, check that the comment and the driver app make sense together.

## After recording
Watch it once for email addresses, notifications and passwords.
