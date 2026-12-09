---
name: production-readiness
description: Use before shipping Margin to production or when asked whether Margin is "ready", "launch-ready" or "production-ready". Runs the full verification gate (typecheck, lint, unit tests on PGlite and PostgreSQL, production build, browser test) and checks the launch checklist. Not for a single small bug fix.
---

# Margin production-readiness gate

Margin is a Next.js 15 + PostgreSQL procurement app at the repository root. Never call it ready without running every step below and reading the output.

## 1. Code gates (all must pass)

```bash
npm run typecheck
npx eslint src tests e2e
npm test                                   # PGlite
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/margin_test npm run test:pg   # real PostgreSQL; name must contain "test"
npm audit --omit=dev                       # expect 0 vulnerabilities
npm run build
E2E_DATABASE_URL=postgres://postgres:postgres@localhost:5432/margin_e2e npm run e2e -- --trace off
```

- If PostgreSQL isn't running: `service postgresql start`.
- The browser test needs port 3100 free (`pkill -f next-server` after a failed run).
- On a browser-test failure, read `test-results/e2e/failure-*.png` before changing anything. Most failures are a waiting condition matching too early; fix the wait, not the product, unless the screenshot shows a real bug.
- Never skip, delete or weaken a check to get green.

## 2. Product gates

- Every acceptance scenario in `e2e/smoke.ts` still runs: sign-up, organization, supplier, request, approval, sourcing, proposal, comparison, award, order, acknowledgement, receipt, performance, spend, sign-out and back in, invitation, permissions, outsider isolation, and a clean console.
- No new feature reports success without the backend confirming it (search for messages like "sent" or "saved" and check that the service result drives them).
- No demo or seeded data outside `tests/fixtures/`.

## 3. Launch checklist

Read `docs/REMAINING_BLOCKERS.md` and the checklist in `docs/PRODUCTION_DEPLOYMENT.md`. Report each item as done, not done or unknown. Items in Vercel or provider consoles are unknown unless the user confirms them.

## 4. Report

Update `docs/PRODUCTION_TEST_RESULTS.md` with the date, the commit, and each command's real result (counts of passed and failed). Say plainly what wasn't verified.
