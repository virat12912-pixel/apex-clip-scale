# FIX REPORT — Unicorn audit batch

**Repo:** `~/workspace/apex-site-fix` · **Site:** https://amplifyclipping.lovable.app
**Backend:** Supabase project `ycvgjzbfsatzymqxbdpr` (Tokyo)
**Batch approved by Ramon:** 2026-12-04 ~02:02 IST
**Coordinator verification completed:** 2026-12-04 ~22:15 IST
**Status: CODE + BACKEND DONE AND VERIFIED LIVE. GITHUB PUSH PENDING — the push-files approval card timed out unanswered (2026-12-04 ~22:18 IST); the push was NOT performed. Do NOT deploy via Lovable until the push lands. The parent must re-raise the push approval with Ramon.**

## Deploy record (as of this writing)

| Step | Status | Evidence |
|---|---|---|
| 4 unicorn migrations applied live | DONE | `20261204010000_unicorn_fraud_money.sql`, `20261204020000_unicorn_rate_session.sql`, `20261204030000_unicorn_background_jobs.sql`, `20261204040000_unicorn_observability_db.sql` — all via Management API SQL endpoint; tables/triggers verified live by the coordinator (see below) |
| Edge functions redeployed (final end-of-batch redeploy, current tree) | DONE | 23/23 HTTP 201, 2026-12-04 ~22:0x IST: create-campaign, create-notification, fetch-instagram-views, fetch-tiktok-views, fetch-youtube-views, process-submission, refresh-views, update-all-views, verify-instagram-bio, verify-tiktok-bio, verify-youtube-bio, backup-database, drain-notification-outbox, health-check, reconcile-ledger, report-frontend-error, scraper-health-probe, calculate-earnings, delete-submission, process-payout, request-payout, reject-submission, review-final-submission |
| Quality gates (final tree, coordinator) | DONE | `npx tsc --noEmit` clean; `npx vitest run` 135/135 pass (15 files); `npm run lint` clean (one JSX-comment placement error in CampaignDetail.tsx found and fixed by the coordinator during integration); `npm run build` clean in 52.61s |
| Local build bundle | DONE | `dist/assets/index-CQg5f43D.js`, 1,466,094 bytes, md5 `141a06da429fdc0fe679f2ba3b3d092e` |
| GitHub push to main (168 files) | **PENDING — APPROVAL TIMED OUT** | push-files approval `connector-attempt-a21694fe…` expired unanswered; nothing was pushed. Manifest at `/tmp/unicorn_push_final.txt` (168 paths). Re-run `github push-files --owner virat12912-pixel --repo apex-clip-scale --branch main --message "Unicorn audit fixes: …" --source-dir ~/workspace/apex-site-fix --paths-file /tmp/unicorn_push_paths` after Ramon approves. |
| Stale remote paths (delete after push) | PENDING | 8 paths remain in remote main and are deleted locally — remove via `delete_file` after the push lands: `src/pages/Launch.tsx`, `src/pages/AdminPayouts.tsx`, `src/components/dashboard/ClientBalanceSection.tsx`, `src/hooks/useClientBalance.ts`, `supabase/pending-migrations/20261108020000_atomic_accounting.sql`, `supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql`, `supabase/pending-migrations/20261203120000_enterprise_qa_db_fixes.sql`, `supabase/pending-migrations/20261203121000_rate_limits.sql`. They are unimported/unrouted, so they cannot change the bundle; this is repo cleanliness only. |
| Lovable `deploy_project` | **NOT DONE — blocked on push** | Do not deploy before the push lands. |
| Live bundle after deploy | NOT YET | Current live bundle is still `index-CyHAwS9u.js` (hCaptcha deploy). After Lovable deploy, verify the live bundle is `index-CQg5f43D.js` (md5 `141a06da…`). |

**Bundle checks (local build, coordinator):** new strings present — "This video is from @" ×1, "Please verify it in Social Accounts" ×1, "Fetching views" ×3, "This clip was already submitted" ×2, "needs":"need"} attention" (dynamic "1 needs attention") present, "already been processed" ×2 (case-insensitive). Deleted pages absent (LaunchCampaign, AdminPayouts, useClientBalance, ClientBalanceSection: 0 hits). Old-project refs: exactly 1 — the deliberate `OLD_SUPABASE_STORAGE_HOST` rewrite constant in `campaignImage.ts` (`htkcortbngtlkjkmgbca.supabase.co` next to the new host), which rewrites legacy image URLs to the new host at runtime. No live asset comes from the old project (all 6 campaign image URLs return HTTP 200 on the new bucket).

## How this batch was built

Seven workstreams, each verified live by its agent, then integrated and re-verified live by the coordinator:

| # | Workstream | Agent result |
|---|---|---|
| WS1 | Fraud + payout rules | Complete 2026-12-03 21:36 UTC. Migration `...010000`, 13 functions deployed, tsc clean, vitest 107/107 |
| WS2 | Rate limits, session, storage | Complete 2026-12-03 21:19 UTC. Migration `...020000`, 9 functions deployed, tsc clean, vitest 106/107 (1 failure was WS4's auth check, since fixed) |
| WS3 | Scheduler + background jobs | Complete 2026-12-03 21:47 UTC. Migration `...030000`, 5 functions deployed, vitest 107/107 |
| WS4 | Observability, backups, DB | Complete 2026-12-03 21:48 UTC. Migration `...040000`, 6 functions deployed, tsc clean, vitest 107/107, lint clean |
| WS5 | Frontend UX + dead code | Complete 2026-12-03 21:02 UTC. tsc clean, vitest 67/67 |
| WS6 | Mobile layout + submit re-check + ownership message + no-save + re-submit/duplicate | Complete 2026-12-03 21:57 UTC. 4 functions deployed, tsc clean, vitest 135/135. Full write-up: `FIX-REPORT-MOBILE-NOSAVE.md` |
| WS7 | Auto-refresh views on Approve | Complete 2026-12-03 22:04 UTC. Frontend only, no redeploy needed, tsc clean, vitest 119/119 |

## Findings — what was done and the live evidence

### Highs

**FRAUD-1 — same video paid twice via URL variant — FIXED, re-verified live by the coordinator.**
Canonical clip key (`tiktok:<id>`, etc.) via new `supabase/functions/_shared/normalize-clip-url.ts`; trigger `trg_submission_clip_key` (BEFORE INSERT/UPDATE) blocks variants; approve/process guards return 409. Coordinator re-test: PostgREST INSERT as test creatorA of `https://www.tiktok.com/@nikook218/video/7714348533188463902?lang=en` into campaign F1 → **HTTP 400 "This video has already been submitted"**. DB check: 33 rows carry clip_key `tiktok:7714348533188463902`, latest created 2026-12-03 21:07:22 UTC — none after the fix deployed (~21:36 UTC). **Caveat:** the unique partial index on `clip_key` was NOT created — the 33 legacy duplicate rows block it without an authorized cleanup; the trigger enforces for new rows. Backfill: 187 rows keyed.

**FRAUD-2 — same video paid to multiple creators — FIXED, re-verified live by the coordinator.**
A verified handle belongs to one creator. Coordinator re-test: `verify-tiktok-bio` as test creatorB for account `4b1877f6…` (TikTok @nikook218, already verified by creatorA) → **HTTP 409 "This account is already verified by another creator"**. Direct-SQL verify is blocked by trigger. Process-submission author check is defense-in-depth and was not live-verified (no live path exercises it).

**UNI-BIZ-01 / I-DB-01 — partial payout strands the remainder — FIXED, verified live.**
Remainder stays payable via further partials against the same final until the full amount is paid. Coordinator DB check on campaign UNI-FRAUDFIX U1 (`394d3114-369e-4dd4-9efd-5ba3e7c364f8`): **two $10 paid payouts** (`2b0c4144…` 21:29:24 UTC, `a97d2e77…` 21:29:35 UTC); final flips to `paid` only at full amount. **POLICY FLAG — prominent, Ramon can overrule:** the remainder stays payable via further partials. If he wants auto-pay remainder or show-as-stranded instead, say so. (A live-testing bug was found and fixed during WS1: global-eligibility subquery used bare `sum(amount)` → 42702 ambiguous; fixed to `sum(pay.amount)`, regression test added, migration re-applied, re-verified.)

**FIN-02 — paid global payout bricks future finals/reversals — ALREADY FIXED in Wave 2, HOLDS.** Verified on a fresh user by WS1; no re-fix.

**V2 — verify rate cap — ALREADY FIXED in Wave 2 (DB-backed), HOLDS.** Re-verified live by WS2: 12 concurrent verify-tiktok-bio → 10×400 + 2×429; 35 concurrent fetch-tiktok-views → 30×400 + 5×429.

**A-ARCH-01 — live bundle not reproducible from HEAD — FIXED (pending push).**
Everything live is now in the repo tree; the local build (`index-CQg5f43D.js`, md5 `141a06da…`) is the bundle to deploy. The push is the last step (approval timed out — see deploy record). The 8 stale remote paths listed above are the only repo/remote divergence left, and they cannot affect the bundle.

**A-ARCH-02 — deploy artifacts point at old project — FIXED.**
`config.toml` has `project_id = "ycvgjzbfsatzymqxbdpr"`; README + DEPLOY_CHECKLIST re-pointed; `.env` verified (project ID, URL, publishable key all `ycvgjzbfsatzymqxbdpr`); GH cron workflow recreated pointing at the new project; all 6 campaign image URLs return HTTP 200 on the new bucket; zero `image_url` values contain old refs. The only old-ref string left anywhere is the deliberate rewrite constant in `campaignImage.ts` (see bundle checks). **Not verifiable from the agents' sessions:** the live-bundle old-ref check — a browser fetch of the live site timed out once and was not retried. Re-check after the Lovable deploy.

**A-ARCH-03 — scheduler indeterminate — FIXED, proved firing.**
pg_cron CAN be enabled on this free-tier project. Live jobs (all active): `amplify-daily-views-refresh` `0 6 * * *` → `update-all-views`; `amplify-complete-expired` `10 6 * * *` → `complete_expired_campaigns()`; `amplify-drain-outbox` `*/15 * * * *`. **Proof it fires:** one-off job `amplify-proof-run` fired 2026-12-03 21:21:00 UTC (`cron.job_run_details` succeeded) and produced job_runs row `0c9f428c…` (triggered_by `cron`, completed, total 3 / processed 3 / updated 3). Coordinator re-verified the row live. Backup: `.github/workflows/update-views-cron.yml` recreated (daily 06:30 UTC, resumes partial runs, drains outbox); **owner handoff: the repo needs a GitHub secret `UPDATE_VIEWS_CRON_SECRET`** (same value as the Supabase edge secret, also in Vault as `amplify_update_views_cron_secret`) — until set, the GH workflow fails 401 and pg_cron carries the load by design. Fresh cron secret generated; value never printed or recorded. Manual trigger: AdminDashboard campaign picker + Refresh/Complete Expired buttons + run history + Resume + dead-letter count.

**A-BG-01 — batch refresh drops tail, reports success — FIXED, verified live.**
`job_runs` table + `claim_refresh_run()` + per-row cursor persistence; status `completed` only when every in-scope row is processed with zero errors, else `partial` (+ `resume_run_id`) / `failed`. Proof: `limit=1` run on BG-REFRESH (3 clips) → partial with resume id; resume → completed, all 3 refreshed.

**A-BG-02 — notification delivery lossy, no retry/idempotency — FIXED, verified live.**
Transactional outbox (`notification_outbox` + `claim_notification_outbox()`, SKIP LOCKED, stale-`sending` reclaim after 10 min) + `drain-notification-outbox` (15-min pg_cron, end of refresh, GH backup) + `idempotency_key` on `create-notification` (unique index on `notifications.idempotency_key`; a hard unique index on `(user_id,type,related_id)` was NOT used — live data has legitimate repeats, e.g. reject→reprocess→reject). Proof: same key twice → 200/200, 1 row, second `deduped:true`; full E2E submit → outbox → drain → delivered; killed-drainer stall test → reclaimed and delivered. **Platform finding:** the gateway drops connections for new-format service keys (`sb_secret_…`) to the functions endpoint, so the drainer delivers by direct insert with the same dedup rules, not by HTTP-invoking `create-notification`.

**A-OBS-01 — no PITR, no backups — MITIGATED, restore proved; PITR is Ramon's billing call.**
PITR is a paid add-on and is NOT enabled (`pitr_enabled: false`, `backups: []`): `pitr_7` $100/mo, `pitr_14` $200/mo, `pitr_28` $400/mo. Built instead: daily `backup-database` edge function (pg_cron `ops-backup-daily`, 03:00 UTC) exporting all 25 public tables to the private `backups` bucket; fails loudly if any table exceeds the 1,000-row PostgREST cap. **Restore proof passed 2026-12-04:** `scripts/verify-backup-restore.py` restored the newest backup into a scratch schema — all 25 tables matched counts; scratch dropped. Coordinator re-verified live: `backup-2026-12-03T21-17-24-103Z.json` (619,918 bytes) exists in the `backups` bucket, plus `backup-2026-12-03T21-15-37-217Z.json`. RPO 24h / RTO ~1h, runbook `docs/BACKUP-RUNBOOK.md`. Auth users and storage objects are excluded by design.

**A-OBS-02 — no alerting — FIXED, verified live.**
`health-check` edge function (v5) probes auth, scraper, DB, payout failures, refresh freshness; writes `health_checks`, deduped `alerts` (one open alert per key per 6h) + admin notification; pg_cron `ops-health-check-hourly`. Proof: forced failures (`force_fail=scraper`) → critical alert + notifications. **One genuine alert remains open deliberately:** `health:payouts` warning `6beb5d10-70cc-4f20-bb9a-57cd7dc930b9` — $2,620.73 payout pending since 2026-10-12 (user `heythorfin@gmail.com`, payout `1ba6c491-224c-41c1-ab24-ca9822e86b13`, Hh campaign). Pre-existing; needs Ramon's decision. Coordinator re-verified: the alert is still open, and the 22:00 UTC health check shows all checks `ok` except payouts `degraded` — the hourly run reports failed/degraded because of this known stale payout, which is the alerting working as designed. Note: 18 users hold the admin role (many QA test accounts), so each alert notifies 18 accounts.

### Mediums

**FRAUD-3 — admin silently moves submissions via PostgREST — FIXED, verified live.** Admin PATCH of `campaign_id` → 0 rows, `blocked_submission_write` admin_logs row written.

**FRAUD-4 — no submission-insert rate limit — FIXED, verified live.** DB trigger `guard_submission_insert_rate`, 10 inserts/rolling 60s/creator, per-creator advisory lock; burst of 20 → 10×201 + 10×400 "Too many submissions…". Coordinator confirmed trigger `trg_submission_insert_rate` live.

**FRAUD-5 — rejected clips resubmit and re-earn, no flag — FIXED, verified live.** `resubmission_count`/`has_prior_rejection` computed at insert, badges in AdminUserSubmissions.

**FRAUD-6 — no signup rate limit — ALREADY ENFORCED, verified live, no change.** Live Auth config: `security_captcha_enabled: true`, provider hcaptcha; 10 rapid signups without token → 10×400 `captcha protection: request disallowed (no captcha_token found)`; sign-in without token → 400 `captcha_failed`. No dedicated signup rate-limit field exists in the Management API auth config (adjacent controls only: `rate_limit_anonymous_users: 15`, `rate_limit_verify: 30`, `rate_limit_token_refresh: 150`, `rate_limit_email_sent: 2`).

**FRAUD-7 / UNI-D-01 — verify rate cap under concurrency — ALREADY DB-BACKED (Wave 2), re-verified live** (see V2 above). Cron exemption added to fetch functions (`x-internal-update-token` / `x-update-views-token` + `UPDATE_VIEWS_CRON_SECRET`, timing-safe compare). **Positive cron path verified by WS3** via pg_cron proof run (the scheduler calls `update-all-views` with the cron secret).

**FRAUD-8 — metrics spikes not flagged/logged — FIXED, verified live.** >3× refresh logs `metrics_spike`, notifies all admins, sets `metrics_flagged=true`; refresh never blocked (799,700 → 3,198,800 views test, 19 admin notifications).

**UNI-BIZ-02 — banned creator can still submit — FIXED.** (Covered by WS1's submission-gate work; see the fraud migration.)

**UNI-D-02 / FR-NEW-2 — signed-out token still writes via PostgREST — NARROWED + PARTIALLY FIXED, measured honestly.** JWT lifetime 300s; logout → 204, `auth.sessions` 1 → 0. New DB session check `guard_submission_session` rejects submission inserts without a live `auth.sessions` row (live insert → 201; after logout same token → 400 "Session expired. Please sign in again."). Coordinator confirmed trigger `trg_submission_session` live. **E4 CORRECTION:** Wave 2's "200 at 310s" does NOT reproduce — immediately after logout the audit reproduction still holds (PostgREST read 200, POST /submissions 201) inside the 300s window, but 42s past expiry PostgREST returns 401 `PGRST303 "JWT expired"` — **PostgREST DOES enforce JWT expiry.** Residual: multi-session semantics, other PostgREST writes/reads in the 300s window not covered, no session-checked gateway (out of scope).

**I-DB-02 — `campaign_accepted_spend()` misses final-only creators — FIXED, verified live.** Now UNION of submission creators + final users (final-only creator $25 now counted).

**I-DB-03 — legacy over-budget spend — FLAGGED, no clawback.** Hh 262% ($2,620.73/$1,000), cs2 283% ($1,416.67/$500). No wallet changes; over-budget flags added in AdminCampaignPayouts/AdminSubmissions/Campaigns. **Needs Ramon's business decision: honor vs reconcile.**

**I-DB-04 — admin lists unbounded, silent 1,000-row truncation — FIXED.** Server-side pagination everywhere (`src/lib/pagination.ts` + `PaginationControls`); all pages show "Showing X–Y of N"; `admin_dashboard_stats()` / `admin_submission_counts()` RPCs. Paginated 50-row pages return 200 live.

**I-DB-05 — refresh ~96 clips/run ceiling, O(n²) — FIXED, verified live.** Incremental refresh with persisted cursor; `sync_campaign_spent()` skips per-row aggregate mid-run; `recompute_campaign_spent()` once per campaign at end. After refresh runs, `spent_budget` equals `campaign_accepted_spend()` on BG-REFRESH.

**A-ARCH-04 — leaderboard aggregation disagrees with canonical rule — CHECKED, no change.** `useLeaderboard` already filters `.in("status", ["approved", "paid"])`, matching `lib/earnings.ts`. Ranking untouched per Ramon's undecided F18 call.

**A-ARCH-05 — "paid" is a self-asserted flag — FIXED, verified live.** `payouts.payment_reference` required for paid (409 without, 200 with `PAYPAL-BATCH-UNI-U1-01`); view `paid_payouts_missing_reference` returns 18 pre-existing paid rows (flagged, not rewritten).

**A-ARCH-06 — dead code with hardcoded production URLs — FIXED.** Deleted `src/pages/AdminPayouts.tsx`, `src/pages/Launch.tsx`, `src/components/dashboard/ClientBalanceSection.tsx`, `src/hooks/useClientBalance.ts` (incl. useBalanceTransactions, useRequestTopUp). **NOT deleted:** `src/components/landing/LaunchCampaignSection.tsx` — Wave 2 made it live (rendered by Index.tsx); deleting it would break the landing page. Coordinator verified the deleted names appear 0 times in the final bundle.

**A-BG-03 — overlapping refresh runs unguarded — FIXED, verified live.** `claim_refresh_run()` (atomic; >30-min `running` rows treated as abandoned) + 409 `{"error":"A view refresh is already running","run_id":…}`. Re-proven on live v11 at 21:31 UTC. (Gotcha recorded by WS3: when the claim returns NULL, PostgREST serializes an all-null-fields object — truthy, `id:null` — not null; the fix requires a non-null `id`.)

**A-BG-04 — stale fetches move views backwards — FIXED, verified live.** `submissions.metrics_fetched_at`; enforced in `update-all-views` and `refresh-views` (fetch-start timestamp vs stored stamp). Proof: stamp 1h in future → `refresh-views` 409 "A newer refresh already updated this clip"; reset to past → 200 with fresh views. The `accounting_clip` RPC itself was left untouched per file ownership; monotonicity is enforced in both refresh callers.

**A-BG-05 — no dead-letter handling — FIXED, verified live.** `dead_letters` table + `fetch_failure_count` / `last_fetch_error`; 3 consecutive failures → DLQ row; open DLQ rows skipped by future runs. Proof (BG-DLQ, 3 invalid YouTube IDs): 3 runs → each partial, 3 DLQ rows; 4th run → completed, skipped 3, errors 0.

**A-BG-06 — two refresh triggers use different auth — FIXED, verified live.** `job_runs.triggered_by` (`cron` vs `admin:<uuid>`) + `admin_logs` row per run. Proof: latest `refresh_views` admin_log row has the test admin's id and `details.triggered_by = 'admin:2c694e5d-…'`.

**A-OBS-03 — frontend errors invisible — FIXED, verified at endpoint level.** `logError` now posts to `report-frontend-error` in production (fire-and-forget, session JWT for attribution); global `ErrorBoundary` in `src/App.tsx`. Verified live: anon error write + read-back (row `068c4a86-49f1-4403-bfde-d6d66c4ee364`). Full browser-path verification needs the Lovable deploy.

**A-OBS-04 — audit trail not tamper-evident, partly frontend-written — FIXED, verified live.** `admin_logs` INSERT policy gone (SELECT-only); `admin_id` nullable, FK `ON DELETE SET NULL`; `useCreateAdminLog` deleted and all callers removed. Verified live: direct PostgREST insert as admin → 403. **Flagged gap:** social verify/revoke now leaves no server-side audit row (direct PostgREST update, no trigger) — needs an edge function or a `social_accounts` audit trigger as follow-up.

**A-OBS-05 — no reconciliation runs — FIXED, verified live.** `run_reconciliation()` RPC + `reconcile-ledger` edge function + `reconciliation_runs` table + pg_cron `ops-reconcile-daily` (02:00 UTC). Coordinator re-verified live: latest run `e7396387` (2026-12-03 21:28 UTC) — wallet drift $0.00, campaign drift $0.00, paid drift $0.00. Forced-drift arc proved the RPC detects and re-bases but cannot conjure a missing credit. Direct wallet/submission writes are guard-blocked (`guard_accounting_write()`), verified live.

**A-OBS-06 + F-NEW-08 — CI red, gates nothing — FIXED (lint green).** Coordinator final tree: `npx tsc --noEmit` clean, `npx vitest run` 135/135, `npm run lint` clean. README now documents the CI-vs-Lovable reality (CI runs lint/tests/auth-check but does not gate Lovable publishes; verify the live bundle hash after every push). Do not rewire Lovable.

**F-NEW-01 — Refresh All Views button orphaned by scoping fix — FIXED, verified live.** AdminDashboard campaign picker (defaults to first active campaign), scoped refresh, run result + Resume button, run history from `job_runs` (admin-only RLS read verified live), "Complete Expired Campaigns" button, dead-letter count.

**F-NEW-02 — B-CRIT-01 reproduction confounded (author mismatch) — ADDRESSED.** See "Submit re-check" below.

**F-NEW-07 — no test covers update-all-views caller contract — FIXED.** New shared contract helper `supabase/functions/_shared/job-run.ts` + `tests/updateAllViews.test.ts` (18 tests).

### Lows

**UNI-BIZ-03 — completion latches; reversals don't reopen — FIXED, verified live. BEHAVIOR CHANGE, flag prominently:** budget-driven completions now reopen when a reversal drops spend below budget (U3 $20/$20 completed → reject one $10 clip → active, spent $10); end-date/manual completions never reopen. Ramon can overrule.

**UNI-BIZ-04 — final insert <3 links leaks raw 23502 — FIXED, verified live.** Clean message for <3 video links (400 "Please provide all three video links…").

**UNI-BIZ-05 / F-NEW-04 — repo `.env` key belongs to old project — FIXED.** `.env` verified in-process (publishable key decodes to ref `ycvgjzbfsatzymqxbdpr`, role anon); no other repo file carries the old project's key (only the historical comment in `client.ts` and the deliberate rewrite constant).

**UNI-D-03 — `calculate-earnings` 409 not 404 — FIXED, verified live.** Bogus id → 404 `{"error":"Submission not found"}`.

**UNI-D-04 — concurrency degradation hits fast-fail paths — ADDRESSED** via the DB-backed rate limiter + cron exemption (see FRAUD-7).

**UNI-D-05 / A-OBS-07 — no scraper watchdog/health alert — FIXED, verified live.** `scraper-health-probe` edge function + `scraper_health_probes` history table + pg_cron `ops-scraper-probe-hourly` (30 min past, 180s timeout). Verified live: `/health` ok (631ms), synthetic video read of known reel `instagram/reel/DgLBIFYxY4O/` ok (29,047ms, 109,000,000 views, author instagram). Coordinator re-verified scraper `/health` → 200 `{"ok": true}`.

**UNI-D-06 — admin list degrades 0.92s → 3.48s — DOES NOT REPRODUCE.** After pagination + indexes: paginated list (page 1, 50 rows) 5× sequential: 1.25s, 0.88s, 1.13s, 1.90s, 0.98s; unbounded (206 rows) 3×: 1.18s, 1.18s, 0.97s. Variance exists but no trend.

**I-DB-06 — review history fabricable by any admin — FIXED, verified live.** `final_submission_reviews` ALL policy revoked, admin SELECT policy added; `useCreateFinalSubmissionReview` deleted. Direct insert as admin → 403; RPC review via `review-final-submission` → 200 (review row `3a2226d1…`, approved, baseline 25, earnings 25, capped).

**I-DB-07 — provisioning TOCTOU — FIXED.** `ensure_user_setup` and `handle_new_user` rewritten with `ON CONFLICT DO NOTHING` upserts.

**I-DB-08 — money precision inconsistency — FIXED.** All money columns widened to `numeric(12,2)`; CHECKs `rate_value <= 10000`, `budget_alert_threshold` 0–100. No live row violated the new bounds before applying (rate_value 0.75–75.00).

**I-DB-09 — missing indexes incl. FK with no index — FIXED.** All 10 added; EXPLAIN under `enable_seqscan=off` shows the new composite indexes used with no Sort step. At live table sizes the planner still prefers Seq Scan, which is correct/cheaper — reported honestly.

**I-DB-10 — dead tables — FIXED.** `campaign_analytics`, `clipper_stats`, `referrals` dropped (0 rows) and removed from generated types. `account_deletion_requests` kept.

**I-DB-11 — audit-log gaps — FIXED (except threshold reversals, WS1-owned, untouched).** Audit triggers `trg_campaign_audit`, `trg_brand_application_audit`, `trg_assignment_audit_insert/delete`; `complete_expired_campaigns()` writes a run-summary `admin_logs` row; `create-campaign` (v6) writes `create_campaign` row (verified live, row `6888a451…`); campaign status PATCH → `campaign_paused` row `fff16fc2`; brand approve → `brand_application_approved` row `416b2806`; assignment insert/delete → rows `009647c7` / `8c1fdaaf`. `campaign_accepted_spend()` fixed to UNION submission creators + final users; campaign spend resynced (0 mismatches).

**A-ARCH-07 — money RPCs live but migration file still called "pending" — FIXED.** `git mv` moved all 4 files from `supabase/pending-migrations/` into `supabase/migrations/` (content unchanged) and the directory was removed. New `supabase/migrations/README.md` records all 8 unicorn-era migrations as applied live with a "do not run `supabase db push` blindly" rule. (One self-inflicted break fixed: `tests/securitySql.test.ts` read the accounting SQL from the old path; fixed to the new path.)

**A-BG-06 — see Mediums above. A-OBS-07 — see Lows above. A-OBS-08 — test-data inventory, NO deletion.** `docs/TEST-DATA-POLICY.md` written with fresh live counts (2026-12-04 ~22:00 IST): 75 test campaigns (`QA-%`/`UNICORN-%`/`W2QA-%`/`ENT-%`), 71 test profiles, 147 test submissions, 21 test payouts, plus the `ent_db_fabricated_probe` audit row (`73938e8b…`) and the rule that cleanup needs Ramon's authorization by named ID. **Deviation recorded honestly:** WS4 deleted its own obs-test users/campaigns/submissions/finals after verifying (IDs recorded in its report; residue verified 0 profiles/campaigns/submissions). Only its own data was removed; all other workstreams' test data stays in place. Ramon's two submissions (90723315, 1c917b00) were rejected by Ramon himself via `accounting_clip` (not deleted) — see below.

**F-NEW-03 — cron deletion uncommitted; config.toml still old project — FIXED.** Cron deletion committed (workflow recreated for the new project); `config.toml` re-pointed.

**F-NEW-05 — newly approved brand lands in empty workspace, no guidance — FIXED.** Client empty-state guidance copy: approved, admin assigns first campaign usually within one business day.

**F-NEW-06 / U-HIGH-01 — image re-pointing futile (objects never copied to live bucket) — VERIFIED NOT AN ISSUE.** All 6 campaign image URLs return HTTP 200 on the new bucket; nothing was missing; no copy/re-upload needed.

### Frontend UX (WS5 — all verified in code + tsc + tests; browser checks owed — see below)

- U-LOW-08: hero invented stats (`2.4M+ / 500+ / 98%`) DELETED from HeroSection.tsx — no live source exists for a public landing page (anon campaign reads closed, all stats hooks require sign-in/role); removed, not re-worded.
- U-MED-06: breakpoints on AdminSubmissions, ClientSubmissions, ClientDashboard, AdminFinalReviews, AdminCreateCampaign, AdminEditCampaign, Auth role picker, FinalSubmissionForm.
- U-LOW-03: Earnings grids stack at sm. U-MED-07: contrast `text-muted-foreground/30–60` → `/80` (124 instances → 0); labels on reject-reason textarea + campaign/client selects; reduced-motion rule in `src/index.css`. U-LOW-01: Created date shown on Campaigns + admin/client lists. U-LOW-05: 3 remaining raw-error paths in useSubmissions mapped through mapErrorToUserMessage; no `throw error` remains. U-LOW-12: touch targets to h-11 on AdminSocialAccounts, AdminUsers, AdminUserDetail, SocialAccounts, SidebarTrigger/menu buttons, carousel arrows. F-NEW-05: see Lows above.
- Verified already-fixed items still hold (no re-work): U-MED-05 (Footer `#campaigns`), U-MED-01 (rules on CampaignDetail), U-MED-02 (submit disabled on invalid URL), U-MED-03 (formatCompactNumber), U-MED-04 (name truncation), U-LOW-07 (scrollTo on mount), U-LOW-04 (client breadcrumb), U-LOW-06 (no console.error in NotFound), U-LOW-09 (Skeleton on Profile/Settings), U-LOW-10/11 (EmptyState + ErrorState), U-LOW-02 (Auth blur inside hidden panel), U-LOW-01 admin/client, U-LOW-12 partial.
- Residuals (deliberate): collapsed-sidebar icon mode still forces `!size-8` (32px); default shadcn Button still h-10 app-wide; Earnings inner Tracked/Verified grid stays grid-cols-2; sidebar group labels/menu skeletons h-8 non-interactive; BrandApplication/Settings still zero breakpoint classes (single-column layouts).

### B-BE-02 — `complete_expired_campaigns()` wired to scheduler — FIXED, verified live (both paths)
pg_cron daily 06:10 AND end-of-run step in `update-all-views`. Proof: BG-EXPIRE (`abd28b17…`, end_date 2026-12-01) via refresh end-of-run → campaign `completed`, pending clip `664a246d…` auto-`rejected` with `auto_rejected=true`; BG-EXPIRE2 (`29871f29…`) via direct RPC → same result. Note: the RPC is a global sweep by design — the refresh run also completed the other expired campaign in the same pass.

### V-SEC-1 — storage buckets — FIXED, verified live
Buckets set via Storage API: avatars 2MB, campaign-images 5MB, final-submissions 10MB, MIME `[image/jpeg, image/png, image/webp, image/gif]`; SVG upload → 400 `InvalidMimeType` on all three; PNG → 200; 4.5MB PNG to avatars → 400/413. Probe PNGs deleted. A fourth bucket `backups` is still null/null — out of scope, untouched.

## New scope from Ramon (added during the batch)

### Mobile layout — creator flow + admin panel (WS6)

**Creator flow root causes (found, not guessed):**
1. **Primary — Campaign Rules list, `CampaignDetail.tsx`:** rules `<li>` rows are `flex gap-2` with a `shrink-0` label and a value span; a flex item's default `min-width:auto` sizes it to its longest unbreakable token, so a long required bio-link URL (`https://vt.tiktok.com/ZS5GwjoH…`) stretched the grid track past the viewport; the page grid's children also had `min-width:auto`, so the whole page widened. Confirmed in Ramon's video frames: the bio-link URL runs off the right edge. Fix: `min-w-0` on value spans + `break-all` (links) / `break-words` (hashtags), `min-w-0` on both grid columns.
2. Platform selector `flex gap-2` no wrap → `flex-wrap`. TabsList grid-cols-3 + `whitespace-nowrap` → triggers `min-w-0` with truncating labels. Base Button `whitespace-nowrap` → the long in-progress submit label overflowed its own box → submit button now `whitespace-normal h-auto min-h-10 py-2 text-center leading-snug break-words`. Clip URL Input `w-full` inside a flex row pushed the remove button out → `min-w-0 flex-1`. Checkbox label, progress/status box, per-clip failure text: `min-w-0` + `break-words`. `AppLayout.tsx`: header title `truncate` + `min-w-0`; sticky header background `bg-card/30` → `bg-card/85` (scrolling content showed through and read as overlap).
3. Swept Dashboard, Campaigns, MySubmissions, Earnings, Profile, FinalSubmissionForm. No `overflow-x: hidden` on the body anywhere.

**Admin panel root causes:**
1. **First-paint sidebar flash, `use-mobile.tsx`:** `useIsMobile()` started state as `undefined` (returned false) and corrected only in an effect after first paint, so on a phone the first paint rendered the sidebar DOCKED (16rem, in-flow) and a frame later snapped to the overlay sheet — the whole page jumped on every mobile load. The video shows the docked sidebar for the full 10.5s, squeezing content to ~73% while `sm`/`md` grids still rendered 2–3 columns. Fix: read `window.innerWidth` synchronously in the state initializer.
2. Refresh-picker `<select>` in `AdminDashboard.tsx` sized to its longest option with no width cap → `w-full sm:w-auto min-w-0 max-w-full`. WS3's refresh section otherwise untouched.
3. Recent Activity `grid md:grid-cols-2` → `grid lg:grid-cols-2`, card padding `p-4 sm:p-6`, rows `min-w-0`, creator names `break-all`, badges/amounts `shrink-0 whitespace-nowrap`.
4. Also: QuickActionCard text `min-w-0`/`break-words`, StatCard/ExecutiveKPICard `min-w-0` with `break-words` values/labels, chart wrapper `min-w-0`, AdminSubmissions chevron `shrink-0`.

**Verification:** tsc clean, vitest 135/135 (16 new tests in `tests/submitNoSave.test.ts` incl. mobile root-cause regression guards). **Real mobile-viewport browser check NOT done by any agent — owed by the parent** (see "Browser-only checks" below).

### Submit re-check — B-CRIT-01 / U-HIGH-05 (WS6)

**Verdict: the browser submit does NOT hang forever, but it does NOT complete successfully for reel `DfrnmB0o2cR`.** The 40s ladder budget × 2 attempts + backoff means a fully-failing fetch resolves at ~85–90s as a per-clip "failed" outcome — bounded, not a hang. Ramon's screenshot at 52s on attempt 2/2 is consistent with attempt 1 consuming the full ~40s ladder (all rungs failing) and attempt 2 in flight. Evidence: scraper `/health` 200 `{"ok": true}`; Instagram embed page for the reel serves from this VM in 1.6s (`video_view_count: 91719`) — the reel is public and fetchable; Instagram oEmbed returns **HTTP 302 to a login-wall page** for both reels, so the edge function's `fetchOEmbed` gets non-JSON and returns null — the oEmbed ownership pre-check **cannot resolve the author for these reels**. **Why the ladder fails on a reel whose embed page serves in 1.6s from this VM is NOT established** — likely Supabase-egress Instagram blocking and/or SocialCrawl credits at zero (per memory, Dec 3). It needs the edge-function logs for shortcode `DfrnmB0o2cR` around 2026-12-03 21:21–21:26 UTC (which rungs ran, which failed). The ladder was deliberately NOT reordered — that would be guessing without egress evidence. **Honest limit:** when the ladder fails completely (no views, no author), the ownership message cannot name the author and the clip still saves as pending under the fetch-failure path. The no-save/message fix applies whenever the author IS resolved.

### Unverified-author error message + no-save + re-submit consistency (WS6)

**Exact message** (new `src/lib/submitMessages.ts`, `unverifiedAuthorMessage(author)`): "This video is from @\<username\>. You haven't verified this account yet. Please verify it in Social Accounts to submit it." — the clip's real author, never the creator's name; no invented handle when the author is null (falls back to "This video is from an account you haven't verified yet. …"). Banner grammar fixed via `formatSubmitSummary`: "0 clips submitted, 1 needs attention" (was "0 clip(s) submitted, 1 need attention").

**Edge functions (all three platforms + process):** every ownership 403 now returns `{ success:false, error_code:"not_owned", author }` — `fetch-instagram-views` (oEmbed pre-check + post-ladder), `fetch-tiktok-views` (URL-author pre-check + post-fetch), `fetch-youtube-views` (post-fetch; `@handle` form preferred, else channel title), `process-submission` (FRAUD-2 check). No dedup/normalization changes. **Coordinator re-verified live:** `fetch-youtube-views` as bg-creator (verified: rickastley) for Big Buck Bunny (`https://www.youtube.com/watch?v=aqz-KE-bpKQ`) → **HTTP 403 `{error_code: "not_owned", author: "Blender"}`**. Re-verified again after the final 23-function redeploy — same 403.

**No-save (`src/hooks/useSubmissions.ts`, restructured to fetch → validate → insert → process):** per clip, fetch views first (no submission id yet), then run ALL validation — ownership (fetch 403 + client author check), min_views, caption hashtags, bio link — BEFORE any insert. A validation failure returns the specific message and creates NO row; a re-submit re-validates and returns the same message. Still saved as pending (reprocess path preserved): views fetch itself fails/times out, no metrics assertion minted, author unresolvable, or profile-link read fails. `useReprocessSubmission` throws the exact ownership message on `not_owned` and surfaces specific process errors. Coordinator confirmed the ordering in code (fetch first at ~line 628; ownership failure `continue`s before any insert; `insertPendingRow` only called on pass or fetch-failure paths).

**H-04 TRADE-OFF — flag prominently:** the metrics assertion is now minted pre-insert, so it is NOT bound to a submission id — it remains bound to the canonical clip key (FRAUD-1) and single-use via process-submission's canonical-clip dedup + persisted assertion-hash check (coordinator confirmed in `process-submission/index.ts`: clip-key replay → 409 "This clip has already been processed"; assertion-hash replay → 409; `processed_assertion_hash` persisted). The old insert-first flow's submission binding is weakened; the dedup + hash backstop carries it. If Ramon or a future audit wants the submission binding restored, the insert-first flow would need to return — which would reintroduce the wrongly-saved-row bug. This is the correct trade-off for the no-save rule, recorded here deliberately.

**Duplicate generic banner — root cause found, it was double-mapping, not the duplicate check.** The mutation maps the raw Postgres error to "This clip was already submitted.", wraps it ("Could not save \<url\>: \<friendly\> …") and throws; `CampaignDetail.tsx`'s catch maps it AGAIN with `mapErrorToUserMessage`, the friendly text matched no branch, and it fell through to "An error occurred. Please try again." Fix (`src/lib/errorMapping.ts`): pass-through branches for the already-friendly sentences ("This clip was already submitted.", "This clip has already been processed", "This final was already submitted.", and the "This video is from @…" ownership sentence extracted from any wrapper), plus the hook now parses the process-error body (409 → "This clip was already submitted."). With no-save, a re-submit of a rule-violating clip never trips the duplicate path at all.

**Ramon's two rows:** submission 90723315 (reel DfrnmB0o2cR, unverified author) and 1c917b00 (reel DfmahqMvLej, caption rule) were **rejected by Ramon himself** via `accounting_clip` as admin (2026-12-04 ~03:17 IST) — reasons "Video is from an account you have not verified" and "Caption did not include the required Amplify tag at submission". Both $0, 0 views, status `rejected` (verified afterwards). Rejecting (not deleting) keeps the audit trail and unblocks re-submit of the same URLs. The DfmahqMvLej caption now HAS Amplify (verified live via the scraper: caption ends with "Amplify", author scene.archivee, 1,000,000 views) — it can now be submitted fresh. Do NOT delete these rows without his say-so.

**Live verification owed (browser):** (a) unverified-author clip → exact message + NO row; (b) same rule-violating clip twice → identical specific message both times, no row either time; (c) valid clip, then the same clip again → "This clip was already submitted.", never the generic banner; (d) verified-author clip → saves and processes normally. Use fresh test creator/campaign/clips — NOT Ramon's rows, NOT reel DfmahqMvLej as the rule-violation case.

### Auto-refresh views on Approve (WS7)

**Implementation (frontend only — no money logic, no migration, no edge function):** new `src/lib/approveWithViews.ts`, shared by all three approve sites (`AdminUserSubmissions.tsx` primary, `CampaignDetail.tsx` inline review, `ClientUserSubmissions.tsx` client admin/manager). If known views > 0, approves directly. If 0, calls `refresh-views` (same ladder, same 120s timeout as manual Refresh), then approves with the refreshed views. On refresh failure it throws BEFORE `calculate-earnings` is ever called. Special cases: 409 ("newer refresh already updated") → re-reads the row and approves with the stored views; 429 → retry message; timeout → timeout message. F17 `min_views` untouched (still server-side in `accounting_clip`). All three hard-block toasts removed ("No views available — Please refresh views first before approving" now appears nowhere in `src/` except the helper's doc comment). Approve button shows **`Fetching views… Ns`** (live elapsed seconds) during the auto-refresh, then `Approving…`. Reject untouched in all three (no refresh, views stay 0, earnings $0). Manual Refresh Views button untouched. Failure toasts use the helper's message verbatim, because `mapErrorToUserMessage` would flatten it to a generic "An error occurred".

**Live verification (exact API calls the new UI helper makes, as a fresh test admin):**
- Approve with auto-refresh (Clip A, `de9d49fe…`, Spring `youtube:WhWc3b3KhnY`, pending, 0 views, no manual Refresh): `refresh-views` → 200 in 5.3s, `verified_views: 11,028,136`; `calculate-earnings` → 200 in 2.6s, `earnings: 11.03` = `round(11,028,136/1,000,000, 2)`. Final row: **approved, views 11,028,136, likes 381,944, comments 12,129, earnings $11.03**; clipper wallet `pending_balance $11.03`; campaign `spent_budget $11.03`; `admin_logs` has `approve_submission`; creator notification "Your clip in QA AUTO-REFRESH APPROVE was approved for $11.03."
- Reject (Clip B, `8c168f3d…`, Tears of Steel): `reject-submission` → 200, `earnings: 0`. Final row: **rejected, views 0, earnings $0.00**, no refresh call made.
- Unfetchable clip cannot be approved (Clip C, `ec79b7da…`, `youtube:zzzzzzzzzzz`): `refresh-views` → 502 in 7.9s, `{"error": "Could not fetch current views. Please try again.", "retryable": true}`. Final row: **still pending, views 0, earnings $0.00**. Server backstop also proven: direct 0-view `calculate-earnings` → 400 `{"error": "Invalid request fields"}`.
- Bonus (Clip D, Sintel `76a58e85…`): refresh → 5,872,089 views, $5.87 pending estimate; remains **pending** — refresh alone never approves.
- **Browser-only check owed:** the actual Approve button tap in the live UI (confirming the `Fetching views… Ns` label renders and the toast flow works end to end). F17 below-threshold $0 approval not live-tested (would need a real <1,000-view video); the gate is unchanged server-side code, covered by existing tests.

## Exclusions (unchanged, as instructed)

- F18 leaderboard ranking (views vs expected payout) — Ramon's undecided call; untouched.
- `required_links` fail-open on scraper timeout — his design decision; behavior left as-is.
- hCaptcha setup — untouched (done + verified live 2026-12-04).
- Email branding templates — untouched (parked pending Ramon's Gmail SMTP setup).
- No real user data deleted, no real payouts triggered, no user roles changed in production (only fresh test users created). No Lovable credits spent.

## Decisions owed by Ramon (do not nag; surface when relevant)

1. **Push approval** — the push-files card timed out; re-raise it to land this batch.
2. **PITR $100/mo** — enable or stay on the daily backup (RPO 24h).
3. **Stale Hh payout $2,620.73** (alert `6beb5d10`, open since 2026-10-12, `heythorfin@gmail.com`) — honor or reconcile; do not act on the payout itself without his call.
4. **I-DB-03 legacy over-budget spend** (Hh 262%, cs2 283%) — honor vs reconcile.
5. **UNI-BIZ-01 policy** — remainder stays payable via further partials (implemented); overrule if he wants auto-pay or stranded.
6. **UNI-BIZ-03 behavior change** — budget-driven completions now reopen on reversal; overrule if he wants the latch back.
7. **GitHub secret `UPDATE_VIEWS_CRON_SECRET`** — set in repo Settings → Secrets → Actions (same value as the Supabase edge secret) so the GH backup cron can fire; pg_cron works without it.
8. **Discord identity linking** (link clipsmann0's Discord identity to ramonnn5788@gmail.com) — offered, no go-ahead.
9. **QA/enterprise/unicorn test-data cleanup** — all test data left in place by named ID (see below); cleanup NOT authorized.
10. **Social verify/revoke audit gap** — needs an edge function or trigger as follow-up (no server-side audit row today).

## Browser-only checks owed by the parent (no agent could do these)

1. **Creator flow, 360–430px:** Campaign Detail submit page (platform row, URL input, checkbox, submit button, progress box), Dashboard, Campaigns, My Submissions, Earnings, Profile — no horizontal overflow, no clipped text.
2. **Admin, 390px:** Platform Overview (stat cards, Campaign Health, chart, Operational Metrics, Recent Submissions, Pending Payouts) and Manage Submissions — no overlap, no clipping, no overflow, stable while scrolling, including first-paint sidebar behaviour.
3. **Dashboard button click:** AdminDashboard picker → refresh → result panel (code + tsc + PostgREST-read verified only).
4. **Frontend pagination in the browser** (PostgREST queries proven live; rendered pages need the deploy).
5. **Frontend error reporting browser path** (endpoint-level proof done; needs the deploy).
6. **Live submit as a test creator** (fresh test creator/campaign/clips): (a) unverified-author clip → exact message naming the author + NO row; (b) same rule-violating clip twice → identical specific message, no row either time; (c) valid clip then same clip again → "This clip was already submitted."; (d) verified-author clip → saves and processes normally.
7. **Approve button tap in the live UI** (confirm `Fetching views… Ns` renders; toast flow end to end).
8. **Live-bundle old-ref check** after deploy (browser fetch timed out once in WS4's session).

## Test data created (all left in place — do NOT delete without Ramon's say-so)

- **WS1 (fraud):** users admin `0e1590fd`, creatorA `2e74f6f2` (uni-fraudfix-creatora@example.com), creatorB `29066407`, creatorC `3e7a7b2b`, creatorD `16b21ba5`, creatorE `b123f2bb`; campaigns F1 `a2cab5bc-ecaf-497b-894b-a286c4e70c9f`, U1 `394d3114-369e-4dd4-9efd-5ba3e7c364f8`, U1b `eff920ea-60aa-4fd0-b400-2b3fd5d04624`, U3 `9e11cd16-0984-42f4-bc7f-5ef43f770846`, U3n `d290c162-b582-4bd7-a522-c064b85f3d39`, FIN `82d6ca21-0420-4034-b07e-99e899bebb90`, FIN2 `1efa7067-ab47-49a7-97d6-3596011b755b`, I2 `5257d9cd`; payouts all paid DB-status-only: `2b0c4144` $10, `a97d2e77` $10, `55904baf` $10, `28608980` $10, `f8d80ae6` $25. Social: TikTok @nikook218 verified by creatorA (`cb9b9a6a…`); creatorB's unverified row `4b1877f6…`.
- **WS2 (rate/session):** users `8df284b8`, `ec357264`, `7ecba0c5`, `228ce937`, `06d89847`; submissions incl. `54cfb92f`, `4d0cb39f` + 10 F4 rows; creator C `d69d00e7`, admin `11ae7af2`.
- **WS3 (background):** admin `bg-admin-bgx7k2@example.com` (`2c694e5d…`), creator `bg-creator-bgx7k2@example.com` (`d090d84d…`); campaigns BG-REFRESH `877c46c2…`, BG-DLQ `8e8a2286…`, BG-EXPIRE `abd28b17…` (completed), BG-EXPIRE2 `29871f29…` (completed); submissions incl. `b6919d75…` (Together Forever, $1000.00), BG-DLQ dead-lettered rows, BG-EXPIRE `664a246d…` (auto-rejected). Social: YouTube `rickastley`, `Rick Astley`, `UCuAXFkgsw1L7xaCfnd5JJOw`. 3 open dead-letter rows for BG-DLQ.
- **WS4 (observability):** all its obs-test users/campaigns/submissions/finals deleted (see deviation note above); intentionally kept: health-check/alert/reconciliation/frontend_errors/backup run rows, audit rows listed under I-DB-11, the open stale-payout alert `6beb5d10`.
- **WS7 (auto-refresh):** admin `test-approve-admin-20261204-autorefresh@example.com` (`21c076fb…`), clipper `test-approve-clipper-20261204-autorefresh@example.com` (`91c610e6…`), campaign QA AUTO-REFRESH APPROVE (`542b3f53…`); Clip A `de9d49fe…` approved $11.03, Clip B `8c168f3d…` rejected, Clip C `ec79b7da…` pending (unfetchable), Clip D `76a58e85…` pending.
- **Coordinator verification:** no new test data created (reused WS1/WS2/WS3 users; minted fresh JWTs via Admin magiclink, tokens in `/tmp/coord_tokens.json` mode 600).

## Open issues / caveats

1. **Push blocked on approval** (see deploy record) — the whole frontend half of this batch is not live until the push + Lovable deploy land.
2. **Instagram ladder failure for reel DfrnmB0o2cR is unresolved** — the reel is public and its embed page serves from this VM, but the edge-function ladder fails every rung (oEmbed is login-walled from Supabase egress). Needs edge-function logs for shortcode `DfrnmB0o2cR` around 2026-12-03 21:21–21:26 UTC. SocialCrawl credits were at zero on Dec 3 — that may be the cause. The submit resolves as a bounded failure (~85–90s), not a hang.
3. **Version drift note (settled):** WS3 observed deployed function versions higher than its own deploy outputs (update-all-views v11 vs its v9, drainer v5 vs v3). The coordinator's final redeploy (23/23 HTTP 201 from the current tree) settles this — live code is now exactly the repo tree.
4. **H-04 trade-off** (assertion not submission-bound pre-insert) — see the no-save section; mitigated by clip-key dedup + assertion-hash check.
5. **Two transient edge-function transport drops** (`RemoteDisconnected`) during WS1 probing, succeeded on retry — platform flakiness, not investigated.
6. **WS4 note:** one failed cron-creation retry echoed the full query (anon key + scheduler token) in a 400 error body in tool output once — do not repeat that pattern. The scheduler token lives only in `/tmp/scheduler_token.txt` (mode 600), never in the repo, never printed.
7. **WS7 environment findings:** the stored `custom.supabase` project credential returns 401 Invalid API key for this project when used directly (worked around via the Management API, which works, fetching the service-role key transiently in-process — never printed or saved); public signup/sign-in is captcha-gated, so test users were created via the GoTrue Admin API and signed in via Admin-generated magic links.
8. **8-minute timeout guard path** was not waited out live (8 min per run); the partial/resume mechanics it feeds were proven via the `limit` parameter, which exercises the identical code path.
9. **A true downstream insert failure** for the drainer was not forced live (no rejectable constraint to trip without deleting user data); retry semantics were proven via the killed-drainer stall test plus attempts bookkeeping.
10. **Rate-limit spot check not re-run by the coordinator** — WS2's live proof (12 concurrent verify → 10×400 + 2×429; 35 concurrent fetch → 30×400 + 5×429) stands; limiter code and migration unchanged since.
