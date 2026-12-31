# Architecture

One Next.js application on Vercel. Supabase provides sign-in, the database and private file storage. Claude drafts content. Resend sends email. Sections marked *planned* are not built yet.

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
| `audit_events` | Permanent history of actions |

`approval_queue` is a view with one row per submission. It takes names and version numbers from the submitted version, and the reader's own access rules apply to it. Approvers use it instead of `proposals`, which holds the owner's latest unsent edits. A submission replaced by a newer edit shows as Superseded, so an approver knows it can no longer be decided.

*Planned:* `exports` and `client_links` (Phase 4), `materials` (Phase 5), `deliveries` (Phase 6).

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
4. Proposal text, sources and flags are carried over. A confirmed price or timeline becomes unconfirmed if its value in the form changed.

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

The engine and its screen are built and tested against a pretend Claude server. The engine is in `src/lib/generation/`.

| File | Job |
|---|---|
| `generate.ts` | Runs the steps below in order, with at most one retry |
| `runs.ts` | Calls the database functions of migration `0005` |
| `prompt.ts`, `schema.ts` | What Claude is told, and what it must return |
| `claude.ts`, `failures.ts` | The Anthropic SDK, and a safe code and message for each failure |
| `sections.ts` | Writes Timeline and Pricing from the recorded values |
| `commitments.ts` | Flags prices, dates, discounts and guarantees that were not recorded |
| `models.ts`, `limits.ts` | Allowed models with prices, and time limits |

1. The browser sends a request key to `/proposals/[id]/generate`. The server checks the website it came from, the session and the account.
2. `start_generation` locks the proposal and checks the owner, version, required details, other active runs and limits. It then saves the run. Claude has not been called yet.
3. `begin_generation_attempt` runs before each Claude call. It stops if the run expired or the proposal was edited.
4. The server calls Claude and waits, for at most 240 seconds including a retry.
5. The reply must end normally, come from the expected model, and have exactly five filled-in parts within their lengths.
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

## Dashboard search, filters and pages

- Search, status and page are kept in the dashboard address, so Back and refresh keep them.
- One database function per role (`search_my_proposals`, `search_submissions`, migration `0004`) returns the total and ten rows. They run with the caller's own rights, so row-level security applies to results and counts.
- The search text reaches Supabase in the request body, because its firewall refuses some SQL-like text in web addresses. No SQL is built from it.
- Order: owners by last update; approvers see waiting submissions first, then newest. The ID breaks ties.
- The approver's queue reads `approval_queue`, never the live proposal.

**Cookies.** `src/proxy.ts` refreshes the session. Inside the app, only signing in and out write cookies, because a cookie change during a save makes Next.js reload the page.

## Email delivery (planned, Phase 6)

PDF export and client links never depend on email. Resend's official Node.js SDK is used on the server only.

**Adapter.** Delivery code knows only this interface, so the provider can be replaced without touching approval or delivery rules:

| Function | Returns |
|---|---|
| `send(message, idempotencyKey)` | `accepted`, `rejected` or `unknown`, with the provider's ID and a safe error |
| `readEvent(rawBody, headers)` | A verified delivery event, or a rejection |

**Sending**
1. The database checks that the current version is approved, then claims the delivery. Only one can be active per version.
2. The recipient, subject, body and PDF hash are frozen in the delivery record.
3. The server rechecks the PDF hash and size, then calls Resend once with the key `delivery/<delivery id>` and a tag holding the delivery ID.
4. A clear rejection becomes Failed. A timeout or lost connection becomes Unknown.

**Status.** Pending → Sending → Accepted → Delivered, Delayed, Bounced, Complained, Failed or Unknown. Accepted only means Resend took the email.

**Webhooks.** One endpoint (the Free plan allows one). The signature is checked against the raw body. Events are stored by their ID so a repeat has no effect, and a late older event cannot move a status backwards. The delivery tag links an event to its record even if the send response was lost.

**Unknown sends.** A retry uses the same key and identical content, so Resend does not send twice. Resend keeps keys for 24 hours; the app stops at 23. After that a person checks Resend and records the outcome.

**Free plan limits.** 100 emails a day, 3,000 a month, 3 domains, 1 webhook endpoint, 30 days of data.
