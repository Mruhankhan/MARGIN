# Margin development handoff

Status as of December 2026. This document describes what is built, how it fits together and what is left. If it disagrees with the code, the code is right and this file needs fixing.

## Stack

- Next.js 15 (App Router), React 19, TypeScript in strict mode
- PostgreSQL through `pg` in production. Local development without `DATABASE_URL` and the default test run use PGlite, an embedded PostgreSQL, so every environment runs the same SQL dialect.
- `openid-client` for Google sign-in
- zod at every input boundary, vitest for tests, Playwright for the browser test
- Optional Anthropic SDK for language tasks, with a deterministic fallback for every call

## Layout

```
src/
  middleware.ts            Security headers and CSP nonces; turns away /app requests without a session cookie
  app/
    page.tsx               Marketing site
    login/, signup/        Google sign-in pages
    auth/google/           OAuth start and callback routes; auth/signout
    onboarding/            Create an organization (first sign-in without an invitation)
    invite/[token]/        Accept an invitation
    select-organization/   Choose between organizations when a person belongs to several
    api/health, api/cron/  Health check; scheduled mail sync
    app/                   The application
      actions/             Server actions, one file per area; all go through run() in result.ts
      <area>/page.tsx      One folder per navigation item
      documents/[id]/      Authorized file download
      integrations/mail/   Mailbox OAuth connect and callback routes
      reports/export/      CSV export
  components/              ui.tsx (server-safe primitives), client/ (forms, tables, charts, shell)
  server/
    db/                    client.ts (Db interface, pg and PGlite drivers, transactions), migrations/
    auth/                  google.ts (OIDC), session.ts, rbac.ts (roles and permissions)
    security/              crypto.ts (sealing, AES-GCM), rate-limit.ts, origin.ts
    domain/                Pure logic, no I/O: policy, negotiation, scoring, comparison, contracts, quotes, opportunities, security
    services/              Data access plus permission checks; every function takes a Ctx
    agents/                Agent registry and the command orchestrator
    integrations/          llm/ (anthropic, deterministic), mail/ (Gmail, Outlook), discovery/ (OpenCorporates), registry.ts
  styles/                  app.css (application), site.css (marketing and auth)
tests/                     vitest suites; fixtures/ holds test-only data; fake-oidc.ts and fake-gmail.ts stand in for Google
e2e/smoke.ts               Browser test of the production build
scripts/                   migrate.ts, reset-db.ts
```

## Accounts, organizations and sessions

- **Sign-in:** Google OpenID Connect only, through `openid-client`: authorization code with PKCE, `state` and `nonce`. The in-flight values live in a sealed, HttpOnly cookie that expires after 10 minutes. Only verified Google emails are accepted.
- **Identities:** a login identity is an `accounts` row keyed by Google's `sub`, so the same person can't end up with two accounts, and a second Google account can't claim an address that's already registered. A membership in an organization is a `users` row, unique per organization.
- **Joining:** a new account with no invitation goes to onboarding and creates its own organization as its administrator. It never joins an existing organization by email domain or any other guess. Everyone else joins by invitation.
- **Invitations:** the token is random, stored only as a hash, single use, tied to the invited email and expires after 7 days. If a mailbox is connected the invitation is emailed; otherwise the link is shown for the inviter to send.
- **Sessions:** the cookie holds a random token; the database holds its SHA-256 hash. Sessions expire after 7 idle days and 30 days at most. Each request reloads the membership, so suspending or removing someone takes effect on their next request.

## Roles and approvals

| Role | Can do |
|---|---|
| Administrator | Everything, including people, policies and integrations |
| Procurement manager | Suppliers, sourcing, negotiations, contracts; approves within their limit |
| Buyer | Raises requests, runs sourcing and negotiations; can't approve |
| Finance approver | Approves commitments within their limit, verifies payment details, sends approved messages |
| Viewer | Reads suppliers |

- Only administrators change roles and limits. Nobody can change their own role, limit or status, and the only active administrator can't be demoted, suspended or removed.
- Purchase requests carry a value (the budget, or quantity times the estimated unit price). Above the organization's maximum they are refused. At or below the automatic-approval threshold they are approved and the decision is audited. Otherwise they wait for a person whose role and limit cover them.
- The person who asked for something can never approve it. Commitments without an amount need an administrator.
- Decisions are a compare-and-set inside a transaction, so two approvers acting at once can't both win. Approvals that send a message are claimed first, then sent, then marked approved, so a message is never sent twice.

## How a request flows

1. `middleware.ts` turns away `/app/*` requests without a session cookie and sets security headers.
2. The page or action calls `requireCtx()`, which validates the session and builds a `Ctx` (user, organization, role, permissions, approval limit).
3. Server actions wrap their work in `run(fn, paths)`. It turns known errors into a message for the form, logs anything else, revalidates the listed paths and, when the action names a destination, redirects on the server.
4. Services call `assertCan(ctx, permission)` and scope every query by `ctx.orgId` (`WHERE org_id = ? AND id = ?` for lookups). Pages load records through `loadOr404`, so a missing or other-organization record returns 404.
5. Anything that commits money, sends a message or changes a supplier's payment details goes through `authorize()` in `domain/policy.ts`, which returns allow, needs approval, escalate or deny.
6. Every state change writes an `audit_events` row through `recordAudit()`.

## Email

