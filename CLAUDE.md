# Instructions for Claude

## Commits

- Author and commit every change as **Muhammad Khan <s1942405@online.houstonisd.org>**.
  Before committing, run:
  `git config user.name "Muhammad Khan" && git config user.email "s1942405@online.houstonisd.org"`
- Do not add `Co-Authored-By`, `Claude-Session` or any other attribution trailer to commit messages,
  and do not credit Claude, Copilot or any other assistant as an author or co-author.
- The same applies to pull request descriptions: no "Generated with" footers or assistant credits.

## Project conventions

- Every query in `src/server/services` is scoped by `org_id`; another organization's record raises `NotFoundError`. Permissions are checked in services with `assertCan`, not only in pages.
- Commitments (approvals of requests, awards, purchase orders, contract execution) always go through `createApproval`; the requester can't decide their own. AI agents never approve, sign or issue orders.
- Migrations are additive and never edited once shipped (`src/server/db/migrations/`). Vercel runs them on every build, so a preview must not share the production database.
- Never show success before the server or provider confirms it, and never show demo or fixture data as real (fixtures live only in `tests/fixtures/`).
- New UI uses the shared components and the tokens in `src/app/globals.css`. Don't restyle the public homepage unless asked.
- Don't deploy to production (push `main`) or send real supplier email without the owner's explicit go-ahead. When pushing, push `main` alone first and wait for Vercel's production check.

## Verification

`npm run typecheck`, `npx eslint src tests e2e`, `npm test`, `npm run test:pg` (needs `TEST_DATABASE_URL`), `npm run build`, then `npm run e2e` (needs `E2E_DATABASE_URL`). Record results in `docs/PRODUCTION_TEST_RESULTS.md`.

Project skills in `.claude/skills/`: `production-readiness`, `margin-security-review`, `procurement-workflow-testing`, `database-integrity`, `integration-verification`, `ui-consistency`.

## Documentation

`docs/PRODUCTION_READINESS_AUDIT.md`, `docs/SECURITY_REVIEW.md`, `docs/PRODUCTION_DEPLOYMENT.md`, `docs/INTEGRATION_SETUP.md`, `docs/PRODUCTION_TEST_RESULTS.md`, `docs/REMAINING_BLOCKERS.md`, `docs/DEVELOPMENT_HANDOFF.md` (architecture).
