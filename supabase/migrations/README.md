# Migrations

Every file here is a migration for the live Supabase project
`ycvgjzbfsatzymqxbdpr` (ap-northeast-1 / Tokyo).

## Applied-live record

The live database was built up over several workstreams, some of which
applied their SQL directly through the Supabase Management API / SQL
editor instead of `supabase db push`. The files below are recorded as
**applied live** and must NOT be re-applied:

| File | Applied live | Notes |
| --- | --- | --- |
| `20261108020000_atomic_accounting.sql` | Yes — before 2026-12-03 | Atomic accounting RPCs (`accounting_clip`, `accounting_review_final`, `accounting_request_payout`, `accounting_process_payout`, `campaign_accepted_spend`). Moved here from `supabase/pending-migrations/` on 2026-12-04 (A-ARCH-07); content unchanged. |
| `20261203110000_qa_backend_sql_fixes.sql` | Yes — 2026-12-03 | QA backend SQL fixes. Moved here from `supabase/pending-migrations/` on 2026-12-04 (A-ARCH-07); content unchanged. |
| `20261203120000_enterprise_qa_db_fixes.sql` | Yes — 2026-12-03 | Enterprise QA DB fixes. Moved here from `supabase/pending-migrations/` on 2026-12-04 (A-ARCH-07); content unchanged. |
| `20261203121000_rate_limits.sql` | Yes — 2026-12-03 | DB-backed rate limiter. Moved here from `supabase/pending-migrations/` on 2026-12-04 (A-ARCH-07); content unchanged. |
| `20261204010000_unicorn_fraud_money.sql` | Yes — 2026-12-04 | Unicorn audit: fraud / money hardening (sibling workstream). |
| `20261204020000_unicorn_rate_session.sql` | Yes — 2026-12-04 | Unicorn audit: rate limits / sessions (sibling workstream). |
| `20261204030000_unicorn_background_jobs.sql` | Yes — 2026-12-04 | Unicorn audit: background jobs / scheduler tables (sibling workstream). |
| `20261204040000_unicorn_observability_db.sql` | Yes — 2026-12-04 | Unicorn audit: observability tables, alerting, reconciliation, audit hardening, money precision, indexes (observability workstream). Applied via the Management API SQL endpoint; verified live the same day. |

## Rules

- **Do not run `supabase db push` blindly.** The live database's
  migration history is the source of truth, and several files above
  were applied outside `db push`, so their versions may not be
  recorded in `schema_migrations`. A blind push could try to
  re-apply them. Before any push, compare `schema_migrations`
  against this table and reconcile first.
- New migrations go in this directory with a `YYYYMMDDHHMMSS_name.sql`
  filename, and are applied live via the Management API SQL endpoint
  (see `RECREATE-REPORT.md` for the mechanics), then recorded in the
  table above.
- Never edit a migration file after it has been applied live. A fix
  is a NEW migration file.
