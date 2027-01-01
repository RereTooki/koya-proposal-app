# Submission map

What to put in each submission field. The field names follow the brief; match them to the page's own labels.

| Field | Use | State on 1 January |
|---|---|---|
| Application link | <https://koya-proposal-app-murex.vercel.app> | Added |
| Proposal sample | [Greenfield_Clinics_Proposal_Sample.pdf](samples/Greenfield_Clinics_Proposal_Sample.pdf) | Added |
| Source code, if asked | <https://github.com/RereTooki/koya-proposal-app> | To add |
| Assessor login (restricted field only) | Your private copy of [the template](ASSESSOR_ACCESS_TEMPLATE.md) | Confirm |
| Testing evidence | The table below; full record in [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | To add |
| Reflection, four questions | Sections 1 to 4 of [REFLECTION.md](REFLECTION.md), plus its Model selection note | To review and add |
| Loom video | Record with [DEMO_SCRIPT.md](DEMO_SCRIPT.md) | To record |
| One-page documentation | [ONE_PAGE_DOCUMENTATION.md](ONE_PAGE_DOCUMENTATION.md) | To add |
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

In all, 125 acceptance rows are recorded as Passed, with 322 unit and 180 database tests. The browser suite's last complete run had 105 passed, 3 failed (timeouts) and 2 left out, so it is not a full pass.
