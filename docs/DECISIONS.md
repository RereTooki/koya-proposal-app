# Decisions

| # | Decision | Why | Trade-off |
|---|---|---|---|
| 1 | Next.js, Supabase and Vercel, with no queue or workflow tool | One application to build, explain and deploy | Interrupted work is retried by a person |
| 2 | Node 24, enforced in `package.json` and `.npmrc` | LTS release supported by Vitest and Vercel. Vercel otherwise defaults to Node 26 | npm refuses to install on other versions |
| 3 | TypeScript 5 and ESLint 9, not the newest majors | `eslint-config-next` 16.5.3 requires TypeScript below 6.1. Two plugins it includes (`import` and `jsx-a11y`) do not accept ESLint 10 yet | npm warns that ESLint 9 is no longer supported. It is a development tool only and does not ship |
| 4 | Content is saved by server-only database functions | The server must run commitment checks first. A user calling the database directly could skip them | The server needs the Supabase secret key |
| 5 | Submitting and approving use the signed-in user's own identity | The database can prove who acted | None significant |
| 6 | Submission rules live in the database | They hold even if the interface is bypassed | Rules are written in SQL |
| 7 | A former salesperson who becomes an approver still cannot approve their own proposals | A role check alone would allow it | None significant |
| 8 | Integration tests use a real Supabase project and fail if it is missing | Only real sign-in and policies prove access control. A skipped test could look like a pass | Tests leave permanent records in the test project |
| 9 | Direct database access is used only by migrations and tests | The running application does not need it | One more secret on the developer's computer |
| 10 | Migration and test connections are encrypted but do not verify Supabase's certificate | Avoids a certificate download during setup | Weaker protection on an untrusted network; avoid public Wi-Fi when migrating |
| 11 | Resend Free, sending from `mail.reretooki.com` (project owner's decision, 30 Dec). Replaces an earlier plan to use EmailJS, whose free plan has no attachments. No email code had been written | Attachments, idempotency keys and delivery webhooks at no cost | Needs DNS records and verification. 100 emails a day |
| 12 | A database lock and a Resend idempotency key both guard against duplicates | The lock covers our app; the key covers lost responses | The key expires after 24 hours |
| 13 | Delivery and bounce status comes only from signed webhooks or a recorded human check | A successful API call is not delivery | Webhooks need the deployed app for a live test |
| 14 | The client email text is built by our app, not stored with the provider | Stored text could change after approval | Wording changes need a code change |
| 15 | Approvers read submissions, never the live proposal row | A row-level rule cannot hide single columns, and the live row changes with every edit | Approver pages must use the approval queue and version IDs |
| 16 | A call date over 90 days old warns but is allowed | Old calls can be genuine; the usual cause is a typing mistake | 90 days is an assumption |
| 17 | Playwright drives the installed Edge browser, for development only | Lost replies, double clicks and expired sessions can only be proven in a browser | One more development tool. Other browsers are not tested automatically |
| 18 | The new form saves drafts only | Submission needs generated content and confirmed terms, which come later | None significant |
| 19 | Unsaved text is kept in the browser tab, not on the server | It may be sensitive and unfinished, and must work when the session has ended | Closing the tab loses it, after a warning. It cannot be recovered on another device |
| 20 | A conflict is combined field by field, and the person chooses where both changed | Neither person's work is lost or silently overwritten | Two edits to different parts of one long field still need a choice |
| 21 | A save names the account that opened the form | Someone may sign in with a different account in another tab | The original account must sign in again to save |
| 22 | Restore is its own database function that reuses `save_version` | The audit entry must name the source version and be saved with the change, or not at all | One more migration to apply |
| 23 | A restored price or timeline stays confirmed only if it matches what is confirmed now | An old confirmation may no longer be true, and a promise to a client must be current | The owner may need to confirm the same figure again |
| 24 | Dashboard search is a database function called with the text in the request body | The firewall refuses some text in web addresses | Search rules live in SQL, so changes need a migration |
| 25 | Search text stays in the app's own address (`?q=`) | Back, refresh and page links keep working | Client names typed there can appear in web server logs |
| 26 | Numbered pages rather than "load more" by position | Simple, with a visible total | A record edited while someone pages can move between pages |
| 27 | Live database commands check the project reference and ask for it to be typed | The server address is the same for every project, so a wrong file would go unnoticed | One extra step each time |
| 28 | Server code runs in Dublin (`vercel.json`) | The database is in Ireland; Vercel's default is the United States | Visitors far from Europe reach the server a little later |
| 29 | Free-plan backup is our own export script | The free plan has none, and the Supabase export tool needs Docker | Restoring is manual and untested |
| 30 | The app, not Claude, writes the Price and Timeline text (owner's decision, 31 Dec) | A model could change a figure. Code copies it exactly | Less varied wording, and no free-text edits to those sections |
| 31 | The pricing note is internal and is never sent to Claude or the client (owner's decision, 31 Dec) | Its example text is a private remark about the client | Payment terms cannot be added through the note |
| 32 | A flag closes by fixing the text or giving a written reason (owner's decision, 31 Dec) | Pattern checks raise false alarms, and an approver must see why one was dismissed | A salesperson can dismiss a real problem, so the approver must read the reasons |
| 33 | A refusal is shown, with no switch to another model (owner's decision, 31 Dec) | One model gives predictable quality and cost | The salesperson must reword and try again |
| 34 | Generation limits: 10 per user per hour, 100 per day, $5 per day (owner's decision, 31 Dec) | Protects the programme allowance from mistakes and misuse | A busy day could reach a limit |
| 35 | Claude is called with Anthropic's official SDK, and only priced models are allowed | Maintained error handling. Costs are never recorded with a wrong price | Changing model needs a small code change |
| 36 | Generation uses a route that waits for Claude, not a background task or server action | Vercel can stop background work, and server actions run one at a time, which would block other actions | The request can stay open for up to 5 minutes. The saved run covers a lost connection |
| 37 | The generation limits are written in the database function | Two requests at once cannot both pass, and app code cannot skip them | Changing a limit needs a new migration |
| 38 | A call with unknown cost counts at its maximum towards the $5 limit | Counting it as zero could overspend | After many timeouts, the limit is reached before $5 is really spent |
| 39 | Only a server on the same computer can stand in for Claude in tests | A wrong setting must not send client details or the key elsewhere | Tests cannot use a pretend server on another computer |
| 40 | Editing the call details rewrites the Timeline and Pricing text that the app wrote | Otherwise the proposal could state an old price or date | Text a person wrote in those sections is left alone. Since step 3.3 it is always checked |
| 41 | The screen learns progress by reading the saved run every 2 seconds | No extra service, and the same answer after a reload | A few small requests while a run is open |
| 42 | The database merges a regenerated or edited section into the saved version | A mistake in the app cannot alter another section | More logic in SQL |
| 43 | A regenerated section is written from the call details only. Claude does not see the other sections | Typed text could hold a price or private note that must not be sent | The new section may repeat or differ slightly from the others, so a person must read it |
| 44 | Timeline and Pricing have no text box | Their words always match the recorded values | Changing them means editing the call details |
| 45 | (Replaced by 49) A flag on written words stayed blocking even if the claim was later added to the call notes | Otherwise anyone could silence it by typing it elsewhere | It did not match the approved rule. See F31 |
| 46 | A change of the recorded price or timeline reopens every dismissed flag that still applies | The reason was given for the old terms | Some reasons must be written again |
| 47 | A dismissal reason needs at least 10 characters | One letter is not a reason an approver can use | The length does not prove that the reason is good |
| 48 | The database keeps flags on unchanged words itself (migration `0007`) | See F27. The app must not be the only guard | A flag from an older checker stays until its words change or it is dismissed |
| 49 | Another call detail turns a flag into a note only if it states the same claim | The approved rule, without letting one shared word count as proof | A true claim worded differently stays blocking until someone rewords it or gives a reason |
| 50 | Price, timeline and discount statements are never supported by notes | They have their own exact confirmation | A client fact that mentions a cost or a payment also needs a reason |
| 51 | Each sentence with a finding has its own flag | A reason is about one sentence | More entries to settle when a promise is repeated in different words |
| 52 | Live Claude tests have their own configuration and must be switched on by name | A normal test run must never spend money | They are not repeated automatically when the code changes |
| 53 | The usage display shows estimates to the proposal owner only | Approvers have no need for another person's usage, and the price can differ from the invoice | There is no organisation-wide view. The Claude Console has the billed amounts |
| 54 | Files are limited to 5 per proposal, 4 MB each and 60,000 characters in total | The limits approved for this batch and in the first design | Larger files must be shortened or split |
| 55 | The upload permission is a ten-minute database reservation checked by a storage rule | A signed upload address lasts two hours and is checked only when made | The browser uses the person's session to upload |
| 56 | PDFs are read with `unpdf`, Word files with our own reader over `fflate` | Small, no outside service, and only the document text is opened | Headers, footers, text boxes in other parts and images are not read |
| 57 | An unverified quotation is shown as unsupported but does not block submission | T85 asks for it to be flagged; price, date and promise checks still block | An approver must read the sources |
| 58 | Claude is told which documents disagree; the app shows its account with the filenames | Code cannot judge meaning | A disagreement Claude misses is not shown |
| 59 | Client links are served by the app, not by a storage address | Withdrawing one takes effect immediately | The file passes through a server function |
| 60 | A client link keeps working after the proposal is edited | The client keeps seeing what was approved and given to them | The owner must withdraw it if it should stop |
| 61 | The bundled font is Noto Sans | The built-in PDF fonts have no naira sign | About 1.3 MB in the repository |
| 62 | Nothing is sent until the owner sets `EMAIL_DOMAIN_VERIFIED=true` | A sending-only key cannot ask Resend whether the domain is verified | One more setting; Resend itself still refuses an unverified sender |
| 63 | The link token is derived from the delivery ID and the server secret | A retry must be identical, without storing the token | Changing the Supabase secret key makes open retries refuse, which is safe |
| 64 | One live delivery per approved version; a new one only after Failed, Bounced or Suppressed | No duplicate emails | Sending an approved version again on purpose needs the client link or a new approval |
| 65 | A refused retry stays Unknown | The refusal says nothing about the first attempt | A person has to check |
| 66 | A server error or lost connection from Resend is Unknown, not Failed | The email may have been taken | More manual checks during an outage |
| 67 | Send limits: 10 a user an hour, 90 a day for the team | Stay inside the free plan | A busy day has to wait |
| 68 | Replies go to the salesperson's sign-in email, or to `EMAIL_REPLY_TO` if that is a reserved test address; with neither, nothing is sent | The sending subdomain receives no mail | That address is visible to the client |
| 69 | The scheduled task is one Vercel cron a day | No new service | An interrupted send shows as Unknown on screen at once, but is written down only the next day or on retry |
| 70 | A sending-only Resend key limited to `mail.reretooki.com` | Least access | The app cannot look an email up; events and a person do that |
| 71 | A client link's token goes after `#` and is sent in a request body; old addresses are refused, not redirected | Vercel logs every request path (F51) | Old links stop working, and the page needs JavaScript |
| 72 | A small logger of its own: JSON lines, a fixed list of fields, a local file, and the console on Vercel | A reviewer must be able to read what a local run did; no new service or cost | Anything not on the list is missing from the log, and there is no rotation or alerting |
| 73 | The repository is public (owner's decision, 1 Jan) | The supervisor can clone it without an invitation | Commit author details and the supplied course brief are visible to anyone; history is not rewritten |
| 74 | Assessors get their own salesperson and approver accounts, shared privately | Approval needs two people, and the existing accounts stay as they are | Two more production accounts to look after |
| 75 | The input check and file comparison are plain rules, not a second AI call (1 Jan) | No added cost, and the same answer every time | Disagreements and nonsense worded unusually are missed |
| 76 | Impossible values are refused; unusual ones need a written explanation | Unusual prices and timelines can be genuine | A person can explain away a real mistake, so the approver reads the explanations |
| 77 | Warnings and conflicts are flags on the version | One set of rules for blocking, dismissal and history | Checks must be refreshed when files or the calendar change |
| 78 | Submission became a server-only function (migration `0010`) | A browser call could otherwise skip the server's checks | The app and migration must be released together |
| 79 | An approval can be withdrawn only until an email may have gone | An email cannot be recalled | A mistake found after sending is handled outside the app |
| 80 | Confirmation dialogs start on Cancel | A stray Enter confirms nothing | One more click for every decision |
| 81 | A cheap model now checks meaning after the free rules (2 Jan; changes the input check part of 75) | `sasffsa msfns wesfa smhae lgjsda` passed every rule. Shape alone cannot show meaning | A second paid call, a second dependency, and answers that can be wrong |
| 82 | Free rules refuse only what is confidently gibberish | Unknown names, shorthand and other languages must pass | Invented words that can be pronounced cost one cheap check |
| 83 | No trusted answer means no generation and no submission | Falling through would make the check optional | If Claude is unavailable, unchecked details cannot be submitted either |
| 84 | The rule is enforced by triggers on two tables (migration `0011`) | No function can add a run or submission around it, and no existing function had to be rewritten | The app and migration must be released together |
| 85 | Time against scope is a warning from a count of kinds of work | There is no honest table of how long projects take | Some ordinary fast projects will need a sentence of explanation |
| 86 | Files added after generation are compared by rules and a person only | A third kind of paid call was not justified yet | Differences of meaning in a late file are found only by generating again or by reading it |
| 87 | The checker's instructions are general rules and quote no test example (2 Jan) | An example in the instructions proves nothing when it is tested | Longer instructions; each check costs about a fifth more |
| 88 | Each field is judged as if it were alone | A good field must not hide a bad one, and unrelated fields are not nonsense | Contradictions are left to other checks (see 90) |
| 89 | Words aimed at the checker are a decision of their own, with no override (2 Jan) | The same model call judged the requirement and overlooked the order beside it (F71) | A false alarm can only be reworded, not explained |
| 90 | A contradiction between two fields blocks generation as well as submission, and a person settles it | Claude would otherwise choose a side silently (F72) | One more step when both are right |
| 91 | A second model call with its own instructions, instead of a longer first one | Words that mislead one call have still to mislead the other, and the first was already measured | Each check costs more: about $0.0007 for both calls, measured, against $0.0004 |
| 92 | An unusable answer to either question stops everything | A missing answer is not "nothing found" | One more way for a check to fail and need another try |
| 93 | Supporting files are not searched for instructions | A client's document may quote anything, and the writer already treats it as data | An attack in a file is met only by the later checks and the approver |
| 94 | The new app is released first and the migrations straight after it, with a prepared way to pause the two rules (2 Jan) | If a migration fails, the older app still works. The pause makes an app rollback safe | About a minute in which nothing can be generated or submitted |
