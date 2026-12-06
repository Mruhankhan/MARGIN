# Deploying Margin

This guide covers a production deployment on Vercel with a managed PostgreSQL database. Any host that runs a Node.js 22 server works the same way: set the environment variables, run `npm run db:migrate`, then `npm run build` and `npm start`.

Nothing here is configured for you. Until each step is done, the matching feature tells users it isn't set up rather than pretending to work.

## 1. PostgreSQL

Margin needs PostgreSQL 14 or later. Neon, Supabase, Vercel Postgres, Amazon RDS and Google Cloud SQL all work.

1. Create a database and a user that owns it.
2. Copy the connection string, with TLS on (for most providers, add `?sslmode=require`). For serverless hosts, use the provider's **pooled** connection string (for example Neon's `-pooler` host or Supabase's port 6543), because each function instance opens its own small pool.
3. Set it as `DATABASE_URL`.

Production never falls back to a local file. If `DATABASE_URL` is missing, every page fails with an error that names the variable, and `/api/health` returns 503.

### Migrations

Migrations live in `src/server/db/migrations/` and are recorded in the `schema_migrations` table. `vercel.json` runs `npm run db:migrate` before every build, so a deployment never runs against an older schema. To run them by hand:

```bash
DATABASE_URL=postgres://… npm run db:migrate
```

Migrations only add; they never drop data. Use a separate database for each environment (production, preview, local). Test suites refuse to run against a database whose name doesn't mark it as a test database.

### Backups

Turn on your provider's automated backups with point-in-time recovery (Neon, Supabase and RDS all offer it), and keep at least 7 days. Before a release that adds a migration, take a manual snapshot. Test a restore into a separate database at least once, then point a copy of the app at it and check `/api/health`.

Uploaded contracts and supplier documents are stored in the database (up to 4 MB each), so database backups cover them.

## 2. Secrets

Generate two different random values and set them:

```bash
openssl rand -base64 32   # AUTH_SECRET: signs session and sign-in cookies
openssl rand -base64 32   # TOKEN_ENCRYPTION_KEY: encrypts stored mailbox tokens
```

- Changing `AUTH_SECRET` signs everyone out.
- Changing `TOKEN_ENCRYPTION_KEY` makes stored mailbox tokens unreadable, so every mailbox has to be connected again.
- Keep both in your host's secret store only. Never commit them; `.env*` files other than `.env.example` are ignored by git.

Also set `APP_URL` to the public address, for example `https://margin.example.com`, with no trailing slash. OAuth redirect URIs and invitation links are built from it, never from request headers.

## 3. Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/), create or choose a project.
2. Open **APIs & Services > OAuth consent screen**. Choose **External** (or **Internal** if only your Google Workspace domain should sign in), add the app name, support email and your domain, and add the scopes `openid`, `email` and `profile`.
3. Open **APIs & Services > Credentials > Create credentials > OAuth client ID**, with the type **Web application**.
4. Under **Authorized redirect URIs**, add:
   - `https://YOUR_DOMAIN/auth/google/callback` for sign-in
   - `https://YOUR_DOMAIN/app/integrations/mail/callback/gmail` if you'll connect Gmail
   - `http://localhost:3000/auth/google/callback` (and the Gmail one) on a separate development client, if you develop locally
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Sign-in uses the authorization code flow with PKCE, state and nonce checks (through the `openid-client` library). Only accounts with a verified Google email can sign in. A new account never joins an existing organization without an invitation.

While the consent screen is in **Testing**, only the test users you list can sign in. Publish it before inviting your team.

## 4. Supplier email (optional)

Margin sends RFQs and approved negotiation messages from a mailbox someone in your organization connects on the Integrations page, and checks it for supplier replies. Replies are never applied automatically; a person records them.

### Gmail

1. In the same Google Cloud project, open **APIs & Services > Library** and enable the **Gmail API**.
2. On the OAuth consent screen, add the scopes `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/gmail.readonly`. These are restricted scopes: an **External** app used outside your own Workspace needs Google's verification before people outside your test users can connect. An **Internal** app in Google Workspace doesn't.
3. Make sure the Gmail redirect URI from step 3 is on the OAuth client.

### Outlook / Microsoft 365

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), open **App registrations > New registration**.
2. For supported account types, choose your organization only (then set `MICROSOFT_TENANT_ID` to your tenant ID) or any organization and personal accounts (leave `MICROSOFT_TENANT_ID` empty).
3. Add the redirect URI `https://YOUR_DOMAIN/app/integrations/mail/callback/outlook` with the platform **Web**.
4. Under **API permissions**, add the delegated Microsoft Graph permissions `offline_access`, `openid`, `email`, `User.Read`, `Mail.Send` and `Mail.Read`. Grant admin consent if your tenant requires it.
5. Under **Certificates & secrets**, create a client secret. Set `MICROSOFT_CLIENT_ID` (the application ID) and `MICROSOFT_CLIENT_SECRET`. Note the secret's expiry date; replace it before it expires.

