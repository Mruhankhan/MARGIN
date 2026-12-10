# Margin multi-agent QA report (December 2026)

## 1. Executive summary

Eight independent QA agents tested Margin through a real browser (Playwright, Chromium) and over HTTP. They ran against a production build (`next start`) on an isolated PostgreSQL 16 database, with a stand-in Google sign-in. Each agent had its own scope, identities and organizations; agents only tested, and one coordinator made every fix, so edits never conflicted.

- **Found:** 114 findings in total (agents overlapped on some): **1 Critical, 12 High, 35 Medium, 66 Low**.
- **The critical one:** pressing **Reject** in the Approval Center **approved** the item.
- **Fixed:** the Critical finding, all 12 High and all but a few Medium findings, plus most Low ones. Each fix has a test or a browser check. The unfixed items are listed in section 12.
- **Tests after the fixes:**
  - 135 unit, service and scenario tests pass on PGlite and on PostgreSQL 16.
  - The browser test of the production build passes all 62 checks, including a new one proving Reject rejects.
  - `npm audit` reports 0 vulnerabilities.
- **Independent retest:** two verification agents were started on the fixed build. Both stopped part-way when the account's usage limit was reached (it resets at 02:20 UTC). Before stopping they confirmed CORE-1, NAV-4, DES-1, DES-2 and the drawer fix. The coordinator then re-checked the remaining High and Medium fixes in the browser (section 11). The full independent retest should be re-run once the limit resets.
- **Readiness:** the code is in good shape for a controlled launch. The blockers that remain are configuration and accounts the owner controls (section 16).

## 2. Architecture discovered

- **Framework:** Next.js 15 App Router, React 19, TypeScript (strict). Mutations are server actions; services live in `src/server/services` and every query is scoped by `org_id`.
- **Database:** PostgreSQL through `pg`, with PGlite for development and tests. Four additive migrations; `0004` is new in this round.
- **Sign-in:** Google OpenID Connect (PKCE, state, nonce). Sessions are random tokens stored hashed, in `__Host-` cookies.
- **Permissions:** roles and permissions in `src/server/auth/rbac.ts`. Commitments (requests above the threshold, awards, purchase orders, contract execution) create approvals that another person with a high enough limit must decide.
- **Integrations:** Gmail and Outlook (OAuth, encrypted tokens), Claude (structured output, deterministic fallback) and OpenCorporates. All were unconfigured in QA and reported honestly as such.
- **Pages:** 49 page and route files. Public: home, login, signup, onboarding, invite, select-organization. App: 35 routes covering Command Center, requests, suppliers, sourcing, comparison, negotiations, purchase orders, contracts, performance, opportunities, market, approvals, people, policies, integrations, reports, settings, learn and search.

## 3. Pages and features tested

- **Every page**, signed in as the manager and as the buyer, with all detail-page variants (242 and 240 page loads), and every page of an empty new organization (51).
- **Public pages, signed out:** 12.
- **Layouts:** all 42 key URLs at 8 viewports, twice (672 loads), and 43 pages at 2 sizes in light and dark themes (172 loads).
- **Every core workflow, end to end, in agents' own organizations:**
  - sign-up, onboarding and invitations;
  - suppliers, including documents and the payment hold;
  - requests, including edit, duplicates, attachments and approvals;
  - sourcing, comparison and awards;
  - purchase orders, receipts, cancel and close short, and print;
  - negotiations in all three modes;
  - contracts, through clause review and execution;
  - opportunities, notifications, reports, the CSV export, search, Ask Margin and the guided tour.

## 4. Agents and their responsibilities

| Agent | Scope | Result |
|---|---|---|
| 1. Navigation | Every route, link, button, menu, dialog, form; refresh, back and forward; deep links; 404s | 0 Critical, 1 High, 4 Medium, 7 Low |
| 2. Authentication | Sign-up, sign-in, sign-out, sessions, expiry, suspension, invitations, multiple organizations, callback abuse | 0 Critical, 0 High, 4 Medium, 9 Low |
| 3. Core product | Every procurement workflow end to end, checked after a reload and in the database | 1 Critical, 2 High, 8 Medium, 9 Low |
| 4. Backend and database | Routes and actions, tampered requests, concurrency races, constraints, queries | 0 Critical, 3 High, 2 Medium, 7 Low |
| 5. Real human behaviour | A first-time user's journeys, mistakes, two tabs, double-clicks, random exploration (574 clicks) | 0 Critical, 1 High, 3 Medium, 11 Low |
| 6. Responsive | 8 viewports, touch, drawer, dialogs, print | 0 Critical, 2 High, 4 Medium, 5 Low |
| 7. Design and accessibility | Fonts, contrast in both themes, focus, keyboard, the tour, print | 0 Critical, 2 High, 7 Medium, 12 Low |
| 8. Security | Tenant isolation (55 replayed actions), role escalation, XSS, CSRF, redirects, uploads, prompt injection, secrets, dependencies | 0 Critical, 1 High, 3 Medium, 6 Low |
| Verification (functional) | Independent retest of fixes | Stopped at the usage limit after confirming CORE-1 and NAV-4 |
| Verification (UI) | Independent retest of UI fixes | Stopped at the usage limit after confirming DES-1, DES-2 and the drawer |

