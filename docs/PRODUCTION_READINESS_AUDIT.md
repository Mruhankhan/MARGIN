# Margin production-readiness audit (December 2026)

This is the second full audit. The first (`docs/AUDIT.md`) covered the move from a demonstration build to a multi-tenant product and is kept for history. This one starts from commit `0b558a2`, the version live at https://margin-six-alpha.vercel.app, and asks a stricter question for each module: does the whole user journey work, persist, respect permissions and fail safely?

## How the audit was done

- Read every route, server action, service, migration, integration and test, plus the existing documentation.
- Compared the deployed site with the repository: the live stylesheet, `/api/health` and the routes match `main` at `0b558a2`, with all migrations applied.
- Ran the existing suites: 113 unit, service and scenario tests (PGlite), and 48 browser checks against the production build on PostgreSQL 16.
- Traced each workflow in the user's acceptance scenarios (A to E) through the code, and noted where the code stops short of the journey.
- Security review against the OWASP ASVS 4.0 areas: authentication, sessions, access control, validation, files, API and configuration, plus prompt injection.

Severity: **Critical** blocks production use or is a serious security risk. **High** means a major feature is broken or incomplete. **Medium** is a reliability or usability problem. **Low** is minor.

The status column was updated after the fixes in this round. "Fixed" means changed, tested and listed in `docs/PRODUCTION_TEST_RESULTS.md`.

## Summary

