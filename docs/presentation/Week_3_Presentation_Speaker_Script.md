# Week 3 presentation: speaker script

**Total: 4:50.** Slides 2:30, live demo and closing 2:20. Say the quoted words. Everything else is for you.

**Note added after the release of the new safeguards.** The slides and demonstrations describe the earlier release, and their figures (125 acceptance, 322 unit, 180 database; browser 105 passed, 3 failed) are that release's. The safeguards are now live (451 unit, 244 database and 116 browser tests passed in the test environment; one real Production generation). Do not say the Greenfield or Harbourline records went through them. Do not open the fictional Verification Record proposal.

## Set up before you start

Do this 10 minutes before. Nothing here changes any record.

1. Turn on Do Not Disturb. Close email, chat and your password manager.
2. **Window 1 (normal window):** open <https://koya-proposal-app-murex.vercel.app>. `[SIGN IN USING YOUR SAVED VALSTUDIOS CREDENTIALS]`. Open three tabs:
   - the dashboard, with `Ltd` typed in the search box, so older test records stay out of view
   - the Greenfield Clinics page, scrolled to **Email to the client**
   - the saved file `docs/samples/Greenfield_Clinics_Proposal_Sample.pdf`
3. **Window 2 (private window):** open the same site. `[SIGN IN USING YOUR SAVED ASSESSOR APPROVER CREDENTIALS]`. Open two tabs: Greenfield Clinics and Harbourline Foods.
4. Open the PowerPoint and start the slide show.

**Use ValStudios, not the assessor salesperson account.** A salesperson sees only their own proposals, and ValStudios created both.

**During the demo, only look.** Do not press Edit, Generate, Regenerate, Save, Confirm, Withdraw, Submit, Approve, Reject, Create client link or Send. The work is already done.

## Part 1: slides

### Slide 1: The Business Problem and the Solution

**Time:** 35 seconds (0:00 to 0:35)

**Say:**

> Hello, my name is Rerel'Oluwa Tooki, and this is my Week 3 project.
>
> After a call with a client, a salesperson has to write a proposal. Doing that by hand is slow, and the quality changes each time. A wrong price, or a promise nobody approved, can reach the client.
>
> My application turns the call notes into a first draft. The salesperson edits it, and a different person approves it before it goes out.

**Point at:**

- Point at **The problem** while you describe it.
- Point at the PDF on the right when you say "first draft". It is the real Greenfield proposal made by the live app.

**Move on with:**

> Here is how it works.

### Slide 2: How the Application Works

**Time:** 40 seconds (0:35 to 1:15)

**Say:**

> The salesperson records the call, and can add a file. Claude writes the first draft. The salesperson reviews and edits it. Then a different person approves or rejects it.
>
> After approval, the app makes the PDF, and the salesperson sends it by email or as a link.
>
> I split the work on purpose. Claude writes the wording. My code controls the price and the timeline, because those must be exact. If anything changes after approval, it needs approval again.

**Point at:**

- Move from left to right along the six boxes.
- Point at the red line when you mention changes.
- Point at the two lower boxes when you explain who controls what.

**Move on with:**

> So what stops a mistake from going out?

### Slide 3: Important Controls and Human Oversight

**Time:** 35 seconds (1:15 to 1:50)

**Say:**

> There are four controls. The price and timeline are copied from the record, and a person confirms them.
>
> If the text makes a promise nobody recorded, like the guarantee on this screen, it is blocked until someone fixes or explains it.
>
> Approval is for one exact version. And the app keeps every version and decision.
>
> The checks only find patterns. They cannot tell what is true, so a person must still read it.

**Point at:**

- Point at each number as you reach it.
- Point at **Blocks submission** in the screenshot. It is a real screen from a test proposal, not from Greenfield.
- Finish on the dark box.

**Move on with:**

> I then tried all of this on the live application.

### Slide 4: Real Production Results and Lessons

**Time:** 40 seconds (1:50 to 2:30)

**Say:**

> I ran two proposals with fictional clients. Greenfield was approved and emailed to a test address, and the app showed Delivered. Harbourline was rejected, because it included work outside the recorded scope and price.
>
> All 125 acceptance tests are recorded as passed. But my browser suite is not fully passing. Three tests failed on slow responses. That is still open.
>
> My biggest lesson was security. Secret link tokens appeared in the hosting logs. I fixed it, withdrew the old links, and checked again.

**Point at:**

- Point at Greenfield, then Harbourline.
- Point at the highlighted browser row. Do not skip it.
- Finish on **A lesson from Production**.

**Move on with:**

> Now let me show you the real thing.

## Part 2: live demo

