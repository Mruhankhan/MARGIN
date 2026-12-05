# Meridian development handoff

Status as of December 2026. This document describes what is built, how it fits together and what is left. If it disagrees with the code, the code is right and this file needs fixing.

## Stack

- Next.js 15 (App Router), React 19, TypeScript in strict mode
- SQLite through Node's built-in `node:sqlite` (Node 22.5 or later). It is externalised in `next.config.ts`.
- zod for every input boundary, vitest for tests
- Optional Anthropic SDK for language tasks, with a deterministic fallback for every call

## Layout

```
src/
  app/
    page.tsx               Marketing site
    login/, demo/          Sign-in and demo request
    app/                   The application (gated by middleware.ts and requireCtx)
      actions/             Server actions, one file per area; all go through run() in result.ts
      <area>/page.tsx      One folder per navigation item
      reports/export/      CSV export route
  components/
    ui.tsx                 Server-safe primitives (Panel, Badge, Metric, Notice, Provenance...)
    client/                Client components: DataTable, ActionForm, charts, shell, site nav, public forms
  server/
    db/                    schema.ts, client.ts (db() helper), seed.ts (fictional demo data)
    auth/                  password hashing, sessions, RBAC (rbac.ts)
    domain/                Pure logic, no I/O: policy, negotiation, scoring, comparison, contracts,
                           quotes, opportunities, security
    services/              Data access + permission checks; every function takes a Ctx
    agents/                Agent registry and the command orchestrator
    integrations/          LLM providers (anthropic, deterministic), sandbox email, connector registry
  styles/                  app.css (application), site.css (marketing and auth)
tests/                     vitest suites against an in-memory seeded database
scripts/reset-db.ts        npm run db:reset
```

## How a request flows

1. `middleware.ts` turns away requests to `/app/*` without a session cookie.
2. The page or action calls `requireCtx()`, which loads the session and builds a `Ctx` (user, org, role, permissions, approval limit).
3. Server actions wrap their work in `run(fn, paths)`. It converts `ForbiddenError`, `NotFoundError`, `ValidationError` and `InvalidTransitionError` into a user-facing `ActionResult`, and revalidates the listed paths.
4. Services call `assertCan(ctx, permission)` and scope every query by `ctx.orgId`.
5. Anything that commits money, sends a message or changes a supplier's payment details goes through `authorize()` in `domain/policy.ts`. It returns allow, needs approval, escalate or deny, with the violations that caused it.
6. Every state change writes an `audit_events` row through `recordAudit()`.

## Controls

| Control | Where |
|---|---|
| RBAC: five roles, permissions per role | `server/auth/rbac.ts`, `services/context.ts` |
| Tenant isolation: every query filtered by org | services; covered by the "tenant isolation" tests |
| Approval limits, no self-approval | `services/approvals.ts` |
| Authority levels 1 to 4 (4 is never granted to the AI) | `domain/policy.ts` |
| Prohibited clauses (exclusivity, auto-renewal and others) | `domain/policy.ts`, `domain/contracts.ts` |
| Prompt-injection defence: supplier text is scanned, flagged, wrapped as untrusted and never treated as instructions | `domain/security.ts`; the LLM system prompt in `integrations/llm/anthropic.ts` |
| Payment detail changes held until verified | `services/suppliers.ts` |
| Duplicate request and purchase order detection | `domain/security.ts`, `services/procurement.ts` |
| Emergency stop: halts AI-initiated sends and commitment steps | `services/policies.ts`; checked in `authorize()` |
| CSV export neutralises spreadsheet formulas | `app/app/reports/export/route.ts` |

## The Supplier B scenario (Northgate, NEG-101)

These are seeded values and are reproduced by the "Supplier B negotiation scenario" tests.

- The incumbent (Halvorsen Castings) charges $12.00. The target is $10.50 and the maximum is $11.25, at 10,000 units a month for 12 months.
- Rounds: Northgate $11.80, Meridian $10.40, Northgate $11.45, Meridian $10.85, Northgate $11.20.
- $11.20 is within the price authority, but Northgate attached exclusivity and automatic renewal. Both are prohibited, so the negotiation is escalated and an approval is created.
- Savings at $11.20 are ($12.00 − $11.20) × 120,000 = $96,000 a year.

## Language model

`integrations/llm/index.ts` picks the Claude provider only when `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) and `MERIDIAN_MODEL` are both set and `MERIDIAN_LLM` is not `off`. Otherwise the deterministic provider answers.

- Claude handles three tasks: command intent, quote extraction and message drafting. Contract clause analysis is deterministic. Output is schema-validated with zod, and extracted numbers are re-checked by domain code.
- Requests enable the server-side refusal fallback beta. A refusal, an API error or unparseable output falls back to the deterministic provider.
- No model chain-of-thought is stored or shown. Agent activity shows steps and results only.

The Claude path has not been exercised against the live API in this environment, because no key was available. Tests run with `MERIDIAN_LLM=off`.

## Integrations

Only two are real:

- **Sandbox email:** `integrations/email.ts` accepts a message, records it in Meridian as a sandbox send and never delivers it.
- **Claude:** as described above.

Gmail, Outlook, ERP and supplier directory connectors are listed on the Integrations page as not connected. Their adapters declare an interface and report "not configured". No market price feed exists, so market intelligence only shows prices from the workspace's own quotes and orders.

## Verification done

- `npm run typecheck`, `npm run lint`, `npm test` (68 tests in 5 files) and `npm run build` all pass.
- The production build was driven in Chromium:
  - Sign in through the account picker.
  - The buyer (Sam) is blocked on every approval, with the reason shown.
  - Switch to Priya and approve the Kestrel bridge order.
  - Switch to Alex, activate the emergency stop, see the banner, then release it.
  - Light, dark and phone-size screenshots of the marketing page, Command Center, the negotiation workspace, Approvals, Policies and Supplier Discovery.

## Known gaps and next steps

- **Not-found status:** a missing record renders the not-found screen, but the HTTP status is 200 rather than 404. The app has a streaming `loading.tsx`, so the status is sent before the page decides.
- **Email and ERP:** real email delivery (Gmail/Outlook OAuth) and ERP sync are not built.
- **Profile editing:** there is no self-service profile editing.
- **Database:** SQLite suits one server. The data access goes through `db()` in `server/db/client.ts`, so moving to Postgres changes that file and the SQL dialect, not the callers.
- **Rate limits:** the sign-in throttle and the demo request throttle are in memory, per process.
- **Accessibility:** charts include a "Show table" view and keyboard-focusable points. There has been no full screen-reader audit.
