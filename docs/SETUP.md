# Setup guide

Written for the project owner's first setup. Do the steps in order. Each part says when it is needed. The project is already deployed; to review it on your own computer, the shorter steps in [README.md](../README.md) are enough, with your own accounts and keys.

**Keeping secrets safe**
- Put secret values only in `.env.local` on your computer, and later in Vercel.
- Never paste them into a chat, a screenshot, a document or GitHub.
- `.env.local` is ignored by Git. Only `.env.example`, which has no real values, is shared.

## Checklist

| When | Task |
|---|---|
| Now | Part A: Node 24 |
| Now | Part B: Supabase test project |
| Now | Part C: create the two test accounts |
| Now (the domain can take a day to verify) | Part D: Resend and `mail.reretooki.com` |
| After Phase 1 | Part E: GitHub |
| Before Phase 3 | Part F: Anthropic key |
| After Phase 2 | Part G: Supabase live project and Vercel |

## Part A: Node 24

1. Go to <https://nodejs.org/en/download>.
2. Choose **v24 (LTS)**, **Windows**, **x64**, then download the **Windows Installer (.msi)**.
3. Run it and keep the default choices. It replaces another installed version of Node.
4. Close every open terminal, then open a new one and run `node -v`.
5. It should start with `v24.`

If you use nvm for Windows instead, run `nvm install 24.24.0` and then `nvm use 24.24.0`.

If Windows says a newer version is already installed, uninstall **Node.js** in Windows Settings > Apps first, then run the installer again.

## Part B: Supabase test project

### Create it
1. Sign in at <https://supabase.com/dashboard> and choose **New project**.
2. Name it `proposal-app-test`.
3. For the database password, use only letters and numbers, at least 24 characters. Symbols can break the connection address. Save it in a password manager.
4. Choose the region closest to you, create the project and wait until it is ready.

Free accounts can have two projects. You need one for testing and one for the live app.

### Turn off public sign-up
1. Open **Authentication**, then its sign-in settings (**Sign In / Providers**).
2. Turn off **Allow new users to sign up** and save.
3. Leave the **Email** provider on. People still need it to sign in.

### Fill in `.env.local`
1. In the project folder, copy `.env.example` and name the copy `.env.local`.
2. Fill in these lines:

| Line | Where to find it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Connect** button at the top of the project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Settings > API Keys**, starts with `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | **Settings > API Keys**, starts with `sb_secret_` |
| `SUPABASE_DB_URL` | **Connect > Session pooler**. Replace the password placeholder with your database password |
| `ALLOW_TEST_DATA` | `true`, for this test project only |

Use **Session pooler**, not Direct connection. Direct connections need IPv6, which many home networks do not have.

### Create the tables
Run `npm run db:migrate`. It should end with `Database is up to date.` It is safe to run again. Run it again after pulling a change that adds a file to `supabase/migrations/`.

## Part C: test accounts

Use two email addresses you can tell apart. No email is sent.

```
npm run user:create -- --email seller@example.com --name "Sam Seller" --role salesperson
npm run user:create -- --email approver@example.com --name "Ada Approver" --role approver
```

Each command shows a password once. Save it in your password manager.

## Part D: Resend and the sending subdomain

On 31 December 2026 the public nameservers of `reretooki.com` were `ns1.qservers.net` and `ns2.qservers.net`, so its records are edited at QServers. `mail.reretooki.com` already has a CNAME to the website. Leave it: Resend's records sit under names below it.

**Do not change or delete any existing record**, in particular the root A, AAAA, CNAME, NS and MX records. Do not buy a plan or add a card.

1. **Account.** At <https://resend.com> create a free account.
2. **Domain.** **Domains** > **Add Domain** > type `mail.reretooki.com`.
3. **Region.** Choose **Ireland (eu-west-1)** before adding it. Leave receiving, open tracking and click tracking off.
4. **Records.** Resend now lists the records (a DKIM record, an SPF pair and an MX, under names such as `send` and `resend._domainkey`). Copy them from that page only. Keep it open.
5. **QServers.** Sign in to QServers, open cPanel > **Zone Editor** > **Manage** next to `reretooki.com` (or the DNS Manager in the client area). For each record, **Add Record**, choose the same type, paste the name, value and, for MX, the priority. If the editor shows `.reretooki.com.` after the name field or adds it on saving, do not let it appear twice.
6. **Verify.** In Resend click **Verify**. It can take from minutes to a day. Wait for **Verified**.
7. **Key.** **API Keys** > **Create API Key**: permission **Sending access**, domain `mail.reretooki.com`. Copy it once.
8. **`.env.local`.** Open the file in your editor and set the values. Never paste them into a chat:
   - `RESEND_API_KEY=` the key
   - `EMAIL_FROM=Koya Proposal App <proposals@mail.reretooki.com>`
   - `EMAIL_DOMAIN_VERIFIED=true` (only when step 6 shows Verified)
   - `EMAIL_REPLY_TO=` your own inbox, needed while test accounts use `example.com` addresses
9. **Live test.** Restart the app, and send one approved test proposal whose client email is your own inbox. Check the sender, recipient, wording, link and that the attachment opens. Record its SHA-256 against the fingerprint on screen.

While the app runs on your computer the link in the email opens only on your computer, and no webhook can reach it, so the status stays Accepted until it is deployed or you record what Resend shows.

**After deployment:** add `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_DOMAIN_VERIFIED`, `APP_URL` (the site's https address) and a new random `CRON_SECRET` to Vercel; add one webhook in Resend for `https://<your-site>/api/webhooks/resend` with the events sent, delivered, delivery_delayed, bounced, complained, failed and suppressed; put its signing secret in Vercel as `RESEND_WEBHOOK_SECRET`; redeploy.

**Free plan:** 100 emails a day, 3,000 a month, 40 MB per email after encoding, 30 days of data.

## Part E: GitHub

The repository is public: <https://github.com/RereTooki/koya-proposal-app>. Anything pushed can be read by anyone, so before every push run `git status` and check that `.env.local` and `.env.live.local` are **not** listed.

## Part F: Anthropic key

The project owner uses the key from the Koya programme allowance; anyone else uses their own key or the stand-in in `README.md`. Do not add a card, buy credit or turn on auto-reload.

1. If Koya gave you a key, use it. If they invited you to an organisation, sign in at <https://platform.claude.com>, select that organisation, open **API keys** and create one named `proposal-app-test`. It is shown once.
2. Run `notepad .env.local`.
3. Fill in these two lines, with no quotes or spaces. Save and close.

```
ANTHROPIC_API_KEY=your-key
ANTHROPIC_MODEL=claude-sonnet-5-6
```

4. Check both without showing them. Each command should print `True`:

```powershell
Select-String -Path .env.local -Pattern '^ANTHROPIC_API_KEY=sk-ant-\S{20,}\s*$' -Quiet
```

```powershell
Select-String -Path .env.local -Pattern '^ANTHROPIC_MODEL=claude-sonnet-5-6\s*$' -Quiet
```

Do not put the key in `.env.live.local`. For the live app it is set in Vercel.

## Part G: live project and Vercel

Follow [DEPLOYMENT.md](DEPLOYMENT.md).

## Running the app

```
npm run dev
```

Open <http://localhost:3000>.

## Problems

| Message | What to do |
|---|---|
| `Required: {"node":"24.x"}` | Node 24 is not active. Repeat Part A in a new terminal |
| `This application is not configured yet` | A line in `.env.local` is missing. The terminal names it |
| `password authentication failed` | The password in `SUPABASE_DB_URL` is wrong. Reset it under **Connect** |
| `getaddrinfo ENOTFOUND` | You used Direct connection. Use Session pooler |
| `was edited after it was applied` | Undo the change to that migration file and add a new one |
| Supabase project is paused | Open it in the dashboard and choose restore. Free projects pause after about a week of low activity |