### Demo 1: Salesperson dashboard

**Time:** 15 seconds (2:30 to 2:45)

**Do:** **Window 1 (ValStudios).** Show the dashboard, already filtered with `Ltd` in the search box.

**Say:**

> This is the live application. I am signed in as the salesperson. Here are my two proposals. Greenfield is approved, and Harbourline is rejected.

**The assessor should notice:** Two different outcomes, each with its status.

**If it does not load:** Reload once. If it still fails, go straight to the PDF tab.

### Demo 2: Greenfield's approved PDF

**Time:** 40 seconds (2:45 to 3:25)

**Do:** **Window 1, PDF tab.** Show page 1, then scroll to page 2.

**Say:**

> This is the approved Greenfield proposal. Claude wrote this text. This tick box for a quiet waiting area was not in my call notes. It came from a file the clinic supplied. On page two, here is the timeline, twelve weeks, and the price, nine million, five hundred thousand naira. Both match what was recorded. My internal pricing note is not in here.

**The assessor should notice:** Page 1, Project Scope: "I would like a quiet waiting area". Page 2: 12 weeks and ₦9,500,000.

**If it does not load:** Open `docs/samples/Greenfield_Clinics_Proposal_Sample.pdf` from your computer. It needs no internet.

### Demo 3: The approver's view

**Time:** 25 seconds (3:25 to 3:50)

**Do:** **Window 2 (Assessor Approver).** Show the Greenfield page. Point at the green decision box near the top.

**Say:**

> Now I switch to the approver, which is a separate account. This is the decision, with the approver's name and the time. It applies to this exact version only. The app does not let anyone approve their own proposal.

**The assessor should notice:** The green box: version approved, by whom, and when.

**If it does not load:** Go back to slide 4 and point at Greenfield.

### Demo 4: Harbourline's rejection

**Time:** 30 seconds (3:50 to 4:20)

**Do:** **Window 2, Harbourline tab.** Point at the red box and read the main point of the comment.

**Say:**

> Harbourline was rejected. The proposal included a mobile app for drivers. It was outside the recorded scope, and the price did not cover it. To reject, the approver must write a reason, and the salesperson sees that same comment. This rejected version cannot be sent.

**The assessor should notice:** The red box with the approver's written comment.

**If it does not load:** Go back to slide 4 and point at Harbourline.

### Demo 5: Delivery status

**Time:** 20 seconds (4:20 to 4:40)

**Do:** **Window 1, Greenfield tab.** Show **Email to the client**.

**Say:**

> Back in Greenfield, the email shows as delivered. That comes from a signed confirmation by the email service. It is a test address, not a real client. And without approval, there is no option to send.

**The assessor should notice:** "Delivered to the recipient's mail server", and the address `delivered@resend.dev`.

**If it does not load:** Say: "The delivery is recorded in my test evidence." Show slide 4. Do not send again.

## Closing

**Time:** 10 seconds (4:40 to 4:50)

> So, AI gives a quick first draft, but people stay responsible for what the client receives. Thank you. I am happy to take questions.

## If something goes wrong

| Problem | Do this |
|---|---|
| The session has expired | Do not type a password while sharing your screen. Say: "My session has ended, so I will use the saved proposal." Show the PDF, then slide 4 |
| The database is paused or the site is down | Say: "The live site is not loading, so I will show the saved evidence." Show the PDF, then **Production demonstrations** in `docs/TEST_EVIDENCE.md` |
| It is already past 4:30 when Demo 4 ends | Skip Demo 5, go back to slide 4, and say: "This was delivered to a test address." Then close |
| You pressed something by mistake | Press Cancel if you can. Do not try to repair a record in front of the assessor |

Never say a step worked if it did not appear on screen.

## Likely questions

| Question | Short answer |
|---|---|
| Did a real client receive it? | "No. It went to Resend's test address. Both clients are fictional." |
| Do all your tests pass? | "For the release I demonstrated, the 125 acceptance tests, 322 unit tests and 180 database tests are recorded as passed, and its last full browser run had 105 passed, 3 failed and 2 left out. The safeguards I added since are now live; before deploying, 451 unit, 244 database and 116 browser tests passed in my test environment, and the database run was before my last small edits. On Production I checked less: existing records and one real generation." |
| Why Claude Sonnet 5.6? | "It was a good fit for clear business writing at a few cents a proposal at most. I did not run a side-by-side test against other models." |
| Can the check miss a bad promise? | "Yes. It looks for patterns. That is why a person reads it, and a second person approves it." |
| How did you fix the link problem? | "The token is now in a part of the address that browsers do not send to the server, so request logs cannot record it." |
