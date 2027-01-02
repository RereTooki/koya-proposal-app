# Threat model

What could go wrong, what stops it, and what remains. Test IDs refer to `TEST_EVIDENCE.md`.

| Threat | What stops it | What remains |
|---|---|---|
| Unapproved or changed text reaches a client | Database functions accept only the current approved version; content and PDF hashes are rechecked (T05, T45, T53) | A client link stays open after a later edit until withdrawn |
| Someone approves their own work | Database constraint and function (T40) | One person holding both kinds of account |
| Reading or changing another person's proposal by guessing its ID | Row-level security; every server function checks the owner (T41 to T43, T48) | None known |
| Calling database functions from the browser | Execute rights granted to the server key only (T48, delivery role tests) | A leaked server key bypasses row security |
| Duplicate or repeated sending | One live delivery per version, idempotency key, no automatic retry (T56, T57) | After Resend's 24 hours a person's judgement is relied on |
| Forged delivery reports | Signed webhooks, old signatures refused, repeats ignored (T97, T98) | Whoever holds the webhook secret |
| Forged call to the daily task | Secret compared in constant time; the task only tidies (T81) | |
| Stolen client link | 256-bit token, 30-day expiry, withdrawal (T60); the token is never in a request address, so hosting logs do not hold it (T95) | Anyone who is forwarded the email can open it |
| Secrets in browser code or logs | Server-only modules; codes are logged, not provider messages (T95, T75) | |
| Instructions hidden in notes or files steering Claude | Text is data; schema, price and promise checks; a person reviews. Built, not deployed: call details with words aimed at the checker stop before generation | Caught 20 of 20 unseen attempts, in one small test. The free rules alone caught 4. Files are not searched. Claude's wording still needs reading |
| Script or markup in any text | Shown as text only, in pages and email (T70) | |
| Running up cost or quota | 10 generations a user an hour, 100 a day, $5 a day; 10 emails a user an hour, 90 a day | Public routes rely on Vercel's own protection |
| Secrets or personal data exposed by the public repository | No secret is committed; ignored `.env` files; history searched for the real secret values on 1 January | Commit author details and the course brief are public by the owner's decision |
| Private data in the diagnostic log | Only a fixed list of fields is written, and values are checked (T95 unit tests in `tests/unit/log.test.ts`) | A new field must be added with the same care |
| Altering history | Triggers refuse changes to versions, decisions, events and audit rows (T48, T61) | The database owner can switch triggers off |
| Meaningless input running up cost | Input check before a run or cost is reserved. Built, not deployed: a cheap check of meaning, enforced by the database | In Production, plausible nonsense still passes. With the new check, the model can still judge wrongly |
| A proposal contradicting a supporting file | File comparison, Claude's report, a blocking flag and a "files compared" tick | Differences worded another way are missed |
| Call details that contradict each other | Built, not deployed: both statements are shown, and generation and submission wait for a correction or a written reason | Caught 20 of 20 unseen contradictions, in one small test. A person can explain away a real one, so the approver reads the reason |
| A very long field that keeps the server busy | Field limits; the slowest shape tried takes about a quarter of a second (F73) | Shapes that were not tried |
| Approving or sending by accident | Confirmation dialogs; approval withdrawal before any email | A sent email or a copy already opened cannot be recalled |
