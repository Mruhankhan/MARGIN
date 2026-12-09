# Production test results

Run on 2026-12-09, on the working tree based on commit `0b558a2` with this round's changes, in a Linux container: Node 22, PostgreSQL 16.15 and Chromium (Playwright). Every number below is from an actual run; nothing was skipped or marked expected-to-fail.

## Summary

| Check | Command | Result |
|---|---|---|
| TypeScript, strict | `npm run typecheck` | Pass, 0 errors |
| Lint | `npx eslint src tests e2e` | Pass, 0 problems |
| Unit, service and scenario tests on PGlite | `npm test` | **124 passed**, 0 failed, 11 files |
| The same tests on PostgreSQL 16 | `npm run test:pg` | **124 passed**, 0 failed |
| Dependency audit | `npm audit --omit=dev` | 0 vulnerabilities (was 1 high, 1 moderate) |
| Production build | `npm run build` | Pass. New routes: `/app/orders`, `/app/orders/[id]`, `/app/requests/[id]/edit`, `/robots.txt`, `/sitemap.xml` |
| Browser test of the production build on PostgreSQL 16 | `npm run e2e` | **61 checks passed**, 0 failed, two consecutive runs |
| Live site headers | `curl -I https://margin-six-alpha.vercel.app/login` | CSP with nonce, HSTS, `X-Frame-Options: DENY`, `nosniff`, referrer, permissions and COOP headers present |
| Live health | `GET /api/health` | `{"status":"ok","database":"ok"}` (before this round's migration, which isn't deployed) |

## Acceptance scenarios

| Scenario | Where it runs | Result |
|---|---|---|
| **A. New organization:** Google sign-in, organization created, the creator becomes administrator and reaches the app | Browser test (local OpenID provider) and `tests/scenarios.test.ts` | Pass |
| **B. Supplier purchasing**, end to end in the browser: | Browser test; rules in `tests/lifecycle.test.ts` and `tests/records.test.ts` | Pass |
| 1. Create a supplier with a contact | | Pass |
| 2. Create a purchase request above the threshold; it waits for approval | | Pass |
| 3. A second person (finance approver) approves it | | Pass |
| 4. Start a sourcing event and invite the supplier | | Pass |
| 5. Record the supplier's proposal (price, freight, taxes, lead time, terms) | | Pass |
| 6. Compare proposals | | Pass |
| 7. Request the award; the other person approves it | | Pass |
| 8. Raise the purchase order from the award; it's approved and numbered `PO-5001` | | Pass |
| 9. The order document shows $2.40 × 4,000 + $120 freight = $9,720 | | Pass |
| 10. Record the supplier's acknowledgement, then a full receipt; the order shows 4,000 of 4,000, Delivered | | Pass |
| 11. Supplier performance lists the supplier from the recorded delivery; Reports include the $9,720 order | | Pass |
| **C. Multi-user permissions:** invite, accept, role and approval limit | Browser test, `tests/scenarios.test.ts` | Pass |
| The finance approver isn't offered sourcing actions; a buyer can't email orders or decide approvals; finance can't acknowledge orders or edit requests | Browser and service tests | Pass |
| Another organization's requests, orders and attachments return not-found (browser and services) | Browser and service tests | Pass |
| **D. Integrations:** connect a provider, authorize, send, handle a failed send, report status accurately | `tests/workflows.test.ts` against `tests/fake-gmail.ts`. Emailing a purchase order with no mailbox records "not sent" with the reason (`tests/lifecycle.test.ts`). | Pass against stand-ins. **Not run against real Gmail, Outlook, Claude or OpenCorporates**: no credentials were provided. See INTEGRATION_SETUP.md. |
| **E. Persistence:** create and update records, refresh, sign out and back in | Browser test | Pass: the order, its receipt and the supplier reference are unchanged after a new session |

## New tests in this round

`tests/lifecycle.test.ts` has 11 tests:

- **Editing requests:**
  - re-routes approval when the value changes, and withdraws the old approval;
  - keeps an approved request approved for text-only edits;
  - resubmits a rejected request when it's edited;
  - refuses edits from roles without the right, from other organizations, and once sourcing has started.
- **Sourcing status:**
  - an awarded event is final;
  - a pending award blocks status changes except cancelling, which withdraws the award;
  - a cancelled event takes no proposals;
  - proposals after the response date are marked late.
- **Purchase orders:**
  - an order raised from an award uses the quoted price and freight, and only once;
  - an acknowledgement is recorded once and needs permission;
  - cancelling outright removes the order from spend, and closing short keeps only the value received (checked in reports and the Command Center);
  - emailing without a mailbox records "not sent";
  - orders stay inside their organization.
- **Request attachments:** the file type is checked by content; another organization can't download; only the requester or someone who runs sourcing can remove a file.

`tests/records.test.ts` now also requires a note when defective units are recorded.

The browser test gained 13 checks (48 to 61): sourcing, proposal, comparison, award, ordering, the order document, acknowledgement, receipt, performance, spend, the permission check, and sign-out and back in.

## Defects found by testing in this round

- **Status dropdowns showed stale values after saving** (P-M11). The browser screenshot showed "Draft" for an event in "Collecting". Fixed.
- **An award with an incomplete landed cost can only be approved by an administrator.** This is by design (commitments without an amount, AUDIT.md H7). The test now records taxes so the landed cost is complete. Worth knowing when you test by hand.
- **Test timing:** two waits matched too early (a word already on the page, a button whose label changes while it saves). They now wait for saved state.

## Not verified here

- The real Google, Microsoft, Anthropic and OpenCorporates APIs (needs your credentials).
- Firefox and WebKit. The browser test runs on Chromium only.
- Vercel project settings (preview database separation, environment variables), backups and alerting (needs access to your accounts).
- Load and concurrency beyond the existing tests that decide approvals concurrently.
- A full screen-reader pass.
