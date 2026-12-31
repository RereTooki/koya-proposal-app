# Koya Talent proposal application

**Purpose.** Turns discovery-call notes into a client proposal. AI prepares it, the salesperson owns it, a different person approves it, and only then can it reach the client.

**Journey**
1. A salesperson records the call details and may add up to five files (PDF, Word, text, Markdown).
2. Claude writes the introduction, solution, deliverables and next steps. The app itself writes price and timeline from the recorded values.
3. The salesperson edits or regenerates single sections, confirms price and timeline, and submits.
4. An approver approves or rejects with a comment. Changing anything afterwards needs a new approval.
5. The approved version becomes a PDF, which can be downloaded, shared by an expiring link, or emailed.
6. Every step is recorded in the proposal's history.

**Built with.** Next.js and TypeScript on Vercel; Supabase for sign-in, database and private files; the Claude API (`claude-sonnet-5-6`); Resend for email from `mail.reretooki.com`.

**Safeguards**
- Rules that matter are enforced in the database, not only on screen.
- Accounts are invite-only. People see only what their role allows.
- Text from notes and files is treated as data. Claude's replies are checked for unrecorded prices, dates and promises.
- Only the current approved version can be sent, once. The PDF is checked by its fingerprint.
- "Accepted" by the email service is never shown as "Delivered". An unclear outcome is never resent automatically.
- Secrets stay on the server.

**When something fails.** Each failure says what was saved and what to do. Generation and PDF creation can be retried. A refused email shows the reason. An unknown send can be retried safely for 23 hours, then a person records what the email service shows.

**Limits and cost.** 10 generations a person an hour, 100 and $5 a day; 10 emails a person an hour, 90 a day. A proposal costs about $0.01 to generate. All other services are on free plans.

**Proof and limits.** See `TEST_EVIDENCE.md` and `KNOWN_LIMITATIONS.md`. Setup is in `SETUP.md`, the design in `ARCHITECTURE.md`.