The agents' full reports, with reproduction steps and screenshots, were kept with the QA run (outside the repository).

## 5. User journeys executed

- **Journey A, new visitor:**
  - homepage links and anchors;
  - sign-up through the real button;
  - onboarding, including bad input;
  - the full 18-step tour;
  - first use of the app.
- **Journey B, returning user:** sign in, edit a supplier note and a request, refresh, sign out and back in, and check that both persisted.
- **Journey C, mistakes:**
  - empty, negative, huge and malformed values;
  - double and triple clicks;
  - navigating away or refreshing mid-submit;
  - two tabs acting on the same record;
  - a buyer trying admin actions.
- **Journey D, mobile:** onboarding, the tour, a request created and edited, and every navigation item on an iPhone 13 and a 360px Android.
- **Further journeys:**
  - a two-person purchasing cycle;
  - a payment-change fraud attempt;
  - an injected supplier quote;
  - a suspended member;
  - multiple organizations.

## 6–10. Bugs, severity, root cause, fixes and files

Severity as the agents reported it, and the coordinator's fix. Overlapping findings are grouped.

| ID(s) | Severity | Bug | Root cause | Fix |
|---|---|---|---|---|
| CORE-1 | Critical | Reject in the Approval Center approved the item | The form action dropped the pressed button's `decision`, and the server treated a missing value as approve | `Submit` copies its name and value into the form, and `ActionForm` passes the submitter. The server refuses anything that isn't "approve" or "reject". The same fix repairs the opportunity status and contract clause buttons. |
| BE-1 | High | 5 concurrent "Raise purchase order" clicks issued 3 POs for one award | Duplicate checks ran outside a lock, and approval didn't re-check | An advisory lock per award or request, re-checked when approving, plus a database unique index (migration 0004, guarded) |
| BE-2 | High | Duplicate award approvals; an awarded event could be re-awarded | Unlocked existence check, unguarded update | Event row lock; awarding is a guarded update that fails if the event is already awarded; other pending awards are superseded |
| BE-3 | High | A PO was approved while the supplier was on payment hold | The approval re-validated nothing | Approving re-checks the supplier (hold, archived, suspended) and the request's status |
| SEC-1 | High | Open redirect after sign-in via `/\t/evil.example` | `safeReturnTo` ignored control characters | Refuses control characters, whitespace and backslashes, and requires the parsed result to be same-origin |
| HUM-1, NAV-1, CORE-3 | High | Any form the server rejected wiped everything typed | React 19 resets `<form action>` forms after every action | `ActionForm` submits by hand: values are kept on error and reset on success, with the pending guard kept |
| CORE-14 | High | A negotiation dead-ends when an approved message can't be emailed | The status only advanced on a successful send | "I sent it myself": honestly recorded as `sent_manually`, and the negotiation moves on to waiting for the supplier |
| CORE-15 | High | A contract with an auto-renewal clause could never be executed | The policy check used the extracted flag even after the clause was resolved | Renewal counts only while a renewal clause is unresolved; only blocking violations are shown |
| DES-1 | High | Sign-in and onboarding pages unreadable when the dark theme is stored | `.auth` didn't re-point the field and status tokens | The daylight frame keeps its light field and status tokens in dark mode |
| DES-2 | High | No visible keyboard focus on buttons | Button box-shadows overrode the focus ring | Outline-based focus for buttons, links, tabs and filters, inset where the container clips |
| RESP-1, NAV-2 | High | Ask Margin's backdrop covered only the top bar; no way to close on phones | The top bar's backdrop-filter confined fixed children | The palette is portalled to `<body>`, with a Close button |
| RESP-2, DES-5, HUM-13 | High | Content clipped off-screen on phones | The `1fr` grid couldn't shrink; tables weren't wrapped | `minmax(0, 1fr)`, `min-width: 0`, and tables scroll inside their panel |
| AUTH-1, NAV-5, HUM-2 | Medium | Sign-out never removed the `__Host-` cookie | The deletion lacked `Secure` | Overwritten with the original attributes and `maxAge` 0 |
| AUTH-2 | Medium | Validation mistakes during onboarding locked new customers out | The rate limit counted failed submissions | Limit raised; creation is still capped at 3 a day |
| AUTH-3 | Medium | A suspended member was offered "create your organization" | Redirect when there are no active memberships | An explanation page naming the organization |
| AUTH-4, SEC-6 | Medium | Forwarded IP headers trusted everywhere; shared limit | — | IP headers trusted only on Vercel or with `TRUST_PROXY_HEADERS=1`; limit raised |
| SEC-2 | Medium | The negotiator could approve their own acceptance through the policy-exception path | The new approval took the exception approver as its requester | The negotiator stays the requester; the exception approver is also barred |
| SEC-3 | Medium | A DOCX zip bomb took server memory from 0.5 to 1.2 GB | No limit before decompression | The zip's central directory is checked first (25 MB expanded, ratio limit) |
| SEC-4 | Medium | Buyers could approve suppliers and verify certificates themselves | `suppliers.manage` was enough | Approving a supplier or verifying a certificate needs approval authority |
| BE-4, BE-7, HUM-6, CORE-4, CORE-12 | Medium | Impossible dates or amounts created approvals that could never be decided, or raw database errors | Regex-only dates; no precision limits | Real-date validation, quantity at least 0.001, price at least 0.0001, plausible date ranges, receipts not before the order |
| BE-5, HUM-3 | Medium | Dates were off by a day near midnight UTC, and countdowns by time of day | UTC "today"; days rounded from timestamps | A "today" that allows for time zones ahead of UTC; calendar-day arithmetic |
| HUM-4 | Medium | 2.5 shown as 3 | `num()` defaulted to 0 decimals | Up to 3 decimals by default |
| CORE-2, SEC-7 | Medium | Uploads over 5 MB showed the error page | No browser-side size check | `FileInput` refuses files over 4 MB before upload |
| CORE-8 | Medium | A failed PO email appeared as "sent" | Same audit action for success and failure | `purchase_order.send_failed` |
| CORE-10 | Medium | The comparison hid a flagged (injected) proposal | Flags weren't passed through | A flag badge; awarding a flagged proposal requires a reason |
| CORE-11 | Medium | "Change our bank account" wasn't flagged | Narrow pattern | Broader payment-change patterns |
| CORE-16 | Medium | Ask Margin compared the wrong event | The reference in the command was ignored | SE- and PR- references in the command win |
| CORE-17, NAV-7 | Medium | Contract end before start, and negative values, were accepted | No check | Validated |
| CORE-18 | Medium | Search didn't cover purchase orders | — | Purchase orders added to search |
| NAV-4 | Medium | An empty proposal was saved as "recorded" | No required fields; non-finite numbers became null | A price or the quotation text is required; numbers must be finite |
| DES-3, DES-4, RESP-3, RESP-4, RESP-5 | Medium | Hamburger visible on desktop; drawer keyboard and ARIA gaps | `.btn` overrode `display:none`; no state | `.btn.menu-toggle`; `aria-expanded`; Escape; focus moves into the drawer; closed drawer hidden; tapping a link closes it |
| DES-6, DES-7 | Medium | Tab escaped the tour card; ⌘K and Escape conflicts | No focus trap | Tab cycles within the card (and the spotlighted control); ⌘K blocked during the tour; focus returns to Help |
| DES-8 | Medium | Field edges 1.33:1, placeholders 2.79:1 | Light tokens | Edge 3:1 and placeholder 4.5:1, keeping the pastel wash |
| DES-9, RESP-10 | Medium | PO print had a blank second page; faint totals in dark mode | `visibility:hidden` kept the layout | Print uses `display:none` and print tokens throughout |
| DES-10, RESP-8, NAV-3 | Medium | Menus didn't close | Plain `<details>` | Close on Escape, an outside click, or when the other opens |
| RESP-6 | Medium | Fields under 16px on touch devices | — | 16px on coarse pointers |
| RESP-7 | Medium | Top search unusable on phones | — | An icon linking to the search page |
| Others (Low) | Low | See below | | Fixed: welcome label; "session ended" shown to people who were never signed in; settings with no organization; invitation sign-out losing the invitation; GET sign-out; spoofed mailbox notice; document id 500; CSV caching; health check config; `AUTH_SECRET` docs; renewal phrasing; supplier website validation; empty categories in a new organization; re-invite message; long search headings; the "submitted" request claiming approval; duplicated supplier note; rejection reason shown; first payment-details message; empty acknowledgement; "Emailed to" copy; "Execution executed" badge; empty-state tile; 404 font; activity and onboarding spacing; pending states on 3 buttons; per-record tab titles; not-found heading; reference numbers wasted by failed saves; friendly duplicate (unique-constraint) message; indexes for receipts and sessions |

