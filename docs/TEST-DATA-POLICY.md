# Test-Data Policy (A-OBS-08)

**Rule, first: do NOT delete any test data without Ramon's explicit
authorization naming the exact row IDs.** Inventory is the only
action taken here. Nothing in this file authorizes a cleanup, and no
cleanup has been done.

## Why this exists

QA, enterprise, fraud, simulation and observability workstreams all
create test rows in the live database (there is no staging project).
Those rows are mixed into the same tables as real data, and some of
them are deliberately corrupt (forced-drift tests, fabricated
probes). Deleting them without knowing which workstream owns them
would destroy evidence other agents are still using — and deleting
real rows by pattern-matching a name prefix would destroy user data.

## Inventory (live counts, 2026-12-04 ~22:00 IST)

Counts reproduce with:

```sql
select count(*) from public.campaigns
  where name like 'QA-%' or name like 'UNICORN-%'
     or name like 'W2QA-%' or name like 'ENT-%';
select count(*) from public.profiles
  where email ilike 'qa-%' or email ilike 'w2qa-%'
     or email ilike '%unicorn%' or email like '%@example.com';
```

| Scope | Count | How to recognise it |
| --- | --- | --- |
| Test campaigns | 75 | `name` starts `QA-%`, `UNICORN-%`, `W2QA-%`, `ENT-%` |
| Test profiles | 71 | email `qa-*`, `w2qa-*`, `*unicorn*`, or `*@example.com` |
| Test submissions (on test campaigns) | 147 | `submissions` joined to a test campaign above |
| Test payouts (on test campaigns) | 21 | `payouts` joined to a test campaign above |

Counts grow as workstreams run — re-run the queries, do not trust
this table after a week.

## Owners (by name prefix)

| Prefix | Owner workstream | Examples |
| --- | --- | --- |
| `QA-%` | QA / Batch 1 fixes | `QA-FIX-*`, `QA-BE*`, `QA-EDGE-*`, `QA-SEC-*`, `QA ADMIN TEST` (`3549957c-684d-4785-9d96-ad5c8004891d`) |
| `UNICORN-%` | Unicorn audit | `UNICORN-FRAUD-*`, `UNICORN-SIM-*` |
| `W2QA-%` | Wave 2 QA | |
| `ENT-%` | Enterprise QA | `ENT-DB *`, `ENT-FAIL *`, `ENT-FIN *` |
| `OBS-TEST-*` | Observability workstream | All OBS-TEST test data was **deleted** in cleanup on 2026-12-04 (residue: 0 profiles / 0 campaigns / 0 submissions). Audit rows (health checks, alerts, reconciliation runs, admin_logs) were intentionally kept as the record. |
| `@example.com` | Any workstream | Test auth users (hCaptcha blocks password sign-in, so tests use magic-link sign-in). |

Also live: 1 `admin_logs` row with action
`ent_db_fabricated_probe` (probe `73938e8b-5fac-4689-ac07-95daebb3a154`)
— a deliberately fabricated probe row from the enterprise workstream;
it is audit evidence, not a real event.

## Rows that are NOT test data — never delete

- **Ramon's own pending submissions** (his real account, real clips,
  awaiting review): submission `90723315` (reel `DfrnmB0o2cR`) and
  submission `1c917b00` (reel `DfmahqMvLej`). He has said explicitly
  they must NOT be deleted without his say-so.
- **The genuine stale-payout alert** (`alerts` id
  `6beb5d10-70cc-4f20-bb9a-57cd7dc930b9`, `health:payouts`,
  $2,620.73 pending since 2026-10-12) — a real payout awaiting
  Ramon's decision, not test data.
- Anything not matching the patterns above. When in doubt, it is real.

## Cleanup rule

1. Cleanup needs **Ramon's authorization by named ID** — a list of
   exact row IDs (campaign / profile / submission / payout) he
   approved for deletion. A prefix ("delete all QA-*") is not
   authorization.
2. The person doing the cleanup records the IDs deleted, when, and
   whose approval — in this file's history (git) and in an
   `admin_logs` row.
3. Auth users are deleted through the Admin API (which cascades to
   `profiles`); never delete `profiles` rows directly and leave
   orphaned auth users.
4. Money rows (`wallets`, `payouts`, `submissions`, `final_submissions`)
   can only be removed through the accounting RPCs or with the
   `app.accounting_rpc` flag — direct deletes are blocked by
   `guard_accounting_write()`. Run `reconcile-ledger` after any
   cleanup and confirm `$0.00` drift.
