# Reflection (draft for the owner to review and rewrite in their own voice)

## 1. What clarifying questions would you ask when assigned this project?
Who may approve, and may they approve their own work? Can a proposal be approved without a price, or with a range? Which currencies? What happens when a proposal changes after approval? Should the client get a link, an attachment or both, and for how long should a link work? Which promises may a salesperson make? How long must client data be kept?

## 2. What was the most significant challenge, and what was its root cause?
Keeping each person's view to exactly what they were allowed to see. The automated tests passed, yet the approver's dashboard showed the status of later drafts that had never been submitted. The root cause was one table holding both shared facts and private, changing ones, while the tests checked that draft text was hidden and not the summary row. Approvers now read only what was submitted.

## 3. What would you do differently to make it more robust or efficient?
Design who sees what, and what each failure looks like, before building screens; and have browser tests load every page after every action from the first phase. A later fault was found only that way: an email was sent and recorded, but the page then failed to load.

## 4. What edge cases did you account for, and how?
- **Missing price or timeline:** shown as "To be confirmed", and submission is blocked.
- **Invented terms or promises:** the app writes price and timeline; a checker flags the rest.
- **Instructions hidden in notes or files:** treated as data; one live test changed nothing.
- **Unreadable files and conflicting files:** marked not read; the conflict is shown with both names.
- **Editing after approval, stale tabs, two approvals at once:** versions, content hashes and database locks.
- **Double-click and lost replies when sending:** one delivery per version, an idempotency key, no automatic retry.
- **Expired sessions and two people editing:** text is kept, and the older save is refused.
- **Failures in PDF, storage, logging or database:** nothing is reported as done unless it was.

## Claude model selection
| | Claude Sonnet 5.6 (chosen) | Claude Opus 5.6 | Claude Haiku 5.5 |
|---|---|---|---|
| Input / output per million tokens | $2 / $10 | $4 / $20 | $0.10 / $0.50 up to 100,000 input tokens |
| Why or why not | Structured business writing from supplied facts, at moderate cost | Stronger reasoning than this task appears to need, at twice the price | Much cheaper; not tested here, so not chosen |

The task is of medium difficulty: code controls the riskiest values, so the model mainly has to write well and follow instructions. Measured on 31 December: a whole proposal took 6 to 9 seconds and cost $0.007 to $0.013; one section about 3 seconds and under $0.005. Total real spend $0.07. Only Sonnet was measured, so this is a reasoned choice, not a comparison.
