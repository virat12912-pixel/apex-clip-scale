# Backup & Restore Runbook

Project: `ycvgjzbfsatzymqxbdpr` (ap-northeast-1 / Tokyo).
Live site: https://amplifyclipping.lovable.app

## Status (verified live 2026-12-04)

| Layer | State |
| --- | --- |
| Supabase PITR | **OFF** (`pitr_enabled: false`, `backups: []`). See below. |
| Scheduled JSON backup | **ON** — daily `backup-database` edge function (pg_cron `ops-backup-daily`, 03:00 UTC) exports all 25 public tables to the private `backups` storage bucket. |
| Restore proof | **PASSED 2026-12-04** — `scripts/verify-backup-restore.py` restored the newest backup into a scratch schema and matched all 25 tables' row counts against the counts recorded at export (1,304 rows). |

## PITR — the $100/month decision (A-OBS-01)

Point-in-time recovery is a **paid add-on** on this project, not a
free toggle. Billing add-ons (checked live 2026-12-04):

- `pitr_7` — $100/month (7 days of recovery)
- `pitr_14` — $200/month
- `pitr_28` — $400/month

No PITR variant is selected (`selected_addons: []`). Enabling it is
Ramon's billing decision — it cannot be turned on from code, and it
must not be enabled without his go-ahead. Until he decides, the
scheduled JSON backup below is the backup.

## RPO / RTO (JSON backup)

- **RPO 24 hours.** One export per day (03:00 UTC). Anything written
  after the last export is not in any backup until the next run.
  (PITR, if enabled, would take RPO to minutes.)
- **RTO ~1 hour** for a data restore: download the newest backup,
  load it into a scratch schema, compare counts, then apply the
  affected tables to production. A full-project rebuild (new Supabase
  project + Auth users + storage objects + functions) is a longer,
  manual job — see `RECREATE-REPORT.md`; the JSON backup covers
  database rows only.

## What the backup contains — and what it does not

Exported (25 tables, one `SELECT` each, `database_backups` run row
records per-table counts + storage path):

`profiles`, `wallets`, `user_roles`, `campaigns`, `social_accounts`,
`submissions`, `final_submissions`, `final_submission_reviews`,
`payouts`, `notifications`, `admin_logs`, `campaign_assignments`,
`campaign_disqualifications`, `brand_applications`,
`account_deletion_requests`, `rate_limits`, `job_runs`,
`notification_outbox`, `dead_letters`, `health_checks`, `alerts`,
`scraper_health_probes`, `reconciliation_runs`, `frontend_errors`,
`database_backups`.

**Not exported, by design:**

- **Auth users** (GoTrue). Recreate via the Admin API on a rebuild
  (see `RECREATE-REPORT.md`); `profiles` rows reference them by id.
- **Storage objects** (campaign images, avatars, screenshots in
  `campaign-images`, `final-submissions`, etc.). Back these up
  separately if they ever need point-in-time recovery — today there
  is no automated storage backup; the objects live only in the
  bucket.

## Failure mode: the 1,000-row cap

Each table is read in ONE select. PostgREST caps at 1,000 rows, so
the export **fails loudly** if any table exceeds 1,000 rows — a
silently truncated backup is worse than no backup. The run row is
marked `failed` and the error names the table. When a table crosses
1,000 rows, the export must page (read in chunks) before the next
run. Every live table is far below 1,000 rows today.

## How to verify a backup (restore proof)

```sh
python3 scripts/verify-backup-restore.py
```

It downloads the newest backup from the private `backups` bucket
with the service key (fetched in-process only, never printed),
loads every table into a scratch `backup_restore_test` schema,
compares each table's restored row count against the count recorded
in the `database_backups` run row at export time, prints PASS/FAIL
per table, then drops the scratch schema. It never touches live
tables. Re-run it after any backup change, and after any restore.

## How to restore (real incident)

1. **Stop the bleeding.** Pause the pg_cron jobs (`update cron.job
   set active = false where jobname like 'ops-%'` and the sibling
   `amplify-%` jobs) so scheduled writes do not race the restore.
2. **Pick the backup.** Newest file in the `backups` bucket, or the
   last known-good one from `database_backups` (check `status =
   'ok'` and `row_total`).
3. **Restore to scratch first.** Run
   `scripts/verify-backup-restore.py` — it proves the file parses
   and the counts match.
4. **Apply to production.** There is no one-click restore. For the
   affected tables only, load the backup rows into production with
   the accounting flag set (`select
   set_config('app.accounting_rpc','on',true); ...`) — direct writes
   to `wallets` / `submissions` / `payouts` are blocked by
   `guard_accounting_write()` otherwise. Prefer restoring the whole
   affected table from the backup over hand-editing rows.
5. **Reconcile.** Run `reconcile-ledger` (or the
   `run_reconciliation()` RPC) and confirm `$0.00` drift on all
   three checks before re-enabling the cron jobs.
6. **Re-enable** the cron jobs and watch the next `health-check`
   run.

## Schedule (pg_cron, created ad-hoc — not in the repo)

| Job | Schedule (UTC) | Function |
| --- | --- | --- |
| `ops-health-check-hourly` | `0 * * * *` | `health-check` |
| `ops-scraper-probe-hourly` | `30 * * * *` | `scraper-health-probe` |
| `ops-reconcile-daily` | `0 2 * * *` | `reconcile-ledger` |
| `ops-backup-daily` | `0 3 * * *` | `backup-database` |

The jobs call the functions with `x-scheduler-token`
(`SCHEDULER_TOKEN` project secret) and live in `cron.job`. They are
intentionally not committed to the repo: the job definitions embed
the scheduler token. The sibling workstream's jobs
(`amplify-complete-expired`, `amplify-daily-views-refresh`,
`amplify-drain-outbox`) share the same scheduler — do not build a
parallel one.