**Files modified:** 63 tracked files plus new ones:
- `src/app/app/[...rest]/page.tsx`
- `src/components/client/file-input.tsx`
- `src/components/client/pending-button.tsx`
- `src/server/db/migrations/0004_integrity_indexes.ts`
- `src/server/services/titles.ts`
- `tests/qa-fixes.test.ts`

The commit lists them. The main areas are:
- `src/server/services/{approvals,orders,procurement,contracts,suppliers,negotiations,members,organizations,policies}.ts`;
- `src/server/auth/session.ts` and `src/server/security/{origin,rate-limit}.ts`;
- `src/components/client/{action-form,shell,tour}.tsx`;
- `src/styles/{app.css,tour.css,site.css,screens/orders.css}` and `src/app/globals.css`;
- `e2e/smoke.ts`.

## 11. Before and after

| Feature | Tested | Initial result | Fix applied | Retest |
|---|---|---|---|---|
| Authentication | Yes | **Fail**: sign-out kept the cookie; open redirect after sign-in; suspended members confused; onboarding lockout | Cookie removal, `safeReturnTo` hardening, suspension page, rate-limit fixes | **Pass**: browser shows no cookie after sign-out and `next` kept; open-redirect variants refused (unit test); e2e sign-up, invitation and sign-out/in |
| Navigation | Yes | **Fail**: dead-end and stale menus; desktop hamburger; app 404 page with CSP errors | Menu handling, hamburger, in-app catch-all 404, tab titles | **Pass**: browser shows the hamburger hidden on desktop, an app 404 with status 404 and no CSP errors, and per-record titles |
| Core workflows | Yes | **Fail**: Reject approved (Critical); duplicate POs; payment-hold bypass; negotiation and contract dead-ends; form wipe | See section 6 | **Pass**: Reject verified independently (records "Rejected" with the reason); e2e full purchasing cycle (62/62); unit tests for concurrency, payment hold, "sent it myself" and contract execution |
| Database | Yes | **Fail**: race conditions, impossible values crashing approvals, missing indexes | Locks, guarded updates, validation, migration 0004 | **Pass**: 135/135 on PostgreSQL 16; concurrency tests; migration 0004 applied on a database holding the old duplicate, and the guard skipped the unique index safely |
| Mobile | Yes | **Fail**: clipped content, Ask Margin backdrop, drawer accessibility, small fields | Layout, portal, drawer, 16px fields | **Pass**: at 390px the widest element is 374px on the 5 previously clipped pages; the drawer reports `aria-expanded` and closes on a same-page tap; 16px fields; drawer verified independently |
| Security | Yes | **Fail**: open redirect (High), self-approval path, zip bomb, supplier self-approval | See section 6 | **Pass**: unit tests (redirects, zip bomb, supplier vetting); `npm audit` 0; tenant isolation held in all 55 replayed actions before and after |
| Design and accessibility | Yes | **Fail**: dark sign-in unreadable, no focus rings, low-contrast fields, 2-page print | Tokens, focus outlines, print | **Pass**: dark sign-in readable and focus rings visible (verified independently); PO prints as 1 page (browser PDF) |

