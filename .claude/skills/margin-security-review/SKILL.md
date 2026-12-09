---
name: margin-security-review
description: Use when reviewing Margin code or changes for security: new server actions, routes, queries, file handling, integrations, AI prompts, or before a release. Checks Margin's specific invariants (tenant isolation, segregation of duties, untrusted supplier text) on top of OWASP ASVS. For a generic diff review, the built-in security-review skill also applies.
---

# Margin security review

Read `docs/SECURITY_REVIEW.md` first: it lists the controls that already exist, so you check that changes keep them.

## Invariants to check in every change

1. **Tenant isolation:** every SQL statement in `src/server/services` filters by `org_id`, and lookups use `WHERE org_id = ? AND id = ?`. Anything that reads by id alone is a cross-tenant bug. Another organization's record must raise `NotFoundError` (404), never `ForbiddenError`.
2. **Permissions in services:** new service functions call `assertCan(ctx, "<permission>")` before any read or write. Page-level checks are presentation only.
3. **Commitments:** anything that spends money or binds the organization goes through `createApproval`. The requester can never decide it, and the approver's limit is checked in `decideApproval`. AI agents have no path to approve, accept, sign or issue orders (see `REQUIRED_LEVEL` in `src/server/domain/policy.ts`).
4. **Untrusted text:** supplier emails, quotes, documents and anything from external systems go through `scanUntrustedText`, and through `asUntrustedBlock` before a model sees them. Model output is schema-validated and never changes policy or permissions.
5. **Honest outcomes:** outbound email records `sent` only when the provider accepted it (`sendEmail` returns `ok`). Never set a success state before the provider confirms.
6. **Input validation:** zod at the boundary; parameterised SQL only (no template-literal values in SQL).
7. **Files:** use `storeDocument` and `validateUpload` (signature check, 4 MB cap); download only through `/app/documents/[id]`.
8. **Secrets:** nothing secret in client components, logs or the repository. Use `log` from `src/server/log.ts`, which redacts. Never print `.env` values.

## Procedure

1. List the changed files: `git diff --stat` against the base.
2. For each new or changed query, write down which `org_id` scope applies. For each new action, write down its permission.
3. Search for risky patterns:
   ```bash
   rg -n "dangerouslySetInnerHTML|\\$\\{[^}]+\\}.*(SELECT|UPDATE|INSERT|DELETE)" src
   rg -n "WHERE id = \\?" src/server/services
   ```
4. Add or extend a test in `tests/` for every new access rule: the same-org positive case, another org (NotFound), and a role without permission (Forbidden).
5. Run `npm audit --omit=dev`.
6. Record findings with severity, file, evidence and fix in `docs/SECURITY_REVIEW.md`.
