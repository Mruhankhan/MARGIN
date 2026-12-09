# Running Margin in production

This is the launch and operations runbook. Step-by-step provider setup (Google Cloud, Microsoft Entra, Vercel screens) is in [DEPLOYMENT.md](DEPLOYMENT.md); provider-by-provider status is in [INTEGRATION_SETUP.md](INTEGRATION_SETUP.md).

## Environments

| | Development | Preview | Production |
|---|---|---|---|
| Where | `npm run dev` on a laptop | Vercel preview deployment of a branch | Vercel production deployment of `main` |
| Database | Embedded PGlite in `data/pglite/`, or a local PostgreSQL via `DATABASE_URL` | **Its own PostgreSQL database**, never production's | Managed PostgreSQL 14+ with backups |
| Google OAuth client | A development client with `http://localhost:3000/auth/google/callback` | A separate client (or none, so sign-in is disabled) | The production client with only production redirect URIs |
| Mailboxes, Claude, OpenCorporates | Optional | Leave unset | As needed |
| `APP_URL` | `http://localhost:3000` | Unset (falls back to the preview host) | The public address, e.g. `https://app.margin.example` |

**Check before the next push:** in Vercel, under Settings > Environment Variables, confirm that `DATABASE_URL` for **Preview** is either empty or a different database from **Production**. `vercel.json` runs `npm run db:migrate` before every build, so a preview build that shares the production database would apply an unmerged branch's migrations to production. Migrations in this repository are additive, but this must still be separated before launch.

## Required configuration