**Command results after the fixes:**
- `npm run typecheck`: pass.
- `npx eslint src tests e2e`: pass.
- `npm test`: 135/135.
- `npm run test:pg`: 135/135.
- `npm audit --omit=dev`: 0.
- `npm run build`: pass.
- `npm run e2e`: 62/62.

## 12. Unresolved or partly resolved

**Fixed in the follow-up round** (`tests/qa-polish.test.ts`, the full unit suite on PGlite and PostgreSQL, and e2e 62/62):
- **Validation wording (AUTH-5, HUM-5, NAV-8, BE-11):** schema messages are rewritten in plain language and name the field (up to three problems at once). Price and quantity fields now carry the server's minimums in the browser, and an action posted without form data is refused as invalid instead of logging an error.
- **"Last active" (AUTH-7):** it is now kept on the membership (migration 0005), so it survives sign-out.
- **Invitation link box (AUTH-13):** laid out in one column, at full width.
- **Success notices (CORE-5):** a confirmation whose form closes, or whose action moves to another page, now appears as a page-level notice.
- **Supplier performance (CORE-13):** periods with no orders say "No orders"; a missing response time is left out of the average instead of counting as 0 h; no deliveries reads "No deliveries".
- **Ask Margin (CORE-19):** the category is read from the command without the supplier's name.
- **Approvals with no amount:** finance and other non-admin approvers see Approve disabled, with the reason.
- **Touch targets (DES-20, RESP-9):** on touch screens, sort headers, breadcrumbs, table links and tabs have a hit area of about 44px, and checkboxes are 20px.
- **Supplier tabs on phones (RESP-11):** a fade marks the side with more tabs.
- **Marketing mobile menu (HUM-10):** it has Sign in, and Escape closes it and returns focus to the button.
- **Suppliers list (BE-8):** facts load in one query.
- **Security minors:** organization-wide notifications are read per person; the invitation permission is checked before the rate limit; SVG and HTML files are refused instead of being stored as text.

