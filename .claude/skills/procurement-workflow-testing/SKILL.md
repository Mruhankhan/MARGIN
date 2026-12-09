---
name: procurement-workflow-testing
description: Use when adding or changing a Margin purchasing workflow (requests, approvals, sourcing events, proposals, awards, purchase orders, deliveries, performance, savings) or when asked to test one end to end. Explains where scenario tests live and how to extend the service tests and the Playwright browser test.
---

# Testing Margin's purchasing workflows

The full journey is request, approval, sourcing event, invitations, proposals, comparison, award (approval), purchase order (approval), supplier acknowledgement, receipts, then performance and spend.

## Where tests live

| Level | File | Use it for |
|---|---|---|
| Service rules | `tests/procurement.test.ts`, `tests/lifecycle.test.ts`, `tests/records.test.ts` | State transitions, permissions, tenant isolation, money arithmetic |
| Multi-step scenarios through actions | `tests/scenarios.test.ts`, `tests/workflows.test.ts` | Several people, approvals, email delivery states |
| Browser | `e2e/smoke.ts` | The real UI on the production build, signed in through `tests/fake-oidc.ts` |

Fixture data (`tests/fixtures/seed.ts`) is test-only: Fixture Manufacturing A (`usr_manager`, `usr_buyer`, `usr_finance`, `usr_admin`) and another organization (`usr_b_admin`) for isolation checks. Use `as("usr_buyer")` to act as someone.

## Writing a service test

1. Start with `await freshDb()` in `beforeEach`.
2. Drive the workflow through services, as the user would through actions.
3. Assert the stored state with `db().get(...)`, not just the return value.
4. Always add the three access cases: the allowed role, a role without permission (`ForbiddenError`) and another organization (`NotFoundError`).
5. For money, assert exact totals (quantity × price + freight) and that cancelled orders leave spend (`spendReport`, `commandCenter`).

## Extending the browser test

- Keep one continuous story; add steps after the relevant existing ones, and use `check(cond, "what a person would notice")`.
- Wait for state the page shows after the server confirms it (a status, a value, a link), not for the success toast. Panels often replace their form once saved, so the toast disappears.
- Forms inside "Record a proposal"-style reveals render only after you click them open.
- Commitments need a different person to approve: use the second browser context (`p2`, finance approver).
- Run it: `npm run build`, then `E2E_DATABASE_URL=postgres://postgres:postgres@localhost:5432/margin_e2e npm run e2e -- --trace off`. Read `test-results/e2e/failure-*.png` on failure.

## Done means

`npm test` and the browser test pass, and the new behaviour is listed in `docs/PRODUCTION_TEST_RESULTS.md`.
