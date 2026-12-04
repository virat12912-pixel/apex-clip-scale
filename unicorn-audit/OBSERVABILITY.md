# Division 12 — Observability & Business Operations

- **Date:** 2026-12-03 (IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`, repo ~/workspace/apex-site-fix at HEAD `3ce059f`, live bundle `index-BaEeOZYw.js`
- **Method:** code inspection at HEAD + live Management API read-only checks (project record, functions list, backups endpoint, SQL query endpoint for catalog/row counts). No data modified, no jobs run.
- **Headline:** observability is *logs-only, and only for edge functions, and only in the Supabase dashboard*. There is no error tracking, no performance monitoring, no alerting, no uptime check, no financial audit trail that can be trusted, no backup verification, and no disaster-recovery procedure. Point-in-time recovery is **off** and the backups endpoint returns **no backups**. Most incidents the business cares about are currently undetectable except by a user complaining.

## 0. Version anchors

Same as B-ARCHITECTURE-ASSESSMENT.md: HEAD `3ce059f`; bundle `index-BaEeOZYw.js` unchanged start→end; edge functions redeployed mid-audit 2026-12-03 06:13:48–06:14:20 UTC. Backups/PITR state below was read live at ~06:35 UTC 2026-12-03 via the Management API.

## 1. What exists today (inventory)

| Capability | Present? | What it actually is | Evidence |
|---|---|---|---|
| Centralized logs (edge functions) | **Partial** | Structured JSON lines to stdout via `_shared/logger.ts` (audit H-35): `{timestamp, level, function, message, …ids/counts}`. Collected by the Supabase dashboard. Only `accounting-handler` and `update-all-views`/`create-notification` use it consistently; many functions still use bare `console.error`. | `supabase/functions/_shared/logger.ts` (41 lines); grep shows `createLogger` imported in accounting-handler + a few functions only |
| Centralized logs (frontend) | **No** | `console.error` / `console.warn` in the browser via `src/lib/errorMapping.ts:logError` (just `console.error` with a context tag). Nothing ships browser logs anywhere. No error boundary was found that reports. | `errorMapping.ts:81-83`; `useAdminLogs.ts:75`, `useAdminUsers.ts:285` etc. |
| Error tracking (Sentry etc.) | **No** | Zero references to Sentry/PostHog/LogRocket/Datadog/Mixpanel in `package.json` or `src/`. | grep across HEAD |
| Performance monitoring (RUM/APM) | **No** | No RUM, no Web Vitals reporting, no edge-function latency metrics beyond what the Supabase dashboard shows. No timing instrumentation in code (no spans, no duration logs except ad-hoc `log.info` counts). | grep; `package.json` deps |
| DB monitoring | **Minimal** | `pg_stat_statements` extension is enabled (live catalog) — slow-query data exists *in* the DB, but nobody queries it on a schedule and no dashboard surfaces it. No connection-pool, lock, bloat, or replication monitoring (single-node, no replica). | Live extension list |
| Background-job monitoring | **No** | No job table, no run history (see BACKGROUND-PROCESSING.md). The only signal is the ephemeral HTTP response + function logs. | — |
| Financial audit logs | **Partial, untrustworthy** | `admin_logs` (123 rows live) records admin money actions from the RPCs (approve/reject/review/payout/delete — enterprise audit verified rows present). **But:** any admin can insert arbitrary rows via PostgREST (`H-DB-02`, HTTP 201 proven), UPDATE/DELETE are blocked but fabrication is open, and the frontend itself inserts logs (`useAdminLogs.ts:60-80`). There is no append-only guarantee, no hash chain, no separate audit store. `request-payout` (creator action) logs nothing by design. | H §8; `useAdminLogs.ts` |
| Security event logging | **Minimal** | Auth events exist in GoTrue's own logs (dashboard). In-app: banned-callers get 403s (logged as function errors where they occur); failed logins, role changes, and ban/unban are logged only insofar as `admin-change-role` / `admin-update-user` write `admin_logs` rows — which are fabricable (§1, above). No dedicated security-event stream, no login-anomaly detection, no webhook on admin actions. | `admin-change-role/index.ts`, `admin-update-user/index.ts` |
| Alerting | **No** | No alerting config in repo (no PagerDuty/Opsgenie/webhook, no Supabase alert rules committed, no GH Actions notification step beyond the default). Nothing pages anyone for anything. | grep for alert/webhook/pagerduty/opsgenie — none |
| Admin activity history | **Partial** | `admin_logs` table + `useAdminLogs` UI. Covers money actions; does **not** cover: campaign create/edit/delete, role changes are covered only via the function's own insert (not via a trigger — if the function fails after the role change, no log), brand-application decisions (no log sender found), user bans via `admin-update-user` (logs, but see fabricability), or *reads* (no read audit at all). | `useAdminLogs.ts`; RPC log inserts in `20261108020000_atomic_accounting.sql:176,291,298,366` |
| Uptime / synthetic monitoring | **No** | No uptime check, no synthetic submit/login probe, no status page reference in repo. | — |
| Backup verification | **No** | Backups endpoint (live): `{"pitr_enabled": false, "walg_enabled": true, "backups": [], "physical_backup_data": {}}` — **PITR is OFF and no backups are listed.** No restore test, no backup-age check, no documented RPO/RTO. `walg_enabled: true` means WAL archiving is on at the platform level, but without PITR enabled it is not a usable point-in-time restore path for the operator. | Management API `GET /v1/projects/ycvgjzbfsatzymqxbdpr/database/backups`, live |
| Disaster recovery procedures | **No** | No DR runbook in repo. `recreate_migrate.py` / `load_schema.py` / `recreate_id_mapping.json` exist from the Dec 2 project rebuild — they are how the *current* project was built, not a tested restore procedure for *this* project. No documented RPO/RTO, no failover project, no tested restore. | Repo file list; `RECREATE-REPORT.md` |
| CI / deploy observability | **Partial** | GH Actions `ci.yml` (test + typecheck + lint + build). Enterprise audit reports CI red at HEAD (lint: 3 errors) — i.e. the signal exists and is currently failing, which means it is either ignored or not gating deploys. Lovable deploys the frontend outside CI, so CI status does not gate what is live anyway. | `.github/workflows/ci.yml`; enterprise TEST-COVERAGE.md |
| Notification delivery observability | **No** | In-app notifications have no delivery/read tracking beyond the `read` boolean. No email channel exists, so there is nothing to monitor there either. | `notifications` table schema |

**Net inventory:** the system can tell you *what its edge functions printed to stdout, if you go looking in the dashboard*. It cannot tell you anything else, and it tells nobody anything unprompted.

## 2. Backup & PITR — live verification (read-only)

Performed via Management API, no changes made:

| Check | Result |
|---|---|
| Project status | `ACTIVE_HEALTHY`, region ap-northeast-1, Postgres 17.12, created 2026-12-02 |
| `GET /v1/projects/ycvgjzbfsatzymqxbdpr/database/backups` | `pitr_enabled: false`, `walg_enabled: true`, `backups: []`, `physical_backup_data: {}` |
| Migration history | `supabase_migrations` schema does not exist (live SQL check) — no CLI record of what was applied; DB built by direct application |
| Restore test | None found in repo; none performed (out of scope for audit-only, and a restore test needs a target project) |

**Interpretation (confirmed, not suspected):** there is no point-in-time recovery and no listed backup to restore from. Supabase's platform may retain base backups outside this endpoint's listing on some plans, but from the operator's side there is *no verifiable backup*. Until PITR is enabled (paid add-on on most plans — needs Ramon's decision, not an engineer's) and a restore is test-proven on a scratch project, the honest statement is: **a bad migration, an accidental `DELETE`, or a compromised service-role key has no recovery path except re-running the Dec 2 rebuild scripts against whatever data can be salvaged.** At 66 profiles / 112 submissions the data is small enough to export by hand today — that export does not exist as a scheduled job either.

## 3. Incidents that currently CANNOT be detected

Each row is an incident class with its detection gap. "Cannot" means: no log, metric, alert, or persisted state would surface it without a human noticing a symptom.

| # | Incident | Why it cannot be detected |
|---|---|---|
| 1 | Nightly view refresh stops running (cron dead/disabled/secret rotated) | No run record, no freshness check, no alert. Earnings silently freeze. First symptom: a creator complains days later. |
| 2 | `update-all-views` silently skips its tail (8-min guard) | Skipped rows exist only in an ephemeral HTTP response. No persisted run record. |
| 3 | Scraper API outage | No health check on the scraper from this system; fetch functions fail over to paid providers (burning quota) or fail open; nothing records "scraper down". The enterprise audit learned of outages from the operator, not from monitoring. |
| 4 | Paid-provider quota exhaustion (Apify/SocialCrawl/ReefAPI/YT API) | No quota tracking anywhere; in-memory rate limit is per-instance and resets on deploy. First symptom: fetches start failing. |
| 5 | Earnings discrepancy (wallet vs accepted spend vs `spent_budget`) | No reconciliation job. The enterprise audit found $0.00 drift by hand — that check is not automated and not scheduled. A drift introduced tomorrow would sit until the next manual audit. |
| 6 | Payout marked "paid" but never sent (or sent to wrong address) | "Paid" is a self-asserted flag with no external reference (A-ARCH-05). No reconciliation against PayPal/USDC records exists because no such records are captured. |
| 7 | Campaign budget exhaustion / overspend in progress | No budget alert. `campaigns.health_status` exists (`healthy/needs_attention/underperforming`) but nothing was found that *updates* it on a schedule or alerts on it — it is read in `AdminDashboard` but its writer is unclear (suspected: set at creation / manual; not verified). A campaign can blow through budget between admin visits. |
| 8 | Submission processing silently failing at scale | Per-clip `processing_failed` outcomes are visible only to the creator in the UI. No aggregate count, no alert on failure-rate spike. |
| 9 | Banned creator submitting / banned admin acting (H-DB-03 class) | The hole is a *missing* check — successful submits by banned users look identical to normal submits in every log. No anomaly detection. |
| 10 | Admin log fabrication / tampering (H-DB-02) | Fabricated rows are indistinguishable from real ones (same table, same shape, no signature). Detection would require correlating every log row against RPC behaviour — not done. |
| 11 | Unauthorized access attempts (brute force, token abuse, RLS probes) | GoTrue logs exist in the dashboard but nothing watches them; edge 401/403s go to stdout only. No failed-login alerting, no unusual-activity detection. |
| 12 | Frontend errors in production (submit hang, blank pages) | Browser errors go nowhere. U-HIGH-02 (blank black admin pages) and B-CRIT-01 (submit hang) were both found by humans, not by monitoring. |
| 13 | Database pressure (slow queries, connection exhaustion, lock contention) | `pg_stat_statements` is enabled but unqueried; no dashboard, no alert thresholds. The first symptom would be timeouts. |
| 14 | Storage abuse (avatar SVG XSS already demonstrated; large uploads) | No storage monitoring, no upload-rate alerting; bucket policies are the only control. |
| 15 | Data loss (accidental delete, bad migration) | No PITR, no backups listed, no delete alerting. `admin_logs` would record a *deliberate* delete-submission, but a direct SQL/PostgREST delete of other rows leaves no application-level trace. |
| 16 | Realtime outage (stale dashboards) | No health signal for Realtime channels; a dropped socket looks like "no new activity". |
| 17 | Deploy regression (bad bundle / broken edge function) | No smoke test after deploy, no error-rate alert, no rollback trigger. CI is red and doesn't gate Lovable deploys anyway. The live bundle changed between audits with no deploy record in the repo. |
| 18 | Duplicate notifications / missing notifications | No delivery tracking; duplicates are noticed only by users seeing two identical bell items. |

## 4. Recommended dashboards & alerts

Prioritised by "money or data loss first". All are implementable with the current stack (Supabase dashboard + a small scheduled SQL/function + a webhook) — no new vendor is *required* for the P0 tier, though an error-tracking service is the right P1 buy.

### P0 — build this week (all are SQL + a schedule + a webhook to the operator)

| Dashboard / alert | Signal (concrete query/check) | Threshold / action |
|---|---|---|
| **Refresh freshness** | `max(submissions.updated_at)` for pending/approved rows; or a `job_runs` row (see BACKGROUND-PROCESSING.md §7.1) | No successful `update-all-views` run in 26 h → alert. No view update on any pending submission in 48 h → alert. |
| **Ledger reconciliation (daily)** | `campaign_accepted_spend(c)` vs `campaigns.spent_budget` per campaign; `sum(wallets.pending+locked+paid)` vs `sum(final_earnings of approved/paid finals)` + clip earnings | Any non-zero drift → alert (this is the enterprise audit's manual check, automated). |
| **Payouts awaiting action** | `payouts` in `pending` > 48 h; `paid` rows with no external reference (once A-ARCH-05 is fixed) | Daily digest to admin; >72 h pending → alert. |
| **Budget exhaustion** | `spent_budget / total_budget` per active campaign | >80% → warn; >95% or `spent >= total` with active status → alert. |
| **Submission failure rate** | Count of `processing_failed` outcomes / total submits per day (needs a persisted outcome — today only the UI shows it; log it from `useSubmissions` failure path or from `process-submission` errors) | Failure rate >10% or >5 failures/day → alert. |
| **Backup / PITR status** | Weekly check of the backups endpoint + `pitr_enabled` | PITR off → standing alert until enabled; no backup in 7 days → alert. |

### P1 — build this month

| Dashboard / alert | Signal | Notes |
|---|---|---|
| **Error tracking (buy Sentry or equivalent)** | Frontend exceptions + edge-function errors with stack/context | This single purchase closes incident classes 12 and 17. Until then, browser errors are invisible by design. |
| **API error-rate dashboard** | Edge-function 4xx/5xx counts by function from Supabase logs (or a `function_calls` rollup) | Alert on 5xx spike or on `fetch-*-views` error rate >20%. |
| **DB pressure** | `pg_stat_statements` top queries by mean time; `pg_stat_activity` counts; lock waits | Weekly review + alert on mean query time >1 s for the top-5 queries. |
| **Scraper health** | Synthetic probe: fetch a known video's views every hour, record success/latency | Down for 2 consecutive probes → alert (this is the dependency that has already failed 7 times). |
| **Unusual account activity** | Failed logins per IP/user, role changes, ban/unban events, `admin_logs` inserts not matching an RPC (fabrication detector: log rows with no corresponding money-action) | Daily review; role change → immediate notification to the other admin. |
| **Notification delivery** | Duplicate `(user_id, type, related_id)` counts; notifications with no corresponding state change | Weekly; also validates the A-BG-02 outbox fix. |
| **Queue backlog** (once the job table exists) | `background_jobs` rows in `pending` older than 1 h; `failed` rows not yet DLQ'd | Backlog >50 or oldest >2 h → alert. |

### P2 — when scale demands it

- Uptime/synthetic monitoring (login → submit → approve happy-path probe on a schedule against a staging project, never production).
- Storage abuse dashboard (uploads per user/day, bucket sizes).
- Realtime health (channel disconnect rate).
- Per-campaign analytics dashboard for clients (read from the server aggregate in B §5.4, not from client-side scans).

## 5. Business operations gaps (beyond tooling)

- **No ops runbook.** There is no document stating: who is paged, what "the refresh is down" means, how to re-run a failed refresh safely, how to reverse a wrong payout, how to ban/unban, or how to restore from backup. The Dec 2 rebuild is documented as a *build* (`RECREATE-REPORT.md`), not as a *recovery* procedure.
- **No on-call / ownership.** Nothing in the repo names an owner for the cron, the scraper, or the ledger. The fix agent and the audits are currently the monitoring system.
- **No deploy record.** Deploys happen via Lovable publish (frontend) and direct dashboard/CLI application (DB + functions) with no manifest, no changelog entry, and no smoke test. The mid-audit redeploy (06:13–06:14 UTC, all 20 functions) has no corresponding commit.
- **No data-retention / cleanup policy.** QA test data from three audits sits in production tables (test campaigns, test users, fabricated admin-log probe row `73938e8b…`, orphan social row `a60ef53d…`). No cleanup has been authorised. Test data inflates every count and will confuse every future reconciliation.
- **No incident history.** There is no incident log. The scraper's 7 outages, the Nov 30 deploy-loop rupture, and the Telegram-bot failures (from user memory) are known only from conversation, not from any system record. The next identical incident will be diagnosed from scratch.

## 6. What good looks like, minimally (the P0 observability floor)

1. One `job_runs` table + freshness alert (closes incidents 1–2).
2. One daily reconciliation SQL run with an alert on drift (closes 5; the query already exists as `campaign_accepted_spend` vs stored spend).
3. PITR enabled + a restore proven on a scratch project + a weekly backup-age check (closes 15's worst case).
4. `admin_logs` insert restricted to RPCs / service_role only (closes the fabrication that makes 10 undetectable; H-DB-02's fix).
5. An error-tracking service for the frontend (closes 12, 17).
6. A scraper health probe (closes 3, the most-failed dependency).

Everything else in §4 is genuinely P1/P2. The six items above are the difference between "we find out from a user" and "we find out from the system" for the incidents that cost money or data.

## 7. New bugs found (this workstream)

| ID | Sev | Title | Evidence / reproduction |
|---|---|---|---|
| **A-OBS-01** | **High** | **No point-in-time recovery and no backups listed on the live project.** Management API `GET …/database/backups` → `pitr_enabled: false`, `backups: []`. A bad migration / accidental delete / compromised service key has no verifiable recovery path. | Live Management API response, 2026-12-03 ~06:35 UTC (read-only GET). |
| **A-OBS-02** | **High** | **No alerting exists for any incident class.** No alert config, webhook, or paging in repo or (verifiably) in the project; §3 lists 18 incident classes that are undetectable except by user complaint. The refresh-stops-running case (§3.1) is the most likely to bite first given A-ARCH-03. | Repo-wide grep (alert/webhook/pagerduty/opsgenie/sentry: none); no job/run tables live. |
| **A-OBS-03** | Medium | **Frontend errors are invisible in production.** `logError` is `console.error` only; no error tracking, no reporting endpoint, no error boundary reporting. B-CRIT-01 and U-HIGH-02 were both found by humans. | `src/lib/errorMapping.ts:81-83`; zero error-tracking deps in `package.json`. |
| **A-OBS-04** | Medium | **Audit trail is not tamper-evident and is partly frontend-written.** `admin_logs` accepts inserts from any admin via PostgREST (H-DB-02 proven HTTP 201) and from the frontend (`useAdminLogs.ts:60-80`); no hash chain, no append-only enforcement, no separate store. A fabricated row is indistinguishable from a real one. | H §8 + code; carried as observability impact (root cause already filed as H-DB-02). |
| **A-OBS-05** | Medium | **No reconciliation runs anywhere — ledger correctness is verified by hand, per audit.** The enterprise audit's $0.00-drift result was a one-off manual check. No scheduled job, function, or UI re-runs it. | No reconciliation function/RPC/UI in code; no job tables live. |
| **A-OBS-06** | Medium | **CI is red at HEAD and does not gate what is live.** Enterprise TEST-COVERAGE.md: lint fails (3 errors); Lovable publishes the frontend outside CI, and DB/functions are applied directly. A failing gate that gates nothing is worse than no gate — it trains everyone to ignore it. | Enterprise TEST-COVERAGE.md; `.github/workflows/ci.yml` vs Lovable deploy path (`client.ts` comment). |
| **A-OBS-07** | Low | **No scraper health signal despite 7 prior outages.** The most-failed dependency has no probe, no latency record, and no status page. Outages are learned from the operator. | No probe/synthetic check in repo; outage history from enterprise audit §0. |
| **A-OBS-08** | Low | **Production contains unaudited QA test data with no cleanup owner.** Test campaigns/users/log rows from three audits (incl. the fabricated admin-log probe `73938e8b…` and orphan social row `a60ef53d…`) remain live; no cleanup authorised, no retention policy. | Live row counts + H §11/§14 inventories (test IDs listed there). |

## 8. Top 3 architectural risks (Division 12)

1. **No recovery (A-OBS-01).** PITR off, no backups listed, no migration history, no tested restore. This is the only risk in this audit that is unrecoverable *after* it happens. Everything else can be fixed after an incident; data loss cannot.
2. **No detection (A-OBS-02 + §3).** Eighteen incident classes — including the refresh stopping, the ledger drifting, and a payout never being sent — produce no signal. The platform's monitoring system is currently its users complaining.
3. **No trustworthy audit trail (A-OBS-04).** The one record that would resolve a money dispute (admin_logs) can be fabricated by any admin from the frontend, and the payout flag it would corroborate is self-asserted. In a dispute with a creator or a client, the platform cannot prove what happened.

## 9. What was blocked / not verified

- **Supabase Auth/Storage live checks via `sb_api.py`: BLOCKED.** The registered API key is rejected by this project (`/auth/v1/settings` → 401 Invalid API key). Auth provider/SMTP configuration, storage bucket inventory, and live RLS probes could not be re-verified here; the enterprise audit's findings stand. All live facts in this report come from the Management API (project, functions, backups, SQL query endpoint), which worked.
- **Supabase dashboard alert/log-retention settings:** not visible via the Management API endpoints used; whether any dashboard-native log alert exists is **unverified** (none is committed in repo, which is the evidence for A-OBS-02).
- **PITR cost/plan availability:** enabling PITR is a plan/billing decision for Ramon; not verified which plan the project is on.
- **Log retention window** for edge-function stdout in the dashboard: not verified (plan-dependent); the claim is only that logs are the *sole* record, not how long they persist.
- **Live browser / error observation:** not possible from this subagent; frontend error invisibility is a code finding.
