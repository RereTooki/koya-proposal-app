# Submission map

What to put in each submission field. The field names follow the brief; match them to the page's own labels.

| Field | Use | State on 1 January |
|---|---|---|
| Application link | <https://koya-proposal-app-murex.vercel.app> | Added |
| Proposal sample | [Greenfield_Clinics_Proposal_Sample.pdf](samples/Greenfield_Clinics_Proposal_Sample.pdf) | Added |
| Source code, if asked | <https://github.com/RereTooki/koya-proposal-app> | To add |
| Assessor login (restricted field only) | Your private copy of [the template](ASSESSOR_ACCESS_TEMPLATE.md) | Confirm |
| Testing evidence | The table and the note under it, below; full record in [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | To add |
| Reflection, four questions | Sections 1 to 4 of [REFLECTION.md](REFLECTION.md) (section 3 includes "After the instructor's review"), plus its Model selection note | To review and add |
| Loom video | Record with [DEMO_SCRIPT.md](DEMO_SCRIPT.md) | To record |
| One-page documentation | [ONE_PAGE_DOCUMENTATION.md](ONE_PAGE_DOCUMENTATION.md) | To add |
| Known limitations, if there is a field | The text below | If asked |
| Project status, if there is a field | The text below | If asked |
| Additional explanation or notes | The text below | To add |
| Logs, if the supervisor asks | [Normal run](sample-logs/normal-run.log) and [failed run](sample-logs/failed-run.log) | In the repository |

Assessor note to paste beside the login: "The demonstration proposals were created with my salesperson account, so sign in as the approver to read them. The salesperson login starts with an empty list."

## Testing evidence to copy

| Test case | Expected result | Actual result | Passed? | Notes or fix made |
|---|---|---|---|---|
| Normal proposal from complete input | Six sections; price and timeline match the intake | Real Claude: all six shown, both exact | Yes | T01 |
| Missing price and timeline | Marked unconfirmed, nothing invented, submission blocked | Real Claude: "To be confirmed", nothing invented, blocked | Yes | T02 |
| Supporting file with a unique fact | Fact used, with filename and excerpt | Real Claude: used and quoted; unreadable files shown as not read | Yes | T03 |
| Edit one section, regenerate another | Only the target changes | Real Claude: other stored parts identical | Yes | T04 |
| Send before approval | Refused; no email request | No PDF, link or email possible; stand-in email service got no request | Yes | T05, simulated |
| Approve, export, send and log | PDF matches the approved version; steps logged | Real email sent and recorded; repeated on Production with Delivered | Yes | T06, T59 |
| PDF, approval, email and logging failures | Visible, says what was saved, recoverable | Each visible and recoverable; nothing sent that could not be logged | Yes | T07, simulated |
| Client-link token in hosting logs | No secret in any log | First failed: token in Vercel's request logs. Fixed, old links withdrawn, rechecked on Production | Yes | T95, F51 |

| Additional safeguards (not deployed): thin input, conflicting files, unusual values, confirmations, withdrawal | Refused, blocked, explained or confirmed as designed; no paid call for weak input | Test database, stand-ins for Claude and Resend: 451 unit, 244 database and 116 browser tests passed | Yes, in the test environment | Four browser runs; earlier failures recorded (F57 to F62) |

### Note to paste under the table

For the release on Production, 125 acceptance rows are recorded as Passed, with 322 unit and 180 database tests; its last complete browser run had 105 passed, 3 failed (timeouts) and 2 left out. Additional safeguards were then implemented and tested in the development and test environment, and are **not yet deployed**: 451 of 451 unit tests; 244 of 244 database and integration tests in a full run made before the final edits (the affected test file then passed 10 of 10); 116 browser tests passed with 0 failed, and 2 run alone passed; lint, type check, build and clean install passed.

## Additional explanation to paste

> After the instructor's review I added safeguards: input quality checks before any paid request, field validation, comparison of supporting files with the call details, timeline and commercial warnings, confirmation before submission, approval, rejection, email and client links, approval withdrawal with an audit record, and protection against stale or repeated actions. They are implemented in the current code and tested in a separate test environment. They are not yet deployed to the live application, which the sample proposal and my demonstrations come from. The new code and database migration 0010 must be deployed together.

## Known limitations to paste

> The checks find patterns, not truth. Conflict detection misses differences worded another way and can flag a sentence wrongly, and input validation cannot prove that text is true or sensible, so a person must still read every proposal and file. An email or opened file cannot be recalled. Scanned documents are not read. Browser tests are sensitive to a slow computer or network. The live application does not yet have the latest safeguards. The real Claude has not been run with the new instructions.

## Project status to paste

> The application is live and invite-only on the release used for the demonstrations. Further safeguards are implemented and tested in the test environment; deployment of the code with database migration 0010 is pending.