- **Critical: none found in the code.** No cross-tenant path, no injection, no secret in the repository or its history, and no fake success messages. The launch blockers that remain are external (provider credentials, Google's review of Gmail scopes, backups, an error tracker) and are listed in `docs/REMAINING_BLOCKERS.md`.
- **High: 4**, all in the purchasing workflow after sourcing. Fixed.
- **Medium: 11.** 9 fixed; 2 documented with a plan (approval emails, server-side pagination).
- **Low: 4.** Documented.

## High

| # | Finding | Where | Evidence | Impact | Fix | Status |
|---|---|---|---|---|---|---|
| P-H1 | A sourcing event's status can be changed after it is awarded, or while an award waits for approval. | `services/procurement.ts` `setEventStatus` | It accepts `draft`, `collecting`, `evaluating` or `cancelled` from any state with no check. | An awarded event can be reset to draft or cancelled while its request stays "awarded". Approving a pending award on a cancelled event re-awards it. The records contradict each other. | Allow only forward-safe transitions; refuse changes to awarded events and to events with an award waiting; cancelling supersedes the pending award. | Fixed |
| P-H2 | No path from an awarded sourcing event to a purchase order. | `sourcing/[id]/page.tsx`, `services/orders.ts` | The only order form is on the supplier page and needs the item, quantity and price typed again. | Scenario B breaks at "generate the purchase order": the awarded price can be mistyped, and the order isn't tied to the award. | "Order from the awarded supplier" on the event: quantity and price come from the awarded quotation, and the request goes through approval as before. | Fixed |
| P-H3 | Purchase orders stop at "issued". There's no order document for the supplier, no acknowledgement, no cancellation and no place to see all orders. | `services/orders.ts`, no `/app/orders` route | POs appear only inside each supplier's page. `purchase_orders.status` is only ever `issued`, `partially_delivered` or `delivered`. | An order can't be sent, confirmed or withdrawn inside Margin, and open quantities can't be tracked across suppliers. | `/app/orders` (list with outstanding quantities) and `/app/orders/[id]` (printable order document, supplier acknowledgement, cancellation with a reason, receipts with discrepancy notes). Cancelled orders leave spend and performance. | Fixed |
| P-H4 | A purchase request can't be edited after it is submitted. | `services/procurement.ts` | Only cancel, reopen and close exist. | A typo in quantity or price means cancelling and creating a new request, which splits the approval history. | Edit while the request is waiting for approval, rejected or cancelled. A change of value supersedes the pending approval and routes the request again; every edit is audited. | Fixed |

## Medium

| # | Finding | Where | Evidence | Impact | Fix | Status |
|---|---|---|---|---|---|---|
| P-M1 | Recording a quotation makes five writes outside a transaction, and accepts quotes for cancelled or awarded events. | `recordQuotation` | No `tx()`, no status check. | A failure part-way leaves a quote without its invitation update or audit record. Quotes can land on closed events. | One transaction; refuse quotes on cancelled or awarded events; a quote after the response date is marked late. | Fixed |
| P-M2 | Requesting an award creates the approval and changes the event status in separate writes. | `requestAward` | No `tx()`. | A failure between them leaves an approval for an event that still looks open. | One transaction. | Fixed |
| P-M3 | Errors outside `/app` show the framework's default page, and server errors are not reported in one place. | `src/app` | No root `error.tsx`, no `global-error.tsx`, no `instrumentation.ts`. | A failure on sign-in or onboarding looks broken and is hard to trace. | Root and global error pages in the Margin design, and `onRequestError` logging every server error as one structured line (route, digest, redacted message) for Vercel's logs or a log drain. | Fixed |
| P-M4 | Claude calls have no timeout and use the SDK's default retries. | `integrations/llm/anthropic.ts` | `new Anthropic()` with defaults (10-minute timeout). | A slow response can hold a serverless function until the platform kills it, and the person sees nothing. | 30-second timeout and one retry. On timeout the deterministic provider answers, and the log says so. | Fixed |
| P-M5 | No robots rules, sitemap or social preview metadata. | `src/app` | `robots.txt` and `sitemap.xml` return 404; no `metadataBase` or Open Graph. | Search engines may crawl sign-in and invitation URLs; shared links have no preview. | `robots.ts` (public pages only; `/app`, `/auth`, `/invite`, `/api` disallowed), `sitemap.ts`, Open Graph and `metadataBase` from `APP_URL`. | Fixed |
| P-M6 | Purchase requests can't carry attachments (drawings, specifications). | `documents.entity_type` allows only `contract` and `supplier` | Migration `0001` check constraint. | Specifications live outside Margin. | Migration `0003` allows `purchase_request`; upload and download on the request page, same checks as other documents. | Fixed |
| P-M7 | The `next` dependency bundles a PostCSS version with published advisories. | `package.json` | `npm audit`: 1 high (postcss), 1 moderate (next). | Build-time only: PostCSS processes Margin's own stylesheets, never user input, so it isn't reachable at runtime. Still flagged by scanners. | Override the bundled PostCSS to a fixed release. | Fixed |
| P-M8 | Deliveries record only a defect count. Short shipments and wrong items have no reason, and an order can't be closed short. | `recordDelivery` | `deliveries` has no note column. | Discrepancies are invisible when reviewing a supplier. | Discrepancy note on each receipt; cancelling the open remainder closes an order short. | Fixed |
| P-M11 | Status dropdowns (sourcing event status, supplier status and risk) kept showing their old value after a change saved, because an uncontrolled `<select>` keeps its first value. Found by the browser test. | `sourcing/[id]/page.tsx`, `suppliers/[id]/page.tsx` | The browser screenshot showed "Draft" for an event in "Collecting". | People could re-save the wrong status. | The selects remount when the stored value changes (`key`). | Fixed |
| P-M9 | Notifications are in-app only; approvers aren't emailed. | `services/notifications.ts` | No mail call. | People who don't open Margin miss approvals. | Documented. Plan: email approvers from the organization's default mailbox when one is connected, with a per-person setting. Not built in this round, because sending from a member's mailbox needs a consent setting first. | Open |
| P-M10 | Lists load every row; pagination happens in the browser. | `listRequests`, `listSuppliers`, `listContracts`, `listEvents` | No `LIMIT`. | Fine at hundreds of rows; slow at tens of thousands. | Documented. Plan: keyset pagination in the services and server-side search when an organization passes about 2,000 rows of one kind. | Open |

## Low

| # | Finding | Where | Status |
|---|---|---|---|
| P-L1 | Files are stored in PostgreSQL (`bytea`), 4 MB each. They are durable, private and covered by database backups, but large volumes would bloat the database. | `services/documents.ts` | Documented in `docs/PRODUCTION_DEPLOYMENT.md`; object storage is the next step at volume. |
| P-L2 | On Vercel's Hobby plan the scheduled reply check runs once a day. | `vercel.json` | Documented; people can check on demand. |
| P-L3 | There is no full screen-reader audit. Keyboard navigation, focus states, labels and chart tables are in place. | – | Documented. |
| P-L4 | Market intelligence uses only the organization's own quotes and orders; there is no external price feed. | `marketIntelligence` | By design; documented in `docs/INTEGRATION_SETUP.md`. |

## Checked and found sound

- **Tenant isolation:** every service query filters by `org_id`, record lookups use `org_id = ? AND id = ?`, and another organization's record returns 404. Tests cover services, actions, routes and document downloads.
- **Access control:** permissions are checked in services, not only in pages. Requesters can't approve their own items; approval limits are enforced on the server; decisions are compare-and-set inside a transaction.
- **Authentication:** Google OpenID Connect with PKCE, `state` and `nonce`; verified emails only; hashed session tokens; idle and absolute expiry; suspended members lose access on their next request; sign-out is POST and origin-checked.
- **Injection:** all SQL is parameterised. React escapes output; the only raw HTML is the static theme script, allowed by hash in the Content Security Policy.
- **Headers:** nonce-based CSP with `strict-dynamic`, HSTS, frame denial, `nosniff`, referrer and permissions policies.
- **Files:** type checked by file signature, 4 MB cap, served only to members as an attachment in a sandbox with `nosniff`.
- **SSRF:** the server calls only fixed provider hosts (Google, Microsoft, OpenCorporates, Anthropic). Supplier websites are never fetched.
- **Secrets:** encrypted mail tokens (AES-GCM), redacted logs, no secrets in Git history (checked with a history search for key patterns).
- **AI safety:** supplier text and documents are scanned for injected instructions and wrapped as untrusted; model output is schema-validated; agents can't approve, sign, issue orders or exceed a person's limits.
- **Honest integration states:** email is recorded as `not_sent`, `sent` or `failed` from the provider's answer. The Integrations page reports "not configured" until credentials exist.
- **Savings:** estimated, negotiated and realized savings are kept apart; realized savings must be entered by someone with approval authority.
