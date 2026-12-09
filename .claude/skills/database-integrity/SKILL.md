---
name: database-integrity
description: Use when changing Margin's PostgreSQL schema or writing queries that create, update or delete business records: migrations, constraints, transactions, concurrency, indexes. Keeps migrations additive and safe on the live database.
---

# Database integrity for Margin

Margin runs PostgreSQL in production and PGlite (embedded PostgreSQL) in development and tests. Every environment uses the same SQL dialect.

## Migrations

- Add a new file, `src/server/db/migrations/000N_<name>.ts`, exporting `sql`, and append it to `MIGRATIONS` in `index.ts`. **Never edit a migration that has shipped.**
- Additive only: new tables, nullable columns or columns with defaults, wider checks, new indexes. No `DROP COLUMN`, no type narrowing, no data rewrites without a separate, reviewed backfill.
- Migrations run in a transaction under an advisory lock (`migrate()` in `client.ts`) during every Vercel build. Make each one safe to run while older code is still serving.
- Check them on both engines: `npm test` (PGlite) and `npm run test:pg` (PostgreSQL; the database name must contain `test`).
- `/api/health` returns 503 `migrations_pending` if code is ahead of the database.

## Writes

- Several statements that must succeed together go inside `db().tx(async () => { ... })`. Nested calls become savepoints.
- Read-then-write on the same row uses `SELECT ... FOR UPDATE` inside the transaction, or a compare-and-set `UPDATE ... WHERE status = 'pending'` (see `decideApproval`).
- Reference numbers come from `nextReference` or `nextSequence` (an atomic per-organization counter), never `COUNT(*)+1`.
- Every business write records `recordAudit({...})` with actor, action, entity, authorization basis and result.
- Every row carries `org_id`, and every query filters by it.

## Money and spend

- Amounts are `numeric`; round with `round2` in the domain layer.
- Spend and price queries exclude `status = 'cancelled'` purchase orders. Orders closed short keep `original_total` and count only what was received.

## Before merging

```bash
rg -n "FROM purchase_orders" src | rg -v "cancelled"    # review each hit: sums, prices and duplicate checks must exclude cancelled orders;
                                                         # single-record lookups, lists that show status and the CSV export may include them
npm test && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/margin_test npm run test:pg
```