- Gmail (Gmail API) and Outlook (Microsoft Graph) mailboxes are connected per organization through OAuth with PKCE. Tokens are encrypted with AES-256-GCM under `TOKEN_ENCRYPTION_KEY` and bound to the connection.
- `sendEmail()` never throws. It records `sent` with the provider's message ID, `failed` with the reason, or `not_sent` when no mailbox is connected. The interface shows exactly that, and failed messages can be retried.
- Reply sync stores only messages from known supplier addresses. A person reviews each one and records it as a supplier response; nothing is applied automatically, and supplier text never changes policy or permissions.

## Language model

`integrations/llm/index.ts` uses Claude only when `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) and `MARGIN_MODEL` are set and `MARGIN_LLM` isn't `off`. Otherwise the deterministic provider answers. Claude handles command intent, quote extraction and message drafting; output is validated with zod and numbers are re-checked by domain code. No model reasoning is stored or shown.

## Purchase orders

- An order is requested from a supplier's page or, after an award is approved, from the sourcing event ("Raise purchase order", which takes the awarded quotation's price, quantity, freight and terms). Either way it becomes an approval; the PO is created and numbered (`PO-5001`…) only when someone whose limit covers it approves.
- `/app/orders` lists every order with received and outstanding quantities. `/app/orders/[id]` holds:
  - the printable order document (the print styles show only the document);
  - the supplier's acknowledgement (their reference and confirmed date);
  - emailing to the supplier's contact, recorded honestly;
  - receipts with discrepancy notes (a note is required when units are defective);
  - cancellation: with nothing received the order is `cancelled` and leaves spend; with part received the remainder is cancelled (`closed_short`), and the order's value drops to what arrived, keeping `original_total`.
- Spend, price history, opportunity detection and duplicate checks exclude cancelled orders.

## Guided tour and help

- Tutorials are defined once in `src/shared/tutorials.ts`: the full tour (six parts) and one guide each for Requests, Suppliers, Negotiations, Contracts and Approvals. Each step names a page (`route`) and an element (`target`, matched against a `data-tour` attribute on that page).
- `src/components/client/tour.tsx` runs them: it navigates to the step's page, scrolls the element into view, follows it as the page moves, and places the card beside it (a bottom or top sheet on phones). Steps with `clickToAdvance` wait for a real click on the spotlighted link. Optional steps are skipped when their element isn't on screen; others fall back to a centred card.
- The tour only navigates and explains. Never add a step that submits a form, sends a message, approves or signs. Examples inside a step are labelled and never written to the database.
- Progress is stored per membership in `tutorial_progress` (migration `0002_tutorials`) through `saveTutorialAction`. The tour opens on a member's first visit; finishing or skipping it is remembered. Help in the top bar and the Learn Margin page (`/app/learn`) restart, continue or replay any tutorial.
- To add a step, add a `data-tour` attribute to the element and a step to the chapter. `tests/tutorials.test.ts` checks the definitions; `e2e/smoke.ts` walks the first-login tour.

## Testing

| Suite | What it covers |
|---|---|
| `tests/policy`, `negotiation`, `contracts` | Domain rules: authority levels, prohibited clauses, the negotiation state machine, clause review |
| `tests/procurement`, `services` | Service behaviour, permissions, tenant isolation |
| `tests/workflows` | Request routing, approvals, concurrent decisions, email delivery states and retries, reply sync |
| `tests/records` | Purchase orders, deliveries, documents, contract files |
| `tests/scenarios` | Scenarios through server actions and routes: sign-up to first request, invitations, approvals across two people, tenant isolation, unauthorized actions, expired sessions, invalid and reused invitations, duplicate accounts, tampered ID tokens |
| `tests/reads` | Every list and report query, with and without data |
| `e2e/smoke.ts` | The production build in Chromium, signed in through a local OpenID provider |

`npm test` runs on PGlite; `npm run test:pg` runs the same tests on a real PostgreSQL server (124 as of this round; see `docs/PRODUCTION_TEST_RESULTS.md` for current numbers). Neither touches a database whose name doesn't contain `test`. In tests, Google and Gmail are replaced by `tests/fake-oidc.ts` (an OpenID provider on localhost that signs RS256 tokens and checks PKCE) and `tests/fake-gmail.ts`. The application never uses either.

## Verification done

- `npm run typecheck`, `npm run lint` and `npm run build` pass.
- `npm test`: 109 tests in 9 files pass on PGlite. `npm run test:pg`: the same 109 pass on PostgreSQL 16.
- `npm run e2e`: 40 checks pass against the production build on PostgreSQL 16, twice in a row. The browser test found bugs the unit tests didn't (H10, H11 and M11 in `docs/AUDIT.md`).
- Not verified here, because no credentials were available: real Google sign-in, Gmail, Outlook, OpenCorporates and the Claude API. Their code paths are tested against local stand-ins that follow each provider's protocol.

## Known gaps

- **ERP and market data:** no ERP connectors or market price feeds. Market views use only the organization's own quotes and orders.
- **Reply checking frequency:** Vercel's Hobby plan runs the scheduled sync once a day. People can check on demand, and Pro plans can schedule it more often.
- **File storage:** files are kept in PostgreSQL, 4 MB each. Larger files or high volumes would call for object storage.
- **Approval emails and server-side pagination:** see P-M9 and P-M10 in `docs/PRODUCTION_READINESS_AUDIT.md`, and `docs/REMAINING_BLOCKERS.md`.
- **Navigation feedback:** with the loading boundary removed (H10 in the audit), moving between pages shows no skeleton while the next page loads.
- **Accessibility:** charts have a table view and keyboard-focusable points. There has been no full screen-reader audit.
