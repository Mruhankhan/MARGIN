# Margin security review (December 2026)

Scope: the repository at `0b558a2` plus the changes in this round, and the live deployment at https://margin-six-alpha.vercel.app (headers, health and public routes only; no credentials were used against it). The review follows the OWASP Application Security Verification Standard 4.0 areas and the OWASP Top 10, with extra attention to multi-tenant access control and to prompt injection through supplier content.

No existing secret values were read or printed. The Git history was searched for key patterns: Google client secrets, Anthropic keys, AWS keys, private keys and database URLs with passwords. None were found, and `.env.example` is the only environment file ever committed.

## Result

| Severity | Found | Fixed | Open |
|---|---|---|---|
| Critical | 0 | – | 0 |
| High | 0 security issues (4 high functional findings are in the readiness audit) | – | 0 |
| Medium | 3 | 3 | 0 |
| Low | 3 | 1 | 2 (accepted, documented) |

## Findings

| # | Severity | Finding | Fix |
|---|---|---|---|
| S-1 | Medium | `next` bundled a PostCSS version with published advisories (GHSA-qx2v-qp2m-jg93, GHSA-6g55-p6wh-862q, GHSA-fxqj-rqcc-2cmp, GHSA-r28c-9q8g-f849). PostCSS only processes Margin's own stylesheets at build time, so it wasn't reachable at runtime, but scanners flagged it as high. | An npm `overrides` entry pins the bundled PostCSS to 8.5.34. `npm audit --omit=dev` now reports 0 vulnerabilities. |
| S-2 | Medium | Server errors outside `/app` had no error page of their own and no single place where they were logged, which slows incident response. | `src/instrumentation.ts` logs every server error as a redacted JSON line (route, method, path without the query string, digest), and root and global error pages show a reference matching the digest. |
| S-3 | Medium | Claude calls used the SDK's default 10-minute timeout, so a stalled request could hold a function until the platform killed it. | A 30-second timeout and one retry, then the deterministic fallback. |
| S-4 | Low | `robots.txt` didn't exist, so crawlers could request `/invite/<token>` URLs they found in shared links (the tokens are single-use and expire, but they shouldn't be indexed). | `robots.ts` disallows `/app`, `/auth`, `/invite`, `/api`, `/onboarding` and `/select-organization`. |
| S-5 | Low | Public marketing pages use `'unsafe-inline'` for scripts, because prerendered pages can't carry a per-request nonce. They hold no user data or forms that change state. | Accepted. Every page that holds user data gets a nonce with `strict-dynamic`. |
| S-6 | Low | Rate limits are per person or per IP, with no global ceiling per organization for document uploads. | Accepted for launch: 60 uploads an hour per person, at most 4 MB each. Revisit if abuse appears. |

## Verified controls

**Authentication (ASVS V2, V3)**
- Google OpenID Connect only: authorization code with PKCE, `state` and `nonce`, ID-token signature and audience checks (by `openid-client`), and verified emails only. There are no passwords to steal.
- The session token is random and only its SHA-256 hash is stored. Cookies are `HttpOnly`, `Secure` and `SameSite=Lax`, with a 7-day idle and 30-day absolute expiry. Each request reloads the membership, so suspension takes effect on the next request.
- Sign-out is a POST checked against the origin. Sign-in endpoints are rate-limited per IP in PostgreSQL.

**Access control (V4)**
- Roles and permissions are defined in code (`src/server/auth/rbac.ts`) and checked in the service layer, not only in pages.
- Every query is scoped by `org_id`; another organization's record looks exactly like a missing one (404). Tests cover services, server actions, route handlers and file downloads, and this round added the same checks for purchase orders and request attachments.
- Segregation of duties: a requester can never decide their own approval. Approval limits are checked on the server, commitments without an amount need an administrator, and decisions are compare-and-set inside a transaction.
- Request editing re-routes approval when the value changes, so a larger amount can't ride on an earlier approval (new this round).

**Validation and injection (V5)**
- zod validates every input boundary, and SQL is parameterised everywhere (`?` placeholders rewritten to `$n`). The only interpolated SQL fragments are constant column lists and placeholders.
- Output is escaped by React. The single `dangerouslySetInnerHTML` is the static theme script, allowed by hash in the CSP.
- CSV export neutralises spreadsheet formulas.

**CSRF and SSRF**
- Server actions use Next.js's origin check. Route handlers that change state check the origin, and the cron route requires a bearer secret.
- The server calls only fixed provider hosts. URLs supplied by users or suppliers (supplier websites) are never fetched.

**Files (V12)**
- The type comes from the file's signature (PDF, DOCX or UTF-8 text), never its name. Files are 4 MB at most, with sanitised names and a per-entity count limit.
- Downloads go only to members of the owning organization, as `attachment`, with `Content-Security-Policy: sandbox`, `nosniff` and `no-store`, and every download is audited.
- DOCX and PDF text extraction runs on the server with size limits. No macros or scripts are executed.

**Secrets and logging (V6, V7)**
- Mailbox tokens are encrypted with AES-256-GCM using a key separate from the session secret. No secret reaches client bundles (all integration code is `server-only`).
- Logs redact tokens, cookies, passwords, API keys and database credentials, and never include request bodies or query strings.

**Headers (V14)**
- A nonce-based CSP with `strict-dynamic`, `frame-ancestors 'none'` and `object-src 'none'`; HSTS (2 years, subdomains); `nosniff`; `strict-origin-when-cross-origin`; a permissions policy that denies camera, microphone, geolocation and payment; and `Cross-Origin-Opener-Policy: same-origin`. These were confirmed on the live site's response headers.

**AI and prompt injection**
- Supplier quotes, emails and contracts are scanned for injected instructions, payment-change requests and urgency pressure. They're shown with flags and wrapped as `<untrusted>` data for the model.
- Model output is schema-validated. Numbers it extracts are re-checked, and drafts that omit the approved price are discarded.
- Agents have no path to approve, accept, sign, issue orders or change policy. The emergency stop halts all outbound messages.

## Residual risk and recommendations

1. **Gmail restricted scopes:** connecting Gmail for external customers needs Google's verification and a security assessment. Until then, offer Outlook, or Gmail only inside your own Workspace.
2. **Preview deployments must not share the production database** (see PRODUCTION_DEPLOYMENT.md). This is configuration, not code, and couldn't be checked from here.
3. **Third-party error tracking:** logs are structured and redacted, but alerts depend on a log drain you set up.
4. **Independent penetration test** before handling customer data at scale. This review was a code and configuration review, not an adversarial test of the live system.
