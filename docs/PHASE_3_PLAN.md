# Phase 3 plan: Claude-powered generation

> Historical plan, kept as written. Phase 3 is merged and deployed. Current position: [PROJECT_STATUS.md](PROJECT_STATUS.md).

Approved by the project owner on 31 December 2026. Work happens on the `phase-3` branch and the **test** Supabase project only.

## Approved decisions

1. The app writes the Price and Timeline text. It changes only through the call details.
2. The pricing note is internal. It is never sent to Claude or shown to the client.
3. A flag closes only when the text is fixed, or when it is dismissed with a written reason that the approver sees.
4. A refusal is shown as an error. The app does not switch to another model.
5. Limits: 10 generations per user per hour, 100 per day overall, and $5 per day overall.

## Work in order

| Step | Build | Tests | Done when |
|---|---|---|---|
| 3.0 (done 31 Dec) | Plan, Anthropic SDK, settings check | Settings part of T20 | SDK installed, existing tests pass |
| 3.1 (done 31 Dec) | Generation engine and migration `0005`, tested against a pretend Claude server | T20-T24, T28, T29, T72, T121, T122, T124-T126 | Every failure leaves the previous version unchanged |
| 3.2 (done 31 Dec) | Generate button, progress, results, gaps and errors | Browser parts of the above; simulated T01, T02 | Clear on desktop and phone |
| 3.3 (done 31 Dec) | Section editing and regeneration, price and timeline confirmation, commitment checker, flags | T04 (simulated), T25-T27, T123, T127 | Hashes prove other sections are identical; unsupported commitments block submission |
| 3.4 (done 31 Dec) | Usage display, live tests, full rerun of every earlier test | Live T01, T02, T04, T86 | Every Phase 3 test has a real recorded result |

## How generation works

1. The browser makes one key per click and sends it to `/proposals/[id]/generate`. The address is under `/proposals/` so that `src/proxy.ts` refreshes the session.
2. The server checks the origin, the session, the owner and the required details.
3. The database reserves a run. It refuses if a run is active, a limit is reached or the version is out of date.
4. The server calls Claude and waits. There is no background task.
5. The server checks how the reply ended, its structure, its lengths and its commitments.
6. One transaction saves the new version and closes the run.

**Needed to generate:** client name, company name, needs summary and project scope. Everything else may be unknown and is listed as a gap.

**Sections.** People see six. The database stores seven parts, because Proposed Solution is `project_scope` plus `recommended_approach`.

| Written by Claude | Written by the app |
|---|---|
| Introduction, Proposed Solution, Deliverables, Next Steps | Timeline, Pricing (from the recorded values, or "To be confirmed") |

## Time limits and recovery

| Limit | Seconds |
|---|---|
| Claude, including any retry | 240 |
| Vercel function | 300 |
| Run expires | 330 |

- An expired run is noticed the next time anyone looks. No scheduled job is needed.
- A late result is discarded. An edit made during a run wins.
- If the browser disconnects, the page reads the run's saved status when it is opened again.

**One retry**, if time remains: rate limit, overload, server error, failed connection.
**No retry:** timeout, refusal, cut-off, wrong structure, wrong key, spending limit.

## Database: migration `0005_generation.sql`

Table `generation_runs`: proposal, requester, request key, type and section, base version, status, expiry, attempts, model, Claude request ID, elapsed time, tokens, cost, safe error code, section hashes, resulting version.

- Statuses: running, succeeded, failed, expired, discarded. Finished runs are permanent.
- One active run per proposal. One run per request key.
- Owners read their own runs, approvers read none, and only server functions write.
- Start, complete and fail each write to the audit history in the same transaction.
- No generation function can submit, approve, export or send.
- `scripts/backup.mjs` lists tables by name and must include this one.

## Regenerating one section

- The database accepts only the chosen section and merges it into the version being changed.
- Hashes of every section are recorded before and after.
- A section counts as manually edited if its text matches no generated text. Replacing it needs confirmation, checked on the server.
- Timeline and Pricing are rebuilt from the call details without calling Claude.
- Built in migrations `0006_section_changes.sql` and `0007_keep_flags.sql`. See ARCHITECTURE.md.

## Commitment checker

Looks for money, percentages, discounts, dates, durations, delivery promises, warranties and guarantees in every section, on every save.

| Found | Result |
|---|---|
| Matches the recorded price or timeline | Accepted |
| Appears elsewhere in the call details | Non-blocking note |
| Appears nowhere | Blocking flag with the section and text |

**What "appears elsewhere" means.** Another call detail must state the same claim, sentence for sentence. A matching word or amount is not enough. Price, timeline and discount statements are never supported this way: they need the recorded value and its confirmation. See ARCHITECTURE.md.

It detects patterns. It does not prove that a statement is true, and the screen says so. A person must still review the text.

## Cost

- Cost is stored in whole millionths of a US dollar. If a timeout hides the usage, the cost is recorded as unknown, not zero.
- A model with no known price is refused (`src/lib/generation/models.ts`).
- Failure tests use a pretend Claude server and cost nothing.
- Live tests happen only in step 3.4 and stop at $2 for a decision. Step 3.4 used $0.0505 over 8 runs.
- The owner of a proposal sees each run's tokens, estimated cost and time under "Generation usage".

## Release order

`main` deploys to production, so nothing merges until all tests pass. Then, with the owner: back up production (the script also works before `0005` exists), apply `0005`, `0006` and `0007` to production, add the key to Vercel Production, merge, and verify.
