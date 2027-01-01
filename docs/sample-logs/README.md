# Sample logs

Both files are unedited output of the app on a developer's computer on 31 December 2026, captured with `LOG_DIR` set to an empty folder.

- **Real:** the built application, its sign-in, database and file storage (the **test** Supabase project).
- **Pretend:** Claude and Resend were local stand-in servers, so no model was called and no email was sent. Token counts and costs in these files are the stand-in's made-up figures.
- `"mode":"production"` in the first line means the built app was running. It does not mean the production environment.
- **Data:** fictional. Logs hold record IDs, not names, addresses or text.

| File | What happens |
|---|---|
| [normal-run.log](normal-run.log) | Create, upload a file, generate, confirm, submit, approve, make the PDF, create, open and withdraw a client link, send, receive the delivery report, run the daily task |
| [failed-run.log](failed-run.log) | **Controlled failure:** the stand-in Claude answers "rate limited" twice, so generation fails with `rate_limited` and nothing is saved. Then the daily task is called with a wrong secret and refused (`bad_secret`) |