| Variable | Purpose | How to create it |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string (use the provider's pooled URL on serverless) | From Neon, Supabase, RDS or similar; require TLS (`sslmode=require`) |
| `APP_URL` | Public base URL for OAuth redirects, links in emails, sitemap and social previews | Your domain, no trailing slash |
| `AUTH_SECRET` | Seals the short-lived sign-in flow cookie (PKCE verifier, state, nonce). Sessions are random tokens stored hashed, not signed with it. | `openssl rand -base64 32` |
| `TOKEN_ENCRYPTION_KEY` | Encrypts stored mailbox tokens (AES-256-GCM) | `openssl rand -base64 32`, different from `AUTH_SECRET` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in | Google Cloud Console |
| `CRON_SECRET` | Protects the scheduled reply check | `openssl rand -hex 32` |

Optional: `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`, `OPENCORPORATES_API_TOKEN`, `ANTHROPIC_API_KEY`, `MARGIN_MODEL`, `MARGIN_LLM`, `DATABASE_POOL_MAX`, `DATABASE_STATEMENT_TIMEOUT_MS`.

Rotating `AUTH_SECRET` only interrupts sign-ins in progress; it does **not** end existing sessions. To sign everyone out (for example after a suspected compromise), delete the sessions: `DELETE FROM sessions;`. Rotating `TOKEN_ENCRYPTION_KEY` makes stored mailbox tokens unreadable, so mailboxes must be reconnected. `/api/health` returns 503 `config_incomplete` if a required setting is missing in production (the log line names it). Keep both in a password manager, and never in the repository.

## OAuth redirect URIs (production)

- Sign-in: `https://YOUR_DOMAIN/auth/google/callback`
- Gmail: `https://YOUR_DOMAIN/app/integrations/mail/callback/gmail`
- Outlook: `https://YOUR_DOMAIN/app/integrations/mail/callback/outlook`

## Database

- **Migrations** live in `src/server/db/migrations/`, run in order inside transactions under an advisory lock, and are recorded in `schema_migrations`. A shipped migration is never edited; changes go in a new file. Every migration so far is additive (new tables, nullable columns, widened checks). `GET /api/health` returns 503 with `migrations_pending` if the running code expects a migration that hasn't run.
- **Connections:** each server instance keeps a small pool (`DATABASE_POOL_MAX`, default 5) with a statement timeout (default 15 s). On Vercel, use the provider's connection pooler (Neon's pooled host, Supabase's transaction pooler) so many short-lived instances don't exhaust connections.
- **Tenant isolation** is enforced in the service layer: every query is scoped by `org_id`. Don't add queries outside `src/server/services` without that scope.
- **Files** (contracts, supplier documents, request attachments) are stored in the `documents` table as `bytea`, 4 MB each. They're as durable and private as the database and are included in its backups. Nothing is written to the serverless filesystem. At high volume, move file bodies to private object storage (S3, R2 or GCS with signed URLs) and keep the metadata in PostgreSQL.

## Backups and recovery

1. **Turn on the provider's point-in-time recovery.** Neon has history retention, Supabase Pro has PITR, and RDS has automated backups. Keep at least 7 days, and 30 for production.
2. **Take a daily logical backup outside the provider**, so you can recover even if the provider account is lost:
   `pg_dump --format=custom --no-owner "$DATABASE_URL" > margin-$(date +%F).dump`
   Store it encrypted in a separate account, and keep 30 days.
3. **Test a restore every quarter** into a scratch database:
   `createdb margin_restore && pg_restore --no-owner -d margin_restore margin-YYYY-MM-DD.dump`
   then point a local build at it and open `/api/health`.
4. Recovery point: up to 24 hours from the logical backup, or minutes with PITR. Recovery time: under an hour for a database of a few GB.

## Deploying and rolling back

- `main` deploys to production. Push `main` alone and wait for its Vercel check before pushing other branches (see DEPLOYMENT.md, "Shipping a change to production").
- **Rollback:** in Vercel's Deployments list, open the previous production deployment and choose **Instant Rollback**. Because migrations are additive, older code runs against the newer schema. Never roll back by dropping columns; write a new forward migration instead.
- After every deploy, check `https://YOUR_DOMAIN/api/health` for `{"status":"ok","database":"ok"}` and sign in once.

## Monitoring and errors

- Every server error (page, route, server action, middleware) is written by `src/instrumentation.ts` as one JSON line: `{"level":"error","msg":"request failed","route":…,"digest":…}`. The digest matches the reference shown to the person on screen, so a support message can be traced to the log line.
- Logs are redacted (tokens, cookies, passwords, API keys and database credentials are removed) and never include request bodies.
- **Set up before launch:**
  - A Vercel log drain to your log or error tool (Better Stack, Datadog, Axiom or similar), with alerts on `"level":"error"`.
  - An uptime monitor on `/api/health`, alerting after two failures in a row.
  - An alert on the `"mailbox needs reconnecting"` warning.

## Scheduled work

- `/api/cron/mail-sync` checks connected mailboxes for supplier replies. On Vercel Hobby it runs once a day; on Pro, change the schedule in `vercel.json` (for example `*/15 * * * *`). People can also press **Check for replies**.

## Security settings in place

- **Headers:** a nonce-based Content Security Policy (with `strict-dynamic`) on every server-rendered page, HSTS, `X-Frame-Options: DENY`, `nosniff`, and referrer and permissions policies.
- **Cookies:** sessions are `HttpOnly`, `Secure` in production and `SameSite=Lax`, with idle and absolute expiry. Sign-in state lives in a sealed cookie.
- **Rate limits** are stored in PostgreSQL and hold across instances: sign-in, organization creation, invitations, uploads, registry lookups, AI commands and reply checks.
- **Search engines:** `robots.txt` disallows `/app`, `/auth`, `/invite`, `/api`, `/onboarding` and `/select-organization`.

## Custom domain and HTTPS

1. In Vercel, under Settings > Domains, add the domain and set the DNS records it shows. Vercel issues and renews the TLS certificate.
2. Set `APP_URL` to the new address, and add the new redirect URIs to the Google (and Microsoft) OAuth clients.
3. Redeploy. Keep the old `vercel.app` redirect URIs until no one uses the old address.

## Launch checklist

- [ ] Preview and production use different databases (see the top of this page).
- [ ] Production database has PITR on, and a daily `pg_dump` runs and has been test-restored once.
- [ ] All required variables are set for Production; secrets are in a password manager.
- [ ] The Google OAuth consent screen is **published** (not Testing), with the production redirect URIs.
- [ ] A log drain with error alerts and an uptime monitor on `/api/health` are set up.
- [ ] A custom domain and `APP_URL` are set (optional, but recommended before inviting customers).
- [ ] Each integration you advertise is tested against the real provider (see INTEGRATION_SETUP.md).
- [ ] Terms of service, privacy policy and a support contact are published (not part of this repository).
