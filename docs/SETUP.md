# Setup guide

Written for someone doing this for the first time. Do the steps in order. Each part says when it is needed.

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
| At Phase 6 (verify the domain early) | Part D: Resend and `mail.reretooki.com` |
| After Phase 1 | Part E: GitHub |
| Before Phase 3 | Part F: Anthropic key |
| After Phase 2 | Part G: Supabase live project and Vercel |

## Part A: Node 24

1. Go to <https://nodejs.org/en/download>.
2. Choose **v24 (LTS)**, **Windows**, **x64**, then download the **Windows Installer (.msi)**.
3. Run it and keep the default choices. It replaces your current Node 25.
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

## Part D: Resend and the sending subdomain (Phase 6; do not start yet)

Each click will be given at the time. Outline:

1. Create a free account at <https://resend.com>.
2. Under **Domains**, add `mail.reretooki.com`.
3. Confirm who runs DNS for `reretooki.com`. On 30 December 2026 its public nameservers were `ns1.qservers.net` and `ns2.qservers.net`, so records are likely added in the QServers DNS editor. Check again before changing anything.
4. Add exactly the records Resend shows. Do not edit or delete existing records.
5. Click **Verify**. It can take minutes or hours, so verify early.
6. Create an API key and put it in `.env.local`.
7. After the app is deployed, add one webhook pointing to it and copy its signing secret.

**Free plan:** 100 emails a day, 3,000 a month, attachments included.

## Part E: GitHub

Exact commands are given at the end of each phase. Before every push, run `git status` and check that `.env.local` is **not** listed.

## Part F: Anthropic key

Use the key from the Koya programme allowance. Do not add a card, buy credit or turn on auto-reload.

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

Do not put the key in `.env.live.local`. It goes in Vercel only when Phase 3 is released.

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
