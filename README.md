# Margin

Margin is a procurement and commercial operations platform for companies that buy from many suppliers. A team records its suppliers, raises purchase requests, runs sourcing events, negotiates within limits a person approves, reviews contracts and tracks supplier performance. Every commitment waits for a person with the authority to approve it, and every change is written to an audit log.

The marketing site, the application and its backend are one Next.js project.

## Run it locally

Requires Node.js 22.5 or later.

```bash
npm install
npm run dev          # http://localhost:3000
```

Without `DATABASE_URL`, development uses an embedded PostgreSQL (PGlite) stored in `data/pglite/`. It starts empty and migrates itself on first use. To use a real PostgreSQL server instead, set `DATABASE_URL` in `.env.local` and run `npm run db:migrate`.

Sign-in uses Google only. To sign in locally, create an OAuth client as described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#google-sign-in), add `http://localhost:3000/auth/google/callback` as a redirect URI, and put the client ID and secret in `.env.local`. The first person to sign in creates an organization and becomes its administrator; everyone else joins by invitation.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` then `npm start` | Production build and server |
| `npm run db:migrate` | Apply database migrations to `DATABASE_URL` (runs before every Vercel build) |
| `npm run db:reset` | Delete the local embedded development database (never touches `DATABASE_URL`) |
| `npm test` | Unit, service and scenario tests on an in-memory PostgreSQL (PGlite) |
| `npm run test:pg` | The same tests against a real PostgreSQL server (`TEST_DATABASE_URL`) |
| `npm run e2e` | Browser test of the production build (see below) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, strict |

### End-to-end test

`npm run e2e` starts the production build with a local stand-in for Google's OpenID provider, then drives Chromium through sign-up, organization setup, a supplier, a purchase request, an invitation, a second person's approval and an outsider's attempt to open the request. It also checks security headers, that every page renders and that the browser console stays clean.

```bash
npm run build
E2E_DATABASE_URL=postgres://user:pass@localhost/margin_e2e npm run e2e
```

The database name must contain `e2e`, because the test wipes it. Screenshots go to `test-results/e2e/`. Install a browser first with `npx playwright install chromium` if you don't have one.

## Configuration

Copy `.env.example` to `.env.local`. In production, `DATABASE_URL`, `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `APP_URL`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are required. Everything else turns on an optional integration. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) covers each one.

## What works and what needs credentials

- **Built and tested:** Google sign-in, organizations, invitations, roles and approval limits, purchase requests (editable before sourcing, with attachments) routed by policy, sourcing events, proposal comparison, awards, purchase orders raised from an award or a supplier (printable order document, supplier acknowledgement, emailing, cancellation and closing short), receipts with discrepancy notes, supplier performance from those records, negotiations with policy checks, contract review (PDF, DOCX and text), supplier documents, approvals, notifications, the audit log, the guided tour, tenant isolation and CSV export.
- **Built, needs your credentials to run:** sending and receiving supplier email through Gmail or Outlook, company lookup through OpenCorporates, and Claude for language tasks. Until they are configured, the Integrations page says so, and nothing claims an email was sent. Gmail for customers outside your own Workspace also needs Google's verification of its restricted scopes.
- **Not built:** ERP connectors and market price feeds. Market views use only prices from your own quotes and orders.

Further reading:

- [docs/PRODUCTION_READINESS_AUDIT.md](docs/PRODUCTION_READINESS_AUDIT.md): the current audit, and what was fixed
- [docs/REMAINING_BLOCKERS.md](docs/REMAINING_BLOCKERS.md): what's left before a public launch
- [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md): environments, backups, rollback and monitoring
- [docs/INTEGRATION_SETUP.md](docs/INTEGRATION_SETUP.md): each integration's status and how to verify it
- [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md) and [docs/PRODUCTION_TEST_RESULTS.md](docs/PRODUCTION_TEST_RESULTS.md)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): provider setup, step by step
- [docs/DEVELOPMENT_HANDOFF.md](docs/DEVELOPMENT_HANDOFF.md): architecture
- [docs/AUDIT.md](docs/AUDIT.md): the first audit, kept for history
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)
