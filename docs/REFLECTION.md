# Reflection: Week 3 AI proposal application

## 1. In a business setting, what clarifying questions would you ask when assigned this project?

Each answer would change how the system is built.

- **Who may approve, and may they approve their own work?** It decides the roles and database rules.
- **May a proposal go out without a price, or with a range?** It decides what blocks submission.
- **Which currencies, and is conversion ever allowed?** It decides how money is stored and shown.
- **What happens if it changes after approval?** It decides whether approval belongs to a proposal or to one exact version.
- **Link, attachment or both? How long should a link work, and who can withdraw it?** It decides what a leaked link can do.
- **Who may promise discounts or guarantees?** It decides what the app flags.
- **Where may client information travel?** Call notes go to Anthropic and the proposal to Resend, so someone must accept that.
- **Who is told when something fails, and who reads the logs?** A failure nobody sees is not handled.
- **May two proposals exist for the same client?** The app stops a double submission but does not warn about a second proposal.
- **How long is client data kept?** The history is currently permanent.

Where no one could answer, the project worked from an assumption, such as that a different person must approve.

## 2. What was the most significant challenge you faced, and what was its root cause?

The most significant was a security problem in client links, found on the deployed application.

**How it was found.** One test (T95) asked for proof that no secret appears in logs. The automated tests passed, because they captured what our own code writes. When we read Vercel's production logs, they recorded the full address of each request, and a client link's secret token was part of that address. A made-up token showed this clearly.

**The risk.** Anyone with access to the Vercel project could copy a logged link and open the client's proposal until it expired or was withdrawn.

**Root cause.** We treated the link as safe because our application never logged it. The design did not consider what the hosting platform records.

**The fix.** The token now comes after `#` in the address, which browsers never send to a server. The page reads it, clears it from the address bar and sends it in the body of a request to the same site. Old-style addresses are refused and not redirected, because a redirect would still log them.

**Checking it.** The first Preview check found a second fault: the page could not load the document behind Vercel's Preview protection, because it sent no cookies. After fixing that, the PDF displayed and downloaded, bad links were refused and the logs were clean. On Production, we withdrew all three old links, since their tokens were already logged, then opened a new one. The downloaded file matched the approved PDF, the link was refused after withdrawal, and the logs held no real token.

## 3. If you were to start again with your current knowledge, what one thing would you do differently?

I would deploy early and check complete user journeys there from the start, including what the platform records, instead of leaving deployment checks to the end.

Writing tests first helped: a test written for an approver seeing unsent details showed that the audit history had the same fault. But a passing build and passing tests only prove what they were written to check. An email was once sent and recorded while the page then failed to load. PDF tests passed while the layout was broken. The link token problem only appeared in production logs. A security review of where each secret travels, together with an early deployment, would have found that one before any real link existed.

The evidence table taught a similar lesson. A later review found that ten test rows had been overwritten with another test's result, probably by a broad find-and-replace, although every row still said Passed. They were restored from the Git history (F53). I would check that the contents of a record are right, not only its totals.

Some things held up and one stays open. Permanent versions, price and timeline written by fixed rules, and approval by a second person mean that a mistake by the model or a late edit cannot reach a client on its own. The open item is the browser test suite: its last complete run had 105 passed, 3 failed and 2 left out. The three failures ran past their time limits on slow responses from a busy test computer. I have not established why the earlier failures happened, so the suite is not recorded as passing (F54).

**After the instructor's review (added later on 1 January).** The paragraph above is my position when I first wrote it. The instructor asked what happens with meaningless input, with a file that contradicts the form, with a price or timeline that makes no business sense, and when a button is pressed by accident. I had treated validation as "is the field filled in?", and that was not enough. The lessons:

- **Check before paying.** One word of gibberish could start a paid generation. Input quality is now checked on the server before any cost.
- **Sources can disagree.** A supporting file is evidence, not decoration. Differences are now shown with both values and must be settled by a person, with the choice recorded.
- **Valid is not the same as sensible.** A price of ₦1 or a finish before the start passes a type check. Impossible values are now refused, and unusual ones explained.
- **State changes deserve a pause.** Approving, sending and sharing now ask first, and an approval given by mistake can be withdrawn until the client has been emailed.
- **Rules have limits.** Patterns miss unusual wording, so the design still depends on people reading.

Starting again, I would ask these questions at the beginning and design the checks with the data model, not add them after the demonstrations. These safeguards were tested in the test environment and then deployed. They **were not part of my Production demonstrations**. I made one real generation afterwards: it worked first time, but on reading it I found two things I had not asked for, about entering phone and WhatsApp orders and about a later formal agreement. The checks flagged neither, which is why a person still has to read every proposal. One run cannot show that every reply will be accurate.

## 4. What edge cases did you account for, and how?

The automated tests named in [TEST_EVIDENCE.md](TEST_EVIDENCE.md) cover these; most use stand-ins for Claude and Resend.

| Edge case | How it is handled |
|---|---|
| A salesperson approving their own work | Refused by the database. A second person reads exactly the version that will be sent, and any later change needs a new approval |
| Missing price or timeline | Shown as "To be confirmed"; submission is blocked |
| Invented prices, dates or promises | The app writes price and timeline; a checker flags other claims, which must be fixed or explained |
| Instructions hidden in notes or files | Treated as data, with the reply checked and a person approving |
| Unreadable or conflicting files | Marked as not read; a reported conflict names both files |
| Editing after approval | The new version needs a new approval |
| Two people editing, or a stale approval tab | The older action is refused and typed text is kept |
| Double-click or lost reply when sending | One live delivery per version and a repeat-safe key; no automatic resend |
| Bounced or failed email | Shown as such; the same version can be sent again, and a new address needs a new approval |
| Expired session while typing | The text stays and can be saved after signing in |
| PDF, storage, logging or database failure | Nothing is reported as done unless it was |
| Withdrawn or expired client link | Refused at once, because the app serves the file itself |

## Model selection

The application uses **Claude Sonnet 5.6** (`claude-sonnet-5-6`).

| | Claude Sonnet 5.6 (chosen) | Claude Opus 5.6 | Claude Haiku 5.5 |
|---|---|---|---|
| Input / output price per million tokens | $2 / $10 | $4 / $20 | $0.10 / $0.50, for prompts up to 100,000 tokens |
| Fit | Structured business writing from supplied facts, at moderate cost | Stronger reasoning than this task appears to need, at twice the price | Much cheaper and likely faster; not tested here |

- **Task complexity:** medium. Code controls the riskiest values, so the model mainly has to write clearly and follow instructions.
- **Quality:** in a small number of real runs, price and timeline stayed as recorded, a private note did not appear, and planted instructions were ignored. One regenerated section listed more deliverables than before, so a person still reads every section.
- **Latency:** in testing, a whole proposal took about 5 to 9 seconds and one section about 3 seconds. In the Production demonstrations a whole proposal took 8 to 15 seconds, longest with a supporting file.
- **Cost:** about $0.007 to $0.031 for a whole proposal (the higher figures with a supporting file, in Production) and under $0.005 for a section, calculated from the API's token counts. The application and its live tests recorded about $0.08 of real usage up to 31 December, and the demonstrations added about $0.07. One generation after the release took 5.6 seconds and cost $0.0104. This is not the total account spend in the Anthropic Console, which was not checked.

**Trade-off:** Sonnet costs far more than Haiku, but at a few cents a proposal at most we chose dependable writing over saving a fraction of that, while Opus's higher price was not justified for this task. Haiku and Opus were weighed on published price and expected fit only; the same cases were not run through them. So this is a reasoned choice and not a side-by-side comparison.
