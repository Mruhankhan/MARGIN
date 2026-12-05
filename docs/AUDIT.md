# Margin production-readiness audit

Audit of the repository as it stood at commit `9f2d21f` (the demonstration build), before the production work. Each finding lists where it was and what was done about it. "Fixed" items are covered by the changes described in `docs/DEVELOPMENT_HANDOFF.md`.

## Critical

| # | Finding | Where | Resolution |
|---|---|---|---|
| C1 | Anyone could sign in to the demonstration organization with a published shared password (`margin-demo`), and every account used it. | `server/db/seed.ts`, `/login` | Fixed. Passwords and demo accounts are removed; sign-in is Google OpenID Connect only. |
| C2 | Any signed-in user could become any other user in their organization through the demo user switcher, bypassing segregation of duties. | `auth/session.ts` `switchDemoUser`, app layout | Fixed. The switcher and its action are deleted. |
| C3 | The database lived on the serverless function's temporary disk. Every cold start re-seeded it, each instance had its own copy, and sessions, approvals and audit records were lost or diverged between instances. | `db/client.ts` | Fixed. PostgreSQL is required in production, with versioned migrations. |
| C4 | Approval decisions had a race condition: the "still pending" check ran outside the transaction, so two approvers acting at once could both approve. For purchase orders this created duplicate commitments. | `services/approvals.ts` `decideApproval` | Fixed. The decision is a compare-and-set (`UPDATE … WHERE status = 'pending'`) inside the transaction, and later attempts are rejected. |
| C5 | Any user who could create requests could set a request to `awarded` directly, skipping the approval engine. | `services/procurement.ts` `setRequestStatus` | Fixed. Users can only cancel or reopen their requests; approval and award states are set only by the approval engine. |

## High

| # | Finding | Where | Resolution |
|---|---|---|---|
| H1 | Session identifiers were stored in plain text, so a database read was enough to hijack sessions. Expired sessions were never cleaned up, and suspended or removed members kept access until expiry. | `auth/session.ts` | Fixed. The database stores only a SHA-256 hash of the session token. Expiry and membership status are checked on every request, and sessions use rolling renewal with an absolute lifetime. |
| H2 | Sign-in throttling used an in-memory map, so it reset on every serverless instance. | `auth/session.ts` | Fixed. Rate limits are stored in PostgreSQL. |
| H3 | `users.email` was globally unique, so a person could belong to only one organization, and there was no notion of a login identity separate from a membership. | schema | Fixed. Login identities live in `accounts`; organization memberships stay in `users`, unique per organization. |
| H4 | There was no way to register, create an organization, invite people or manage employees. Organizations existed only from the seed. | – | Fixed. Onboarding, invitations, and employee management for admins are built. |
| H5 | Purchase requests were never routed for approval; they stayed at `submitted`. | `services/procurement.ts` | Fixed. Requests carry an estimated value and are routed by policy: below the threshold they are approved automatically and recorded; above it they wait for a person whose limit covers them. |
| H6 | Purchase order, contract and request numbers came from `COUNT(*)` or `MAX()+1`, which collides under concurrent use. | `approvals.ts`, `contracts.ts`, `procurement.ts` | Fixed. A per-organization sequence table increments atomically, and a unique constraint backs it. |
| H7 | Commitment approvals with no amount skipped the approval-limit check. | `approvals.ts` | Fixed. Commitments without an amount need a person with an unlimited role-level authority (administrator), and the reason is shown. |
| H8 | Uploaded contract files were not kept, only their extracted text. The file type was trusted from the file extension. | `services/contracts.ts` | Fixed. Original files are stored per organization in the database, after file-signature checks and size limits, and download only through an authorized route. |
| H9 | Approval notifications went to the whole organization rather than to the people able to act on them. | `approval-store.ts` | Fixed. Notifications go to active members whose role holds the required permission, and the requester is told the outcome. |

## Medium

| # | Finding | Where | Resolution |
|---|---|---|---|
| M1 | Outbound messages were marked `sent` when they had only gone to the sandbox, so the interface showed "sent" for email that was never delivered. When no verified contact existed, the send address was an empty string. | `negotiations.ts` `sendMessage`, `email.ts` | Fixed. Delivery state is recorded honestly (`not_sent`, `sent`, `failed`). Sending needs a connected mailbox and a supplier contact email, and failures are stored and shown. |
| M2 | The Gmail and Outlook adapters were placeholders that reported "configured" as soon as an environment variable existed. | `integrations/email.ts` | Fixed. Gmail and Outlook use OAuth with encrypted tokens, and implement sending and reply sync. |
| M3 | A supplier reply generator invented supplier responses. They were labelled, but the feature still fabricated supplier behaviour. | `negotiations.ts` `simulateSupplierReply` | Removed. |
| M4 | Supplier performance came only from seeded records; nothing recorded deliveries. | `intelligence.ts` | Fixed. Deliveries are recorded against purchase orders, and performance is computed from them. |
| M5 | Seeded statistics, savings and activity history appeared as if they were real workspace data. | seed | Fixed. The seed is a test-only fixture and is never loaded into a real database. |
| M6 | There were no security headers beyond the middleware set, and no Content Security Policy. | `middleware.ts` | Fixed. The middleware sets a nonce-based CSP, HSTS in production, and frame, type and referrer protections. |
| M7 | Dates relied on SQLite functions (`date('now', …)`, `julianday`), which don't exist in PostgreSQL. | `intelligence.ts`, `approvals.ts`, export route | Fixed. Cut-off dates are computed in code and passed as parameters. |
| M8 | Suppliers could not be edited or archived after creation. | `suppliers.ts` | Fixed. Editing, archiving and restoring are supported, with audit records. |
| M9 | The "Request a demo" form stored leads that nobody could see. | `/demo` | Removed. Marketing calls to action now lead to sign-up. |

## Low

| # | Finding | Where | Resolution |
|---|---|---|---|
| L1 | "Illustrative demo data" banners, the demo login copy and fictional-data notices were present throughout. | layout, login, settings, entity pages | Removed. The marketing hero keeps a clearly labelled illustrative product preview. |
| L2 | Pages for a new organization would have been empty tables with no guidance. | many | Fixed. Empty states and a getting-started checklist on the Command Center lead people to their next step. |
| L3 | A missing record returned HTTP 200 with the not-found screen. | app `loading.tsx` streaming | Known limitation, unchanged; see the handoff document. |

## Checked and found sound

- Every service query was already scoped by `org_id`, and record lookups use `WHERE org_id = ? AND id = ?`. No cross-tenant read paths were found in the service layer. The new code keeps this rule, and the tenant isolation tests check it through services, server actions, API routes and document downloads.
- All SQL uses bound parameters. The two interpolated identifiers (table names in a reference helper) were constants and have been removed.
- Supplier-provided text (quotes, contracts, replies) is scanned for injected instructions, wrapped as untrusted before reaching the language model, and never changes policy or permissions.
- CSV exports neutralize spreadsheet formulas.
- Server actions rely on Next.js origin checking for CSRF. New route handlers that change state check the origin explicitly.