**Still open:**
- **Cross-origin server actions (AUTH-11, SEC-7.4):** they return 500 and log at error level. This is the framework's behaviour; the request is still refused.
- **Guided tour (DES-12):** the spotlight cuts tall targets through a control.
- **Gmail with the stand-in provider (HUM-15):** connect leads to the real Google. This is the QA environment, not production.
- **Some no-op actions report success** (for example saving unchanged settings).
- **From the previous audit:** approval emails (P-M9) and server-side pagination (P-M10).
- **Not tested:** Firefox and Safari (not installed in this environment), and the real Google, Microsoft, Anthropic and OpenCorporates APIs.

## 13. Incomplete or simulated features

Nothing in the product is simulated. These are built but unverified against real providers, and the app says so:
- **Gmail and Outlook:** sending and reply sync, verified only against stand-ins.
- **Claude:** a deterministic engine is used until a key is set.
- **OpenCorporates.**

Not built: ERP, accounting and price-feed connectors (shown as "Not available").

## 14. Security audit summary

- **Strong:**
  - tenant isolation;
  - CSP with nonces;
  - `__Host-` HttpOnly Secure SameSite cookies;
  - parameterised SQL;
  - escaped output;
  - sandboxed downloads;
  - honest provider states;
  - prompt-injection flags;
  - no secrets in Git or client bundles;
  - 0 vulnerable dependencies.
- **Fixed this round:**
  - an open redirect;
  - a segregation-of-duties gap;
  - a decompression bomb;
  - supplier self-approval;
  - spoofable notices;
  - a malformed-id 500;
  - CSV caching;
  - trust in forwarded IP headers;
  - sign-out cookie removal.
- **Still recommended:** an independent penetration test before handling customer data at scale.

## 15. Performance and accessibility

- **Accessibility:**
  - zero text-contrast failures on 36 app pages in both themes;
  - correct heading order, labels and alt text;
  - visible keyboard focus everywhere;
  - drawer, menus and tour fully keyboard-operable;
  - reduced motion respected.
- **Performance:** indexes added for receipts by order and sessions by member. Lists are capped in the browser and orders at 2,000 rows; server-side pagination remains (P-M10).

## 16. Production deployment blockers

See `docs/REMAINING_BLOCKERS.md`. In short:
1. Make sure Vercel Preview doesn't share the production `DATABASE_URL`.
2. Backups: point-in-time recovery plus a daily dump, restored once.
3. Error alerts (a log drain) and uptime monitoring of `/api/health`, which now also reports missing required configuration.
4. Real credentials and a real-provider check for each integration you advertise; Google's verification for Gmail's restricted scopes.
5. A published Google consent screen.
6. Terms of service, privacy policy and a support contact.

## 17. Final readiness assessment

**Ready for a controlled launch with known customers once the owner completes blockers 1–3 and 5.** Every core workflow works end to end and is covered by tests. Every Critical and High finding is fixed and re-checked in the browser.

**Not yet ready for open, self-serve public launch.** That needs:
- the integrations verified against real providers;
- the legal pages;
- the full independent re-verification run, which was interrupted by the usage limit;
- ideally, a penetration test.
