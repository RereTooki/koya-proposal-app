# Phase 2 plan: intake, saving, dashboard and version history

> Historical plan, kept as written. All of it is built and deployed, as are the later phases it mentions. Current position: [PROJECT_STATUS.md](PROJECT_STATUS.md).

Starts only after Phase 1 is saved to GitHub. Claude generation, approval screens, PDF, uploads and email remain in later phases and remain in scope.

## Work in order

| Step | Build | Done when |
|---|---|---|
| 2.0 (done 30 Dec) | Read the bundled Next.js 16 guides for forms and server actions (see `AGENTS.md`) | - |
| 2.1 (done 30 Dec) | Migration `0002`: fix finding F6, so an approver sees only what was submitted | New real-Supabase test passes, and earlier tests still pass |
| 2.2 (done 30 Dec) | Shared validation rules and money and date handling, with unit tests | T11, T12, T14, T15 at unit level |
| 2.3 (done 30 Dec) | New proposal form | T10, T12, T13, T16, T70, T71 |
| 2.4 (done 30 Dec) | Proposal page and editing, each save making a new version | T17, T18, T73 |
| 2.5 (done 30 Dec) | Version history: list, view, restore | T104 to T108: restore creates a new version; old ones never change |
| 2.6 (done 30 Dec) | Dashboard: list, search (sent in the request body, because Supabase's firewall blocks some text in web addresses), status filter, pages; approver queue of submissions | T42, T43, T109 to T113 |
| 2.7 (done 31 Dec) | Create the live Supabase project and first Vercel deployment; write `DEPLOYMENT.md` | Sign-in works on the live link |

## Intake form

| Field | Rule | Needed to |
|---|---|---|
| Client name, company name | Required, up to 120 characters | Save |
| Needs summary, project scope | Up to 5,000 characters each | Generate |
| Client email | Valid address | Submit |
| Date of call | Real date, not in the future; over 90 days old warns | Submit |
| Salesperson name | Filled from the account, not typed | Submit |
| Goals, recommended services | Up to 3,000 characters each | Submit |
| Proposed timeline | Up to 200 characters | Submit |
| Pricing | Currency (NGN, USD, GBP, EUR) plus a fixed amount or a range; optional note up to 500 characters | Submit |

- Blank and whitespace-only values count as empty. Limits show a character count.
- Money is stored as whole minor units (kobo, cents), never decimals.
- The browser and server use the same rules. The server decides.
- Price and timeline become structured commercial terms, confirmed by the salesperson.

## Pages

| Address | Purpose |
|---|---|
| `/dashboard` | Proposal list, or the approver's queue |
| `/proposals/new` | Intake form |
| `/proposals/[id]` | Current version, status, missing items, history of actions |
| `/proposals/[id]/edit` | Edit the intake |
| `/proposals/[id]/versions` and `/versions/[n]` | History and read-only view, with restore for the owner |

## Safety rules

- Every page and server action checks the signed-in user itself.
- Saving goes through `create_proposal` and `save_version`, so duplicate and conflict protection apply.
- An unknown or forbidden ID shows "not found".
- A failed save says so, keeps the typed text and never claims success.
- Unsaved text is kept in the browser until the save is confirmed, then removed.

## Tests

T10, T11, T12, T13, T14, T15, T16, T17, T18, T42, T43, T70, T71, T73, T102, T103, plus T41, T48, T75 and T76 repeated. Browser tests use real Supabase accounts. Results go in `TEST_EVIDENCE.md`. New tests are added if work shows another risk.
