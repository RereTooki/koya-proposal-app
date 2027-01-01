# Demo video script (5 to 8 minutes, aim for 7)

Not yet recorded. Check your recorder's time limit first. Record on <https://koya-proposal-app-murex.vercel.app>. Production records are permanent, so use fictional companies only.

## Prepare before recording
- Salesperson in one window, approver in a separate private window, both signed in before recording starts, so no password or sign-in address is on screen.
- **Proposal A, to reject.** For example "Harbourline Foods Ltd". Add a small text file with one memorable requirement. Generate. Confirm price and timeline. Do not submit yet.
- **Proposal B, to approve and send.** For example "Greenfield Clinics Ltd", with client email `delivered@resend.dev`. Generate, confirm and submit.
- `delivered@resend.dev` is Resend's test address: no real person receives it. A version is emailed once, so do not send B while rehearsing.
- Have B's version history and [TEST_EVIDENCE.md](TEST_EVIDENCE.md) ready.

## Hide before recording
- Turn on Do Not Disturb on the computer and phone.
- Close email, password manager, Vercel, Supabase, Resend and any `.env` file.
- Blur the **Replies to** line in the email preview if it shows your own address.
- Do not open the older "Deployment check" proposals; one shows a personal address.

## Script
| Time | Show | Say |
|---|---|---|
| 0:00 | Sign-in page or dashboard | "I'm Rerel'Oluwa Tooki. This is Koya Talent's proposal app." |
| 0:15 | Dashboard | "Writing proposals after calls is slow, and a wrong price or promise can reach a client. Here AI drafts, the salesperson owns it, and another person approves before anything is sent." |
| 0:40 | A: call details and file | "These are the call notes. The file is background, never instructions." |
| 1:05 | Generated sections and the quoted source | "Claude writes the prose. Price and timeline come exactly from what was recorded." |
| 1:35 | Edit a sentence, then regenerate one section | "I can change one section and the rest stays as it was." |
| 2:10 | **Edge case:** in Next Steps, type "We guarantee delivery in two weeks." and save | "Nobody recorded that promise. It is flagged and submission is blocked." |
| 2:40 | Remove the sentence, save, submit A | "Once fixed, it can be submitted." |
| 3:00 | Approver: open A, reject with a comment | "A rejection needs a reason." |
| 3:25 | Salesperson: A's comment | "The salesperson sees what to fix." |
| 3:40 | Approver: open B, approve | "Approval covers this exact version. Nobody can approve their own." |
| 4:05 | Salesperson: create B's PDF and open it | "This is what the client gets." |
| 4:30 | Email preview, tick the box, send | "I check who receives it and what is attached. This is a test address." |
| 5:00 | Reload until the status shows Delivered | "Accepted means the service took it. Delivered appears only when it reports delivery." |
| 5:25 | B's history (the audit trail), then its version history | "Who did what and when, and every earlier version." |
| 5:55 | If time: create a client link, open it, withdraw it, paste it into a new tab | "I can stop access at once." |
| 6:30 | TEST_EVIDENCE.md | "One trade-off: I chose a mid-sized model, Sonnet, and keep prices in code. It costs more than the smallest model, about a cent a proposal, which I accepted for dependable writing; I did not benchmark the others. One limit: the checks find patterns, so a person must still read every proposal." |
| 7:00 | End | "Thank you." |

Say "Delivered" only if it is on screen. If the report is slow, say it shows Accepted and point to the delivery already recorded in the test evidence (T59). Paste a withdrawn link into a new tab: reloading only asks for the link again. Withdraw any link shown before sharing the video.