Mailbox tokens are encrypted with `TOKEN_ENCRYPTION_KEY` (AES-256-GCM) before they're stored.

### Reply checking

`vercel.json` schedules `/api/cron/mail-sync` once a day, which is the most Vercel's Hobby plan allows. On Pro you can change the schedule, for example to every 15 minutes (`*/15 * * * *`). People can also press **Check for replies** at any time.

Set `CRON_SECRET` (for example `openssl rand -hex 32`). Vercel sends it to the cron route automatically; the route refuses any request without it. On another host, call `GET /api/cron/mail-sync` with the header `Authorization: Bearer $CRON_SECRET` from your scheduler.

## 5. Other optional integrations

- **OpenCorporates company lookup:** set `OPENCORPORATES_API_TOKEN`. The lookup then appears on the Add supplier page. Imported companies get an "Unclassified" category until someone sets categories.
- **Claude:** set `ANTHROPIC_API_KEY` and `MARGIN_MODEL` (a Claude model id). Claude then handles command understanding, quote extraction and message drafting. Without them, or with `MARGIN_LLM=off`, the deterministic rules engine does the same jobs. Supplier text is always treated as untrusted data and can never change policies or permissions.

## 6. Deploy on Vercel

1. Import the repository in Vercel. The framework is detected as Next.js; `vercel.json` sets the build command to `npm run db:migrate && npm run build`.
2. Under **Settings > Environment Variables**, add the variables from `.env.example` for **Production**. If you use preview deployments, give them their own database and OAuth redirect URIs, or don't give them `DATABASE_URL` so they fail safely.
3. Under **Settings > General**, set the Node.js version to 22.x.
4. Deploy. The build fails, by design, if `DATABASE_URL` is missing or a migration fails.
5. Open `https://YOUR_DOMAIN/api/health`. It should return `{"status":"ok","database":"ok"}`.
6. Sign in with Google. The first account creates your organization and becomes its administrator. Invite everyone else from **People**.

Uploads are limited to 4 MB per file because Vercel functions accept request bodies up to 4.5 MB.

### Shipping a change to production

Vercel builds production from `main`. If the same commit is pushed to `main` and to another branch within a few seconds, Vercel can build it only once, as a preview, and production keeps the older version. Push `main` on its own, wait for the Vercel check on the commit to pass, and push other branches afterwards. To confirm what is live, compare the commit on the production deployment in Vercel's **Deployments** list with `git rev-parse origin/main`. If production is behind, open the newest `main` deployment there and choose **Promote to Production**.

## 7. Health check and monitoring

- `GET /api/health` returns 200 when the database answers and every migration is applied, and 503 otherwise (`migrations_pending` or `unreachable`). It reveals no configuration. Point an uptime monitor at it (Vercel's checks, Better Stack, UptimeRobot or similar) and alert on two consecutive failures.
- The server writes one JSON line per event to stdout and stderr, with tokens, secrets, cookies and database passwords redacted. On Vercel, see them under **Logs**, or add a log drain to send them to your logging service. Alert on `"level":"error"` lines, in particular `server action failed`, `health check failed` and `postgres pool error`.
- The in-app audit log (**Activity**) records who did what, when and under which authority, and can be exported as CSV from **Reports**.

## 8. Security settings already in place

- Content Security Policy with per-request nonces on signed-in pages, HSTS, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and `Cross-Origin-Opener-Policy`.
- Session cookies are `HttpOnly`, `Secure` and `SameSite=Lax`, with the `__Host-` prefix in production. The database stores only a hash of each session token. Sessions expire after 7 idle days and 30 days at most.
- Sign-in, invitations, uploads, lookups and reply checks are rate limited in the database, so limits hold across server instances.
- Server actions check the request origin; route handlers that change state check it explicitly.

## Checklist

- [ ] PostgreSQL created, pooled connection string in `DATABASE_URL`, automated backups on
- [ ] `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `APP_URL` set
- [ ] Google OAuth client created, redirect URIs added, consent screen published
- [ ] `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` set
- [ ] Optional: Gmail API enabled and scopes added, or Microsoft app registered
- [ ] Optional: `CRON_SECRET`, `OPENCORPORATES_API_TOKEN`, `ANTHROPIC_API_KEY` and `MARGIN_MODEL`
- [ ] Deployed; `/api/health` returns `ok`
- [ ] First administrator signed in; uptime monitor and log alerts set up
