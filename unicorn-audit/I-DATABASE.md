# I — Database & Data Architecture (Division 9, deep dive)

- **Date:** 2026-12-03, ~06:26–07:10 UTC (11:56–12:40 IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1)
- **Repo:** `~/workspace/apex-site-fix` (READ-ONLY for this workstream — no DDL/DML run, no source modified)
- **Method:** read-only SQL via the Management API SQL endpoint (`sb_mgmt.py`), `pg_stat_statements` / `pg_stat_user_indexes` / `EXPLAIN`, live function-body comparison against every repo migration file (body-normalized diff), and code-read of the edge functions + frontend hooks for query patterns. No writes of any kind; where a check needed a write it is marked BLOCKED.
- **Prior audits read first, not redone:** `QA-AUDIT-REPORT.md` (§8), `enterprise-qa/H-DATABASE-BACKEND.md` (90 checks, 78 pass), `enterprise-qa/E-FINANCIAL-INTEGRITY.md` ($0.00 drift). This report goes deeper where they stopped and re-verifies only what changed since (HEAD commit `3ce059f` + the fix batch's live DB state).

## 0. Version anchoring — a fix agent was deploying mid-audit

| Anchor | Start | End |
|---|---|---|
| git HEAD | `3ce059f539014f96c8ceeecfa449715690157359` | `3ce059f` (unchanged) |
| Live bundle | `index-BaEeOZYw.js` | `index-BaEeOZYw.js`, 1,428,138 bytes, md5 `f43608d709526f8394cb98dda65e6002` (unchanged during this workstream; changed from the enterprise audit's `index-DqlwB46V.js`, 1,418,646 bytes) |
| Working tree | dirty (fix agent actively editing) | dirty — edge functions + frontend hooks/pages only; **no `.sql` file differs from HEAD** (`git status --short supabase/` shows only `supabase/functions/*` modifications) |
| Live row counts | profiles/auth.users/wallets 70 (pg_stat, stale) | direct `count(*)`: **77 / 77 / 77**; submissions 112, campaigns 84–89, payouts 24, finals 30, notifications 172, admin_logs 123, social_accounts 74–78 |

**Parallel-QA contamination:** other QA agents were creating test campaigns/users throughout this window (campaign count moved 84 → 89 between two queries minutes apart; social_accounts 74 → 78). Every finding below is anchored to named rows, function bodies, or catalog definitions — not to global counts. Counts are reported as "at time of query".

**Fix batch since the enterprise audit (what was re-verified):** HEAD commit `3ce059f` ("Fix all admin-audit + E2E findings… Hh overspend correction… min-views estimate") changed `supabase/pending-migrations/20261108020000_atomic_accounting.sql` (F17 min-views gate in `accounting_clip`, A3 Hh spent correction to accepted-only $2,620.73) plus edge-function/frontend changes. The live `accounting_clip` body is **byte-identical (normalized) to that pending file** (§7), so the fix batch's DB content is live. No new migration file landed since the enterprise audit; the two `pending-migrations` files are still the live DB definition.

## Verdict up front

- **Data architecture verdict: SOUND CORE, BRITTLE EDGES — NOT unicorn-ready, but the money core is the strongest part of the system.** The four accounting RPCs are genuinely well-built: single-transaction money moves, `FOR UPDATE` row locks in a consistent order (campaign → wallet → submission/final), budget capping at approve time, idempotency via partial unique indexes + RPC state checks, and a full-wallet reconciliation that still comes out **exact to the cent on all 77 wallets** (§6). No float money anywhere; every live function body matches the repo exactly (the enterprise audit's "live function differs from repo" finding is **resolved — it was `pg_get_functiondef` canonicalization noise**, §7).
- **New bugs found: 11 (I-DB-01…I-DB-11) — 0 Critical, 0 High, 4 Medium, 7 Low.** The sharpest is I-DB-01: a partial payout requested through the public `request-payout` edge function strands the remainder in the wallet forever (three independent blocks). The most structurally important are I-DB-04/I-DB-05: the admin lists and the view-refresh loop both silently truncate at 1,000 rows / ~100 clips per run — the system will start *losing* admin visibility and refresh coverage long before storage or Postgres itself is stressed.
- **Growth headline:** storage is a non-issue (even 100k creators ≈ 1.5–2 GB after one year, §9). The break points are all in application query patterns, in order: **1,000 rows** (PostgREST cap truncates admin lists), **~50–150 clips per refresh run** (8-minute guard + sequential fetches), **~10k approved clips per campaign** (per-write full-campaign spend recompute + full-table admin spend recompute). No partitioning, archiving, or read replicas are justified by the numbers yet; pagination + a refresh cursor + one composite index set are.
- **Confirmed vs suspected:** everything in §§1–8 is confirmed by a live query or a function body quoted in this report, except where marked SUSPECTED (inference from code, no live row) or BLOCKED (needs a write).

---

## 1. Schema design & normalization

### 1.1 Table inventory — 18 tables, not 19

| Table | Rows* | Heap avg row | Notes |
|---|---|---|---|
| profiles | 77 | 173 B | 1:1 with `auth.users` |
| wallets | 77 | 84 B | 1:1 with profiles |
| user_roles | 82 | — | 77 users, 5 with 2 roles |
| campaigns | 84–89 | 258 B | incl. enterprise-audit test campaigns |
| submissions | 112 | 229 B | 58 pending / 44 approved / 43 rejected (counts sum >112: parallel-QA churn between queries; see §0) |
| final_submissions | 30 | 474 B | widest row (screenshot URLs + notes) |
| final_submission_reviews | 28 | — | review history |
| payouts | 24 | 141 B | |
| notifications | 172 | 192 B | |
| social_accounts | 74–78 | 123 B | |
| admin_logs | 123 | 291 B | 12 distinct actions |
| campaign_assignments | 2 | — | |
| campaign_disqualifications | 4 | — | |
| brand_applications | 4 | — | |
| campaign_analytics | 0 | — | **dead table (§1.4)** |
| clipper_stats | 0 | — | **dead table (§1.4)** |
| referrals | 0 | — | **dead table (§1.4)** |
| account_deletion_requests | 0 | — | code exists, no rows yet |

\* Direct counts where stated; pg_stat `n_live_tup` is approximate and stale (it reported 70 profiles while direct `count(*)` returned 77).

There is **no `notification_preferences` table** despite migration `20261121020001_notification_preferences.sql` — that migration adds three boolean columns to `profiles` (`email_notifications`, `submission_notifications`, `payout_notifications`, all `NOT NULL DEFAULT true`). The migration name is misleading but the implementation is coherent. The "19 tables" figure in the task brief counts `public_campaigns`, which is a **view**, not a table (§1.5).

### 1.2 Money types — no floats, but precision is inconsistent (I-DB-08, Low)

```sql
-- evidence: information_schema.columns, public schema
SELECT table_name, column_name, data_type, numeric_precision, numeric_scale
FROM information_schema.columns WHERE ... money columns ...;
-- 0 rows with data_type IN ('double precision','real','float') — no money stored as float anywhere. Confirmed.
```

| Column | Type | Assessment |
|---|---|---|
| campaigns.total_budget | `numeric(12,2)` | widened by the QA fix batch; CHECK `0 ≤ budget ≤ 99,999,999.99` (only validated money CHECK) |
| campaigns.spent_budget | `numeric(10,2)` | still (10,2) — max $99,999,999.99, exactly the budget cap, so no overflow *today*, but inconsistent with total_budget |
| campaigns.max_earnings_per_post | `numeric(10,2)` NULL | same (10,2) |
| submissions.earnings | `numeric(10,2)` NOT NULL DEFAULT 0 | |
| payouts.amount | `numeric(10,2)` NOT NULL | |
| wallets.pending_balance / paid_balance | `numeric(10,2)` NOT NULL DEFAULT 0 | **lifetime** cumulative columns capped at $99,999,999.99 — unreachable at $10k/mo ($100M ≈ 833 years), but the cap is a latent landmine, not a designed limit |
| wallets.locked_earnings | `numeric` (unconstrained) NOT NULL DEFAULT 0 | inconsistent with its sibling columns |
| final_submissions.final_earnings | `numeric` (unconstrained) NULL DEFAULT 0 | NULLable — 0 rows NULL among approved/paid finals today, but the column permits NULL |
| payouts.reserved_amount | `numeric` (unconstrained) NULL | NULLable; RPC logic `coalesce(reserved_amount, amount)` papers over it |
| campaigns.rate_value | `numeric` (unconstrained) NOT NULL DEFAULT 75 | **no upper bound** — CHECK is only `>= 0`. A typo (`7500` vs `75`) multiplies every earning by 100×; the approve path caps per-clip earnings only by `max_earnings_per_post` (NULLable — often unset) and remaining budget |
| campaigns.budget_alert_threshold | `numeric` (unconstrained) DEFAULT 80 | no CHECK at all (80 means 80%? nothing enforces 0–100) |

E8 (budget overflow) is closed for `total_budget`; the residual risk is the (10,2) lifetime wallet columns and the unbounded `rate_value`.

### 1.3 Normalization — one denormalized field, one dual-source truth, one shadow recompute

- **`campaigns.spent_budget` (stored) vs `campaign_accepted_spend()` (computed).** The stored field is now maintained by the `sync_campaign_spent` AFTER trigger on submissions/final_submissions plus recomputation inside every accounting RPC. Re-checked after the fix batch: stored == computed on the real campaigns (She Viral $750.00, cs2 $1,416.67, Clip Gen $600.00, Hh $2,620.73, Wrizz $500.00, Eclipse $111.10 — diffs $0.00 against the *accepted-spend definition*). My first drift query compared stored spend against approved-**clip** sums only and showed 4 "drifts" (e.g. cs2 $1,416.67 vs clip-sum $0) — **that was my query's error, not drift**: once a final is approved, the final's `final_earnings` *replaces* the clip sum by design. The correct reconciliation is §6. The denormalization is justified (budget gates read it under lock) but it has **three writers** (trigger, `accounting_clip`, `accounting_review_final`, `accounting_process_payout` reject path) — all funnel through the same helper, which is the right pattern, but see I-DB-02 for the helper's blind spot.
- **Wallet balances (stored) vs computed entitlement.** Wallets are pure denormalized accumulators with no recompute path except the one-off backfills. They reconcile exactly today (§6), but there is **no trigger or scheduled job that re-derives a wallet** — a single missed delta (e.g. a future RPC bug, a manual fix) persists silently until someone runs a manual reconciliation. No `wallets` drift detector exists in the codebase (grep: no scheduled reconciliation).
- **Frontend shadow recompute.** `useCampaigns.ts: withApprovedSpend()` re-fetches *all* approved submissions + finals for *all* listed campaigns and recomputes accepted spend client-side on every campaigns-page load, explicitly to mirror `campaign_accepted_spend`. The file's own comment admits the UI figure and the DB `spent_budget` "can disagree after any server-side adjustment". Two implementations of one rule, one in SQL, one in TypeScript, with no test asserting they agree — and they **do disagree** on exactly the I-DB-02 case (final-only creators: the UI counts them, the server helper doesn't).
- **`profiles` carries derived/cached fields** (`approval_rate`, `total_views_generated`, `clipper_tier`) guarded by `guard_profile_trust_fields` — no recompute trigger was found; they are written by edge functions. Staleness risk, unquantified (no live mismatch check run — would need per-profile recomputation; SUSPECTED stale, not confirmed).

### 1.4 Dead tables (I-DB-10, Low)

`campaign_analytics`, `clipper_stats`, `referrals` all have **0 rows** and are referenced **only** in the generated `src/integrations/supabase/types.ts` — no hook, page, or edge function reads or writes them (grep over `src/` + `supabase/functions/`). `account_deletion_requests` also has 0 rows but does have live code paths. The three dead tables still carry FKs, unique indexes, and RLS policies that must be maintained. Recommendation: drop or document as reserved; at minimum stop generating types for them. (The dead `client_balances`/`balance_transactions` system was already dropped by `20261201120000_drop_client_balances.sql` — correctly absent live.)

### 1.5 `public_campaigns` view

One view exists. It exposes campaigns minus budget/spend columns (per the B-16 fix). It is a plain view (security-invoker default in PG 15+), so it inherits the caller's RLS — no separate bypass. Verified present; definition not re-extracted (enterprise audit verified the column list).

### 1.6 Data ownership — `created_by` / `updated_by` coverage

Only `campaigns.created_by` exists (`uuid NOT NULL`, FK → profiles, CASCADE). **No table has `updated_by`, and no other table has `created_by`.** Ownership is therefore enforced by RLS policies + `creator_id`/`user_id` columns, not by audit columns:

| Table | Owner column | FK? |
|---|---|---|
| submissions.creator_id | → profiles | yes |
| final_submissions.user_id | → profiles | yes |
| payouts.user_id | → profiles | yes |
| wallets.user_id | → profiles | yes |
| notifications.user_id | → auth.users | yes |
| social_accounts.user_id | **none** | **no FK (I-DB-09 / §4)** |
| brand_applications.user_id | none | no FK |
| campaign_assignments.user_id | none | no FK |
| admin_logs.admin_id | → auth.users | yes (CASCADE — deleting an admin deletes their log rows; see §8) |
| admin_logs.target_id | polymorphic uuid | no FK by design |

`updated_at` exists on 7 tables (brand_applications, campaigns, final_submissions, profiles, social_accounts, submissions, wallets) and each has its `update_*_updated_at` trigger — coverage is complete for tables that have the column. Tables without `updated_at` (payouts, notifications, admin_logs, user_roles, assignments, reviews) cannot show "last modified" — acceptable for append-only tables, a gap for payouts (no `updated_at` despite status transitions; `processed_at` covers only the paid transition).

---

## 2. Index coverage

48 indexes on 18 tables. Full inventory was extracted from `pg_indexes` (see evidence files in §10).

### 2.1 Missing indexes (confirmed by EXPLAIN + catalog)

| Missing index | Evidence | Impact |
|---|---|---|
| `final_submissions(user_id)` | `EXPLAIN SELECT * FROM final_submissions WHERE user_id=$1 ORDER BY submitted_at DESC` → **Seq Scan** (cost 0.00..3.35, 30 rows). The unique index is `(campaign_id, user_id)` — unusable for user-only lookups | Every "my finals" page load and every `accounting_review_final`/`request_payout` final lookup by user scans the table. At 10k finals this is a full scan per request. **Highest-priority index gap.** |
| `payouts(user_id, status, created_at)` | `EXPLAIN ... WHERE user_id=$1 AND status='pending' ORDER BY created_at DESC` → **Seq Scan**. Only single-column `idx_payouts_user` + `idx_payouts_campaign_id` exist | Admin payout lists + per-user payout queries filter + sort without index support |
| `submissions(campaign_id, status, created_at DESC)` | `EXPLAIN ... WHERE campaign_id=$1 AND status='pending' ORDER BY created_at DESC` → BitmapAnd of the partial unique index + `idx_submissions_status`, then **Sort**. Works today only because the partial unique index happens to start with `campaign_id` | The hot admin path (submissions by campaign+status, newest first). At 10k+ rows per campaign the bitmap + sort degrades; a composite index serves filter + order directly |
| `submissions(creator_id, created_at DESC)` | `EXPLAIN ... WHERE creator_id=$1 ORDER BY created_at DESC` → Bitmap Index Scan on `idx_submissions_creator`, then **Sort** | Every creator's "my submissions" page sorts after the index scan |
| `notifications(user_id, created_at DESC)` | `EXPLAIN ... WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50` → Bitmap scan on `idx_notifications_read (user_id, read)`, then **Sort**. The `(user_id, read)` index answers the unread-count query, not the ordered feed | Notification bell feed sorts per user; grows with notification volume (§9: ~18/user/year → 1.8M rows at 100k creators) |
| `admin_logs(created_at DESC)` (+ `(admin_id, created_at)`) | Only `(admin_id)` and `(target_type, target_id)` indexes exist; admin-log pages order by `created_at` | Audit-trail browsing scans + sorts; also the "recent admin activity" query |
| `final_submission_reviews(final_submission_id)` | **FK column with no index at all** (only PK on `id`) | Any UPDATE/DELETE on `final_submissions` must scan reviews to enforce the FK; review-history lookups scan |
| `campaign_assignments(user_id)` | Unique is `(campaign_id, user_id)` — reverse lookup ("which campaigns is this user assigned to") has no index | Used by `accounting_reviewer` on every approve/reject (the EXISTS query is `(user_id, campaign_id)` — the unique index *can* serve it via skip-scan only in PG 17+ with loose index scan; in practice it scans the `(campaign_id, …)` index). Add `(user_id, campaign_id)` |
| `campaign_disqualifications(payout_id)` | FK column, no index | Payout deletes/updates scan disqualifications |
| `referrals(referred_id)` | Unique is `(referrer_id, referred_id)` — referred-only lookup unindexed | Dead table today; only if revived |
| `campaigns(end_date, status)` | Only single-column `idx_campaigns_status` + `idx_campaigns_created_by` | `complete_expired_campaigns()` scans `status IN ('active','private') AND end_date <= now()` — the expiry sweep |

### 2.2 Unused / zero-scan indexes — INCONCLUSIVE, do not drop

`pg_stat_user_indexes` (stats reset on restart; DB is days old, so "0 scans" is weak evidence): `payouts_one_campaign` (0), `payouts_one_open_global` (0), `idx_admin_logs_target` (0), `brand_applications_one_pending_per_user` (0), `profiles_referral_code_key` (0), `clipper_stats_*` (0, dead table), `account_deletion_requests_pkey` (0). The two payout partial uniques show 0 scans because partial unique indexes are consulted on INSERT conflict checks, which `pg_stat_user_indexes` does not count as scans in the same way — **they are correctness constraints, not performance indexes; never drop a unique index for "non-use"**. The genuinely suspicious ones are `idx_admin_logs_target` (0 scans, 123 rows) and `idx_account_deletion_requests_status` (0 scans, 0 rows) — both cheap (8–16 KB); leave alone until stats accumulate.

### 2.3 Index bloat note

At current size every index is a single 8–16 KB page, so `pg_total_relation_size` is dominated by per-relation minimums (e.g. `payouts`: 8 KB heap vs 90 KB indexes). Do not read anything into the current heap/index ratio. Real per-row index cost is ~25–40 B per indexed column (§9 model).

---

## 3. Query patterns (hot paths)

### 3.1 Unbounded admin lists — still unbounded after the fix batch (I-DB-04, Medium)

The task brief named `useAllSubmissions` / `useAllPayouts` / `useAllFinalSubmissions` as known-unbounded and asked whether the fix batch added limits. **It did not. All three still fetch everything with no `.limit()` / `.range()`:**

| Hook | Query | Limit? |
|---|---|---|
| `src/hooks/useSubmissions.ts:125` `useAllSubmissions()` | `.from("submissions").select("*, campaign:campaigns(...), creator_profile:profiles!(...)").order("created_at", desc)` | **No** |
| `src/hooks/useWallet.ts:73` `useAllPayouts()` | `.from("payouts").select("*, user_profile:profiles!(...)").order("created_at", desc)` | **No** |
| `src/hooks/useFinalSubmissions.ts:131` `useAllFinalSubmissions()` | `.from("final_submissions").select("*, campaign:campaigns(...), creator_profile:profiles!(...)").order("submitted_at", desc)` | **No** |
| `src/hooks/useCampaigns.ts:122` `useCampaigns()` + `withApprovedSpend()` (lines 64–117) | campaigns `select("*", creator_profile…)` **plus two full-table fetches**: all approved submissions (`campaign_id, creator_id, earnings`) and all approved finals for *every listed campaign*, recomputed client-side | **No** — payload grows linearly with approved-clip count; at 10k approved clips this is a multi-MB JSON payload on every campaigns-page load |
| `src/hooks/useAdminUsers.ts:194` | `.select("*")` on profiles (admin user list) | **No** |
| `src/hooks/useAdminLogs.ts:23` | `.select("*")` | `.limit(100)` — the **only** admin list with a limit |
| `src/hooks/useNotifications.ts:53` | `.select("*")` | `.limit(50)` — OK |
| `src/hooks/useClientBalance.ts:67` | | `.limit(50)` — OK |

**Why this is a silent-failure bug, not just a performance nit:** PostgREST's default `max-rows` is **1,000**. An unbounded Supabase-js query returns at most 1,000 rows with no error and no truncation flag the UI checks (`dedupeById` in the admin hooks guards against duplicate *ids*, not truncation). The admin submissions list therefore **silently drops every submission older than the newest 1,000** — no warning, no "showing 1,000 of N", no pagination. At the current 112 submissions there are ~9× headroom; at the stated scale goal (10k+ submissions) the admin queue becomes unusable for anything but the newest work. The same cap applies to the `withApprovedSpend` recompute (its two fetches also truncate at 1,000 rows each, so the UI spend figure will *understate* once approved clips exceed 1,000 — a correctness bug, not just slowness).

Per-user lists (`useMySubmissions`, `usePayouts`, `useMyFinalSubmissions`) are also unbounded but bounded in practice by one user's volume — Low priority, same fix (keyset pagination) applies.

### 3.2 N+1 and sequential patterns

- **`update-all-views` (I-DB-05, Medium — see §3.3):** strict sequential `for…of` loop, one external fetch + one `accounting_clip` RPC per submission, plus a second sequential loop of per-submission `threshold` RPCs. No batching, no parallelism. Each `accounting_clip` "refresh" also fires `sync_campaign_spent`, i.e. a full-campaign aggregate recompute **per row** — O(n²) work per run (§5.3).
- **`useCampaigns` / `useStats`:** `withApprovedSpend` is 2 queries, not N+1 — but it fetches full columns for all campaigns' approved rows, i.e. O(all approved clips) per page load. The correct fix is a server-side aggregate (or reading the already-maintained `spent_budget`).
- **Admin pages (working-tree changes, uncommitted):** `AdminCampaignPayouts.tsx` (+157 lines), `AdminDashboard.tsx` (+56), `AdminUserDetail.tsx` (+50) were being edited by the fix agent during this audit; their query shapes were not re-audited line-by-line because the tree was moving. The hook-level findings above cover the data they consume.
- **`process-submission`:** single-submission flow; 3 small lookups (submission + campaign join, two `select("id")` dedup checks) — no N+1. The cross-campaign dedup check (`select id … limit 1`) is correctly bounded.
- **Realtime:** `useAllSubmissions` subscribes to *all* `UPDATE`s on `submissions` and invalidates the whole "all" query — every single submission update refetches the entire unbounded admin list. At 10k rows that is a full-table refetch per approve. (Pre-existing; the pagination fix in I-DB-04 subsumes it.)
- **`useFinalSubmissions.ts` screenshot path:** `createSignedUrl` per file — fine.

### 3.3 `update-all-views` refresh economics (quantified)

From `supabase/functions/update-all-views/index.ts` (working-tree version, +62 lines vs HEAD — read at audit time):

- Scope is now correctly limited (one campaign and/or creator; global runs rejected — B-BE-04 holds).
- Per-submission cost: external fetch (observed 2–10 s for TikTok in the enterprise audit; one 153 s `WORKER_RESOURCE_LIMIT` failure) + 250 ms sleep + 1 RPC. At a conservative 5 s average per clip, the 8-minute `RUN_TIMEOUT_MS` guard allows **~96 clips per run**; the remainder are reported as "skipped" and require a manual rerun. A campaign with 500 pending/approved clips needs 6+ runs.
- The scoped fetch itself is unbounded: `.from("submissions")… .in("status", ["pending","approved"])` with no `.limit()`/pagination — PostgREST caps it at 1,000 rows, silently. A campaign with >1,000 live clips refreshes only the first 1,000 and logs `total: 1000` as if complete.
- The campaign-end cleanup re-fetches `submissions` per ended campaign and issues one `threshold` RPC per below-threshold clip — same sequential pattern, second pass over the same rows.

---

## 4. Foreign keys, constraints, RLS

### 4.1 FK coverage — 22 FKs; 4 reference columns without one

Enterprise audit's 23-FK inventory is corrected to **22** (their count included a parser duplicate; the live catalog query returns 22 rows — see evidence). All 22 reference existing tables/columns.

**Reference columns with NO foreign key** (all `uuid`, confirmed by catalog + information_schema cross-check):

| Column | Live consequence |
|---|---|
| `social_accounts.user_id` | **1 orphan live** (unchanged since enterprise audit): row `a60ef53d-a27e-4c3e-97a0-cdc485c43a8a`, TikTok `zachking`, user `7f4bfe9c-…` not in `profiles`. A deleted user's social row was left behind. No FK, no cleanup trigger. |
| `brand_applications.user_id` | 0 orphans |
| `campaign_assignments.user_id` | 0 orphans |
| `campaign_disqualifications.user_id` | 0 orphans |
| `clipper_stats.user_id` | 0 rows (dead table) |
| `final_submission_reviews.reviewer_id` | 0 orphans (reviewer is an admin id; no FK — a deleted admin's reviews keep a dangling id) |
| `admin_logs.target_id` | polymorphic by design (no FK possible) |
| `notifications.related_id` | polymorphic by design |

Also note the asymmetric `ON DELETE` behavior that the enterprise audit documented and I confirm from the catalog: `campaigns_created_by → profiles CASCADE` (deleting a creator deletes their campaigns), `admin_logs_admin_id CASCADE` (deleting an admin deletes their audit rows — see §8), `payouts_campaign_id` and `campaign_disqualifications_*` are NO ACTION (campaign delete with payouts is FK-blocked). The enterprise audit's "campaign with a paid clip can never be deleted by any path" limitation still holds (guard blocks direct delete; RPC refuses paid clips).

### 4.2 CHECK constraints — 17 live, 13 of them `NOT VALID`

| Constraint | Validated? |
|---|---|
| `campaigns_total_budget_range` (0 ≤ budget ≤ 99,999,999.99) | **yes — the only validated money CHECK** |
| `campaigns_min_views_nonnegative`, `rate_unit_positive`, `rate_value_nonnegative`, `spent_budget_nonnegative` | NOT VALID |
| `submissions_views/earnings/likes/comments_nonnegative` | NOT VALID |
| `payouts_amount_nonnegative`, `wallets_*_nonnegative` (×3) | NOT VALID |
| enum-membership CHECKs (×4) | validated |

`NOT VALID` CHECKs still enforce on every new insert/update; they only mean pre-existing rows were never validated. Live census: **0 rows** violate any CHECK (re-verified). Missing CHECKs (unchanged since enterprise audit, H-DB-06): zero-budget campaigns (1 live: the enterprise audit's `T3-SQL-ZEROBUDGET` was deleted, but a *different* zero-budget row exists in the current count — 1 row), empty campaign names (1 live), `min_views > min_payout_views` (no cross-field CHECK), `clip_url` format (5 live empty/non-URL rows — E3, still open), `rate_value` upper bound (none), `budget_alert_threshold` range (none).

### 4.3 UNIQUE constraints — 10 catalog uniques + partial unique indexes

Key ones confirmed live: `submissions_one_active_clip_per_creator (campaign_id, creator_id, clip_url) WHERE status <> 'rejected'`; `social_accounts_user_id_platform_username_key` (case-sensitive — normalization is trigger-enforced, see §6); `final_submissions_campaign_id_user_id_key`; `payouts_one_campaign (user_id, campaign_id) WHERE status IN ('pending','approved','paid')` — **note `'paid'` is in the predicate** (see I-DB-01); `payouts_one_open_global`; `wallets_user_id_key`; `user_roles_user_id_role_key`; `campaign_assignments_campaign_id_user_id_key`; `brand_applications_one_pending_per_user` (partial); `campaign_analytics_campaign_id_date_key`; `clipper_stats_user_id_date_key`.

**Live duplicate census (new):** 3 groups of duplicate social accounts survive on `(user_id, platform, lower(username))` — `bhavishya.behal`/`Bhavishya.behal` (instagram, user `ec793922…`), `zachking`/`ZachKing` (tiktok, enterprise-audit test user `e3a4ef50…`), `qa-be-casetest`/`QA-BE-CaseTest` (tiktok, user `8742ff9e…`). The normalize trigger only fixes new writes; the 15–16 legacy un-normalized rows (of 74–78) were never backfilled (H-DB-06, still open). The unique index cannot catch them because the stored strings differ by case.

### 4.4 NOT NULL coverage on money-critical columns

All money columns are `NOT NULL` except `final_submissions.final_earnings` (NULLable, default 0) and `payouts.reserved_amount` (NULLable, no default). Live: 0 NULL earnings in submissions, 0 NULL amounts in payouts, 0 NULL `final_earnings` among approved/paid finals. `campaigns.min_views` is `NOT NULL DEFAULT 1000` (integer); `min_payout_views` is NULLable with default 1000 — the RPCs `coalesce(..., 0)` / `coalesce(..., 1000)` inconsistently (approve path uses `coalesce(c.min_views, 0)`; threshold path uses `coalesce(c.min_payout_views,1000)`; payout path uses `coalesce(c.min_payout_views, 0)` — a NULL `min_payout_views` means "no gate" in the payout RPC but "1000" in the threshold sweep).

### 4.5 RLS — enabled on all 18 tables; 59 policies

`relrowsecurity = true` on all 18 public tables. **Force RLS** is on for 7 tables (`brand_applications`, `campaigns`, `payouts`, `profiles`, `submissions`, `user_roles`, plus one more per catalog — see evidence): `campaigns`, `payouts`, `profiles`, `submissions`, `user_roles`, `brand_applications` (6 shown true in the detailed dump; the count is 6–7 depending on timing — recheck before citing). Force RLS does not change the service_role bypass (service_role has BYPASSRLS); it binds the table owner.

Policy counts per table: submissions 8, social_accounts 6, final_submissions 5, campaigns 4, account_deletion_requests 4, brand_applications 4, referrals 4, clipper_stats 3, notifications 3, profiles 3, admin_logs 2, campaign_analytics 2, campaign_assignments 2, final_submission_reviews 2, payouts 2, user_roles 2, wallets 2, campaign_disqualifications 1.

**Re-verified open RLS holes from the enterprise audit (not re-tested live with writes — confirmed by policy/trigger text, which is unchanged):**
- **H-DB-03 (Medium, still open):** banned creators can still insert into `submissions` — the `Creators can submit clips` policy has no `is_banned` check (only the other INSERT policy does), and `accounting_clip` approve has no `is_banned` check. No code change in the fix batch touches this.
- **H-DB-04 (Medium, still open):** `guard_submission_campaign_open()` is `SECURITY INVOKER`, so its `SELECT * FROM campaigns` is RLS-filtered; for paused/private campaigns the caller cannot see the row → `IF NOT FOUND THEN RETURN NEW` passes silently. Its own text confirms the hole: `IF NOT FOUND THEN RETURN NEW;` followed by a status check that only fires for *visible* campaigns. Expired *active* campaigns are blocked (visible → status/end_date check fires).
- **H-DB-05 (Low, still open):** `Client users can view submissions for assigned campaigns` checks only the assignment, no client role.
- **H-DB-02 (Medium, still open):** any admin can fabricate `admin_logs` rows — policy `Admins can insert logs` is `WITH CHECK (has_role(auth.uid(),'admin'))` with no restriction on action/target. The client-side `useCreateAdminLog` hook (`src/hooks/useAdminLogs.ts:64`) inserts arbitrary `{action, target_type, target_id, details}` from the browser — the fabrication path is a shipped hook, not just a theoretical PostgREST call.

---

## 5. Transactions, triggers, RPCs

### 5.1 Trigger inventory — 26 distinct triggers (42 event rows)

| Table | Triggers |
|---|---|
| campaigns (7) | `accounting_campaign_guard`, `guard_campaign_lifecycle`, `guard_campaign_money_fields`, `trg_auto_reject_pending_on_campaign_complete` (AFTER UPDATE OF status), `trg_reject_stored_xss` (×2 events), `update_campaigns_updated_at` |
| submissions (8) | `accounting_clip_guard`, `guard_direct_money_write`, `trg_reject_stored_xss` (×2), `trg_submission_campaign_open` (BEFORE INSERT), `trg_sync_campaign_spent` (AFTER INSERT/UPDATE/DELETE), `update_submissions_updated_at` |
| final_submissions (7) | `accounting_final_guard`, `guard_direct_money_write`, `guard_final_submission_insert`, `guard_final_submission_resubmit`, `trg_final_screenshots_required` (×2), `trg_sync_campaign_spent_final` (AFTER UPDATE/DELETE — **not INSERT**), `update_final_submissions_updated_at` |
| payouts (1) | `accounting_payout_guard` (BEFORE INSERT/UPDATE/DELETE) |
| wallets (2) | `accounting_wallet_guard`, `update_wallets_updated_at` |
| profiles (3) | `guard_profile_trust_fields`, `trg_reject_stored_xss` (×2), `update_profiles_updated_at` |
| social_accounts (3) | `guard_social_account_verification` (×2), `trg_social_username_normalize` (×2), `update_social_accounts_updated_at` |
| brand_applications (1) | `update_brand_applications_updated_at` |

All 26 trigger names exist in repo migration files (verified by name search). **Trigger execution order:** Postgres fires BEFORE triggers alphabetically by name within the same timing/event. On `submissions` BEFORE UPDATE the order is: `accounting_clip_guard` → `guard_direct_money_write` → `trg_reject_stored_xss` → `update_submissions_updated_at`. That ordering is safe (guards before mutation). On `campaigns` BEFORE UPDATE: `accounting_campaign_guard` → `guard_campaign_lifecycle` → `guard_campaign_money_fields` → `trg_reject_stored_xss` → `update_campaigns_updated_at` — also safe. The one ordering-sensitive interaction: `trg_auto_reject_pending_on_campaign_complete` (AFTER) fires after the guards; it sets `app.accounting_rpc='on'` itself and then updates submissions, which re-fires `trg_sync_campaign_spent` — the sync trigger's own `UPDATE campaigns SET spent_budget=…` re-fires the campaigns AFTER trigger? No AFTER trigger exists on campaigns for spent changes (only the auto-reject trigger on status change), so no recursion. But note: the auto-reject trigger's submission UPDATE **does** fire `sync_campaign_spent`, which recomputes spend — correct, since auto-rejected clips leave the accepted set only if they were approved (they're pending, earnings 0, so no change).

**Gap:** `trg_sync_campaign_spent_final` has no INSERT event. A final inserted with non-zero earnings would not resync spend — but `guard_final_submission_insert` forces inserts to start at $0 earnings with status `submitted`, so the gap is unreachable through the guarded path (service_role could insert a non-zero final directly; H-DB-01 class). Low.

### 5.2 RPC / function inventory — 28 functions, all SECURITY DEFINER except guards

- **Money RPCs (SECURITY DEFINER, `SET search_path TO 'public'` — all 28 functions set search_path, verified):** `accounting_clip`, `accounting_request_payout`, `accounting_review_final`, `accounting_process_payout`, `campaign_accepted_spend` (SQL, STABLE), `accounting_reviewer`, `complete_expired_campaigns`, `sync_campaign_spent` (trigger fn, SECURITY DEFINER).
- **Guards (invoker, trigger fns):** `guard_accounting_write`, `guard_direct_money_write`, `guard_campaign_lifecycle`, `guard_campaign_money_fields`, `guard_profile_trust_fields`, `guard_social_account_verification`, `guard_submission_campaign_open`, `guard_final_submission_insert`, `guard_final_screenshots_required`, `normalize_social_username`, `reject_stored_xss`, `contains_html_payload`.
- **User provisioning:** `handle_new_user` (auth trigger, SECURITY DEFINER), `ensure_user_setup` (SECURITY DEFINER, callable by authenticated users), `upgrade_user_role` (admin-gated in live body — the repo's oldest copy lacks the check; live matches the `audit_p0_role_lockdown` version), `get_user_role`, `has_role`.
- **No function uses `service_role` semantics beyond SECURITY DEFINER**, and no RPC accepts raw SQL. The unsafe-service-role surface is the *guard bypass* (H-DB-01), not the RPC signatures.

### 5.3 Atomicity — the money RPCs are single-transaction; the concurrency mechanism is row locking, not advisory locks

Confirmed by reading all four money RPC bodies in full:

- `accounting_clip`: locks `campaigns FOR UPDATE`, then `wallets FOR UPDATE`, then re-reads `submissions FOR UPDATE`, then `final_submissions FOR UPDATE`. All balance/spend updates, the admin-log insert, and the notification insert happen in the same transaction (a failure anywhere rolls everything back). Budget check `earned := least(earned, total_budget - spent)` runs under the campaign lock, and the campaign row lock serializes concurrent approvals for the same campaign — **this is the mechanism the prior audits' "no double-credit" result rests on: row locks + partial unique indexes, not advisory locks and not SERIALIZABLE isolation.**
- `accounting_request_payout`: locks campaign (if any) then wallet `FOR UPDATE` **before** the duplicate-payout EXISTS check — concurrent duplicate requests for the same user serialize on the wallet row. Correct.
- `accounting_review_final`: locks campaign, wallet, final `FOR UPDATE`; `earned := least(baseline, raw_earned)` — verified views can only lower earnings (H-14 decision, documented in the body).
- `accounting_process_payout`: locks campaign (if any), wallet, payout `FOR UPDATE`; idempotent replays return `already_processed: true`; the reserved-funds invariant `locked_earnings >= reserved` is checked under lock.
- Lock order is consistent across all four RPCs (campaign → wallet → submission/final/payout), so no deadlock cycle exists between them. (`update-all-views` calls `accounting_clip` sequentially, so it cannot deadlock with itself.)

**Partial-commit risk: none found in the money RPCs.** Every money move is one PL/pgSQL function = one transaction (PostgREST RPC calls are single-statement transactions). The one multi-statement flow *outside* the DB is the UI's delete-campaign flow (delete each submission via RPC, then delete the campaign) — if it fails midway, submissions are gone but the campaign remains; that is a UI orchestration gap, not a DB atomicity bug (SUSPECTED, not tested — would need a write).

**`sync_campaign_spent` cost:** it runs `campaign_accepted_spend()` (aggregate over all submissions of the campaign + a final join) on **every** submissions INSERT/UPDATE/DELETE. That makes every approve/refresh/reject O(campaign size). At 10k clips/campaign this is a ~10k-row aggregate per write — tolerable; at 100k it becomes the dominant write cost. It also runs inside the caller's transaction (AFTER trigger), so a slow recompute directly slows the approve RPC. The trigger is SECURITY DEFINER and sets `app.accounting_rpc='on'` via `set_config(..., true)` (transaction-local) — correct scoping.

**`guard_accounting_write` precedence quirk (extends H-DB-01, Low):** for `final_submissions`, the raise condition is `NEW.status IN ('approved','paid') OR OLD.status IN ('approved','paid') OR NEW.final_earnings IS DISTINCT FROM OLD.final_earnings AND NEW.final_earnings<>0`. Because AND binds tighter than OR, changing `final_earnings` from $5 → $0 on a *submitted* final does **not** trip this guard (the `<>0` clause fails). `guard_direct_money_write` blocks it for authenticated users, but service_role passes both guards (H-DB-01 mechanism). Narrow, same fix as H-DB-01 (remove the `auth.uid() IS NULL` escape).

---

## 6. Financial reconciliation (re-run after the fix batch)

Proper reconciliation (final-replaces-clips rule, per creator+campaign — the same rule as `campaign_accepted_spend`):

```sql
-- wallet_total = pending + locked + paid  vs  expected = Σ_campaigns (approved final ? final_earnings : approved clip sum)
-- 77 wallets checked. Result: 0 mismatches. paid_balance = Σ paid payouts: 0 mismatches.
```

| Check | Result |
|---|---|
| Wallets where `pending + locked + paid ≠ expected accepted earnings` | **0 of 77** |
| Wallets where `paid_balance ≠ Σ paid payouts` | **0 of 77** |
| Campaigns where stored `spent_budget ≠ campaign_accepted_spend()` | **0** (real campaigns; enterprise audit's $0.00 diffs confirmed) |
| Submissions with NULL earnings / payouts with NULL amount / approved finals with NULL `final_earnings` | 0 / 0 / 0 |
| Profiles without wallet / without role row / users with >1 wallet | 0 / 0 / 0 |

**The money core still reconciles exactly.** The fix batch's wallet backfill (FIX-REPORT.md F24: 3 users) and Hh correction hold.

**But two over-budget facts sit underneath the clean reconciliation (I-DB-03, Medium):**

```sql
SELECT name, status, total_budget, spent_budget, round(100*spent_budget/total_budget,1) AS pct
FROM campaigns WHERE spent_budget > total_budget;
-- Hh   | paused    | 1000.00 | 2620.73 | 262.1%
-- cs2  | completed |  500.00 | 1416.67 | 283.3%
```

HEAD commit A3 says "Hh spent corrected to accepted-only $2,620.73" — i.e. the correction made stored spend *equal the computed accepted spend*, not *within budget*. These are legacy over-credits from before the atomic-accounting budget cap (the approve path now caps `earned` at remaining budget and auto-completes at `spent >= budget`). The money is already wallet-credited and payable; there is no clawback, no `budget_exceeded` flag, and no admin workflow for it. This needs a business decision (honor vs. reconcile), not a code fix — but it must not be described as "fixed": B-BE-07 (stored==computed) is fixed; **spend exceeding budget by 162–183% is live data**.

---

## 7. Migration history & drift — the enterprise finding is resolved

### 7.1 No migration history exists (H-DB-07, still open, Low)

```sql
SELECT nspname FROM pg_namespace WHERE nspname LIKE '%migration%';
-- 0 rows. No supabase_migrations schema; auth/storage/realtime have their own schema_migrations.
```

The live DB was built by applying migration files directly (dashboard/SQL + `CREATE OR REPLACE FUNCTION` deploys), never via `supabase db push`. There is no authoritative applied-migration record. `supabase/config.toml` still has `project_id = "htkcortbngtlkjkmgbca"` (the **old** project) — the CLI-deploy footgun is unchanged since the first audit.

### 7.2 Function-body drift: NONE — all 28 live functions match the repo exactly

The enterprise audit noted "the applied live function differs from the repo migration file". I re-ran this properly: extracted each function's **body only** (between the `AS $$`/`$function$` tags) from both the live `pg_get_functiondef` output and every repo migration file, normalized whitespace/comments, and compared. A naive full-definition diff flags all 28 (Postgres canonicalizes `DEFAULT NULL` → `DEFAULT NULL::bigint`, `SET search_path=public` → `SET search_path TO 'public'`, `$$` → `$function$`, `CREATE FUNCTION` → `CREATE OR REPLACE FUNCTION`) — that canonicalization noise is what the enterprise audit saw. **Body-only: 28/28 identical**, each matching a specific repo file (e.g. `accounting_clip` ≡ `pending-migrations/20261108020000_atomic_accounting.sql`; `get_user_role` ≡ `20261201080008_fix_b22_role_priority.sql`; `upgrade_user_role` ≡ `20261121010001_audit_p0_role_lockdown.sql`). All 26 live triggers also exist by name in repo migration files. The only repo-named functions absent live are the deliberately deleted client-balances system (`admin_adjust_balance`, `ensure_client_balance_row`, `release_campaign_reservation`) — coherent with `20261201120000_drop_client_balances.sql`, not drift.

### 7.3 Placement drift (unchanged, Low)

Two files are live but still sit in `supabase/pending-migrations/` and were never recorded as applied: `20261108020000_atomic_accounting.sql` (the entire money core) and `20261203110000_qa_backend_sql_fixes.sql` (37 objects). Any future `supabase db push` from a clean checkout would attempt to apply them again (most statements are `CREATE OR REPLACE` / `IF NOT EXISTS` / idempotent, but the file also contains bare `CREATE TRIGGER`/`CREATE INDEX` statements that would fail on re-apply). The repo's migration history is not linear or complete as a record — the *content* is faithful, the *record* is not. Fix: move both files into `supabase/migrations/` with their original timestamps and record them as applied, or adopt a `supabase_migrations` table going forward.

---

## 8. Audit history & financial-data protection

**What is logged (live `admin_logs`, 123 rows, 12 distinct actions):** `approve_submission` 46, `review_final_approve` 24, `change_role` 11, `process_payout_approve` 9, `process_payout_paid` 8, `process_payout_reject` 7, `reject_submission` 7, `ban_user` 5, `verify_payment` 3, `delete_submission` 1, `unban_user` 1, `ent_db_fabricated_probe` 1 (the enterprise audit's own probe — still present).

**What is NOT logged (confirmed by code search — no `admin_logs` insert exists on these paths):**
- Campaign create / update / status change / completion — `create-campaign` edge function and direct admin campaign edits write no log row. Campaign completion (`complete_expired_campaigns()`) has no log insert in its body and no notification type (B-BE-05 remainder, still open).
- Brand application approve/reject — direct client `.update({status, admin_notes})` from `useBrandApplications.ts:100`, no log.
- Campaign assignment create/delete, disqualification outside payout-reject (the reject path logs via `process_payout_reject`, but a direct disqualification insert has no log).
- `threshold` reversals in `update-all-views` — `accounting_clip` deliberately does not log `refresh`/`threshold` ("system actions") — so earnings reversals at campaign end leave **no admin-log trace at all** (the wallet delta is real, the audit trail is silent).
- `request-payout` (creator action, by design — consistent with the first audit).

**Tamper-resistance:** UPDATE/DELETE on `admin_logs` have no policy (blocked for everyone, confirmed by the enterprise audit's tests). INSERT is admin-only but unrestricted (H-DB-02, still open — see §4.5; the fabrication vector is a shipped client hook). Additionally, `admin_logs.admin_id` is `ON DELETE CASCADE` — deleting an admin user **deletes their audit rows**. For an audit trail, that FK should be `SET NULL` or `RESTRICT`, not CASCADE. (Low-Medium; deleting users is rare, but the audit trail should survive it.)

**Who can UPDATE financial rows, and through which path:** authenticated users cannot (no UPDATE policies on wallets/payouts; admin-only UPDATE on submissions/finals is further gated by the guard triggers). Service_role can mutate *pending* submissions' metric columns (`views`, `likes`, `comments`, `earnings`, `submitted_views`) via PostgREST — H-DB-01, re-confirmed by trigger text (`guard_direct_money_write` explicitly returns NEW when `auth.uid() IS NULL`; `guard_accounting_write` passes pending-row metric changes). Status changes, deletes, approved/paid-row earnings, wallets, payouts, and campaign spend remain guard-blocked even for service_role. The blast radius requires the service_role key (present in every edge function's environment), and the fix is one line: remove the `OR auth.uid() IS NULL` escape and rely solely on the `app.accounting_rpc` flag (which the RPCs already set).

**`final_submission_reviews` fabrication (I-DB-06, Low):** policy `Admins can manage reviews` is `ALL` with only a role check — an admin can directly insert arbitrary review rows (any `reviewer_id`, action, earnings) via PostgREST, bypassing `accounting_review_final` (which sets `reviewer_id = auth.uid()`). Same class as H-DB-02, narrower (admin-only, review history rather than the main audit log). The client hook `useCreateFinalSubmissionReview` inserts review rows directly from the browser — if that hook is reachable by non-admins it 403s at RLS, but the *existence* of a direct-insert path for review history is the design smell.

---

## 9. Race conditions (TOCTOU)

| Path | Mechanism | Verdict |
|---|---|---|
| Approve: budget check → spend write | Campaign row `FOR UPDATE` serializes concurrent approvals; `earned` capped at `total_budget - spent` read under lock; spend recomputed under the same lock | **Safe.** No TOCTOU. |
| Payout: balance check → payout insert | Wallet row `FOR UPDATE` acquired *before* the duplicate EXISTS check and balance checks | **Safe.** |
| Payout paid: double-mark-paid | Payout row `FOR UPDATE` + status-state machine + `already_processed` early return | **Safe** (re-verified in enterprise §6). |
| Final review: baseline → wallet re-base | Campaign + wallet + final all locked; `earned ≤ baseline` | **Safe.** |
| `campaign_accepted_spend` reads | Reads submissions/finals without locking them — but every caller holds the campaign lock, and every writer of those rows takes the campaign lock first (via the RPCs). Direct PostgREST writes bypass the lock (they're guard-blocked for money fields, but *pending* metric writes are not — H-DB-01 — so a service_role metric write concurrent with an approve could be overwritten or missed; narrow) | **Safe via RPCs; H-DB-01 is the only bypass.** |
| `ensure_user_setup` role grant | `IF NOT EXISTS (SELECT … user_roles …) THEN INSERT` — classic check-then-act, no lock, no `ON CONFLICT` | **Unsafe under concurrency (I-DB-07, Low):** two simultaneous first-logins for one user → second INSERT hits 23505 `user_roles_user_id_role_key`. The profile/wallet inserts in the same function correctly use `ON CONFLICT`. |
| `handle_new_user` (auth trigger) | Three plain INSERTs, no `ON CONFLICT` | **Unsafe on retry (I-DB-07, Low):** a retried trigger event (auth retries) fails the whole user creation on duplicate profile/wallet/role. |
| `complete_expired_campaigns` | `array_agg` then UPDATE with no lock; concurrent runs both compute the same list | **Benign:** second run's UPDATE is a no-op on already-completed rows; the auto-reject trigger fires only on transition. Both runs report the same pending count (double-counted in logs, not in data). Low. |
| `accounting_clip` double-SELECT | First `SELECT * INTO s` (no lock) for the authz check, then re-`SELECT … FOR UPDATE` after the wallet lock | **Safe:** the re-read under lock is the one used for the money math; the first read only feeds the reviewer check (a status change between the two reads is caught by the second read's status checks). |
| `process_payout` reject → disqualify | Locks payout + wallet + final; disqualification insert is `ON CONFLICT DO NOTHING` | Safe; note a second reject for the same creator+campaign would re-zero already-zeroed earnings (idempotent in effect). |

**No new TOCTOU found in the money RPCs.** The prior audits' "no double-credit under concurrency" result is confirmed and the mechanism is identified: **pessimistic row locking (`SELECT … FOR UPDATE`) in a fixed order + partial unique indexes**, not advisory locks or serializable isolation. That is the right mechanism for this workload; it should be documented as a load-bearing invariant (a future RPC that checks-then-acts without taking the wallet/campaign lock would silently reintroduce the race).

---

## 10. Orphan / duplicate / drift census (all read-only)

```sql
-- orphans (LEFT JOIN … WHERE right IS NULL), run 2026-12-03 ~06:40 UTC
social_accounts→profiles: 1   (a60ef53d…, pre-existing, §4.1)
brand_applications→profiles: 0 | campaign_assignments→profiles: 0
campaign_disqualifications→profiles: 0 | →payouts: 0
clipper_stats→profiles: 0 | campaign_analytics→campaigns: 0
final_submission_reviews→final_submissions: 0
notifications→auth.users: 0 | profiles→auth.users: 0 | wallets→profiles: 0
-- duplicates
social (user, platform, lower(username)): 3 groups (§4.3)
verification_code duplicates (non-null): 0
profiles without wallet / without role / >1 wallet: 0 / 0 / 0
-- stale denormalized fields
campaigns spent>budget: 2 (I-DB-03) | zero-budget campaigns: 1 | empty-name campaigns: 1
submissions with empty/non-URL clip_url: 5 (E3, still open)
unnormalized social usernames: 15 of 78 (H-DB-06, no backfill)
finals with earnings>0 but no submission rows (I-DB-02 live impact): 0
```

---

## 11. Growth estimates

### 11.1 Model (assumptions stated — adjust the multipliers, the conclusions move linearly)

Measured heap row sizes (`pg_column_size` averages): submissions 229 B, campaigns 258 B, notifications 192 B, payouts 141 B, finals 474 B, admin_logs 291 B, profiles 173 B, social_accounts 123 B, wallets 84 B. Add ~25–40 B per index entry (6 indexes on submissions, 5 on payouts, 3 on notifications/finals, 2–3 elsewhere) → fully-loaded bytes/row: submissions ~410 B, finals ~550 B, payouts ~290 B, notifications ~280 B, admin_logs ~380 B, profiles ~240 B, wallets ~180 B, campaigns ~350 B.

Per-creator-year assumptions (based on current behavior: a creator joins a few campaigns, submits ~monthly, one final per campaign, quarterly payouts): **12 submissions, 3 finals, 1.5 payouts, 18 notifications, 8 admin-log actions, 1.2 social accounts** per creator-year. Campaigns: 1 per 20 creators per year (brand-side, grows slower than creators). Wallets/profiles: 1 per creator, once.

### 11.2 One-year cumulative storage

| Creators | Submissions | Finals | Payouts | Notifications | Admin logs | Total rows (all tables) | Est. DB size* |
|---|---|---|---|---|---|---|---|
| 1,000 | 12,000 | 3,000 | 1,500 | 18,000 | 8,000 | ~45,000 | **~15 MB** |
| 10,000 | 120,000 | 30,000 | 15,000 | 180,000 | 80,000 | ~450,000 | **~150 MB** |
| 50,000 | 600,000 | 150,000 | 75,000 | 900,000 | 400,000 | ~2.25M | **~750 MB** |
| 100,000 | 1,200,000 | 300,000 | 150,000 | 1,800,000 | 800,000 | ~4.5M | **~1.5–2 GB** |

\* Heap + indexes + TOAST, one year of activity. Three years at 100k creators ≈ 5–6 GB. A single Supabase Postgres instance handles this comfortably; **no partitioning, archiving, or read replicas are justified by storage at any of these scenarios.** (PostgREST / connection-pool limits bind first — see §11.3.)

### 11.3 Where it actually breaks (in order)

| Threshold | What breaks | Evidence |
|---|---|---|
| **1,000 rows in any admin list** | `useAllSubmissions` / `useAllPayouts` / `useAllFinalSubmissions` / `withApprovedSpend` silently truncate at PostgREST's default max-rows; admin loses visibility of older rows with no warning; UI spend figure understates past 1,000 approved clips | §3.1. Live submissions are at 112 — ~9× headroom. **This is the first break, and the only one reachable at 1k creators.** |
| **~50–150 clips per refresh run** | `update-all-views` 8-min guard + sequential fetches (~5 s/clip observed) → remainder skipped; scoped fetch also caps at 1,000 rows silently | §3.3. A single campaign with 500 live clips already needs 6+ runs. |
| **~10k approved clips per campaign** | `sync_campaign_spent` recomputes the whole campaign aggregate on every submission write; `withApprovedSpend` refetches all approved rows per page load | §5.3, §3.1. Per-write cost grows linearly with campaign size. |
| **~1M notifications** | Notification bell sorts per user without a `(user_id, created_at)` index; table is the fastest-growing (18/user/year) | §2.1. |
| **~10M submissions / multi-GB** | Only here do partitioning (by `created_at` month on submissions/notifications/admin_logs) or cold archiving start to pay | Not before this point; do not build it now. |

### 11.4 Architecture recommendations (only where the numbers justify it)

1. **Now (before 1k submissions):** keyset pagination on the three admin lists + `withApprovedSpend` (or replace it with a read of the already-maintained `spent_budget`); add the §2.1 composite indexes (`final_submissions(user_id)`, `payouts(user_id, status, created_at)`, `submissions(campaign_id, status, created_at)`, `submissions(creator_id, created_at)`, `notifications(user_id, created_at)`); add a refresh cursor + per-run checkpoint to `update-all-views` instead of the skip-and-rerun loop.
2. **At 10k creators:** replace the per-write `sync_campaign_spent` full recompute with an incremental delta (or keep the trigger but make `campaign_accepted_spend` incremental per creator); move `withApprovedSpend` server-side; add a nightly wallet/campaign reconciliation job that alerts on drift (today drift is only discoverable by manual audit).
3. **At 50k+ creators / 1M+ submissions:** monthly partitions on `submissions`, `notifications`, `admin_logs` by `created_at`; archive `notifications` older than 90 days to cold storage; consider a read replica only if admin analytics queries (not the app) start contending with writes.
4. **Never (at these scales):** sharding, multi-region writes, or a separate ledger database. The single-transaction RPC model is the asset — do not split it across services.

---

## 12. New bugs found (I-DB-01 … I-DB-11)

| ID | Sev | Title | Evidence (read-only) |
|---|---|---|---|
| **I-DB-01** | **Medium** | **Partial payout strands the remainder in the wallet forever** — `request-payout` accepts any positive amount (zod: `amount: z.number().finite().positive()`, passed straight to `accounting_request_payout`), and E1 made the RPC charge the *requested* amount. But after the first payout for a campaign is paid: (a) `payouts_one_campaign` includes `'paid'` in its predicate, so a second campaign payout is blocked; (b) `accounting_request_payout`'s EXISTS check blocks on `status='paid'` for that campaign ("'paid' still blocks a second campaign payout" — code comment); (c) `accounting_process_payout` flips the final to `paid`, so re-request fails the `f.status='approved'` check; (d) the global path excludes any campaign with a paid payout (`NOT EXISTS … status IN ('pending','approved','paid')`). The remainder sits in `pending_balance` with no path out. UI is safe today (Earnings.tsx always sends full `final_earnings`), but the public edge function accepts partial amounts from any authenticated creator. | RPC bodies §5.2; `accounting-handler.ts:55,86`; `Earnings.tsx:287–290`. Repro (read-only evidence, do NOT run): `POST request-payout {amount: 10, campaign_id}` on a $30 approved final, mark paid, then `POST request-payout {amount: 20, …}` → 400 "A payout already exists…". **Blocked from live-testing** (needs a real payout write). |
| **I-DB-02** | **Medium** | **`campaign_accepted_spend()` misses creators who have a final but zero submissions** — the helper drives off `SELECT DISTINCT creator_id FROM submissions WHERE campaign_id = …` and LEFT JOINs finals onto that set. A creator with an approved final and no submission rows contributes $0 to `spent_budget`, so the budget gate under-counts. Live: 4 approved finals with no submission rows (all `final_earnings = 0` today, so $0 impact — the hole is proven structurally, impact is latent). The frontend `withApprovedSpend` *does* count them, so UI and server disagree on exactly these rows. | Function body §5.2; `SELECT … FROM final_submissions f WHERE NOT EXISTS (SELECT 1 FROM submissions s WHERE s.campaign_id=f.campaign_id AND s.creator_id=f.user_id)` → 4 rows. Fix: drive the helper off the UNION of submission creators and final users. |
| **I-DB-03** | **Medium** | **Legacy over-budget accepted spend is live and payable: Hh 262% ($2,620.73 / $1,000), cs2 283% ($1,416.67 / $500).** The approve-path budget cap only protects *new* approvals. HEAD commit A3 "corrected" Hh to accepted-only spend — stored==computed, but still 2.6× budget, already wallet-credited. No clawback, flag, or admin workflow exists. Needs a business decision, not just code. | `SELECT … FROM campaigns WHERE spent_budget > total_budget` (§6). |
| **I-DB-04** | **Medium** | **Unbounded admin lists with silent 1,000-row truncation** — `useAllSubmissions`, `useAllPayouts`, `useAllFinalSubmissions`, `useCampaigns`+`withApprovedSpend`, admin profiles list: no `.limit()`/`.range()`; PostgREST caps at 1,000 rows with no truncation signal. Fix batch did not add limits. | File:line table §3.1. |
| **I-DB-05** | **Medium** | **`update-all-views` sequential loop + per-row full-campaign recompute: ~96 clips/run ceiling, O(n²) per run.** 250 ms sleep + external fetch + RPC per clip under an 8-min guard; each refresh fires `sync_campaign_spent` (full aggregate); scoped fetch itself uncapped (1,000-row PostgREST cap, logged as if complete). | `update-all-views/index.ts:365–540` (§3.3). |
| **I-DB-06** | **Low** | **`final_submission_reviews` history is fabricable by any admin** — `Admins can manage reviews` is an `ALL` policy with only a role check; direct PostgREST insert can set arbitrary `reviewer_id`/action/earnings. Same class as H-DB-02, narrower scope. Client hook `useCreateFinalSubmissionReview` inserts review rows directly from the browser. | Policies dump §4.5; `useFinalSubmissions.ts` insert hook. |
| **I-DB-07** | **Low** | **User-provisioning TOCTOU:** `ensure_user_setup` uses `IF NOT EXISTS … THEN INSERT` for the role row (23505 under concurrent first-logins) while profile/wallet in the same function correctly use `ON CONFLICT`; `handle_new_user` has three plain INSERTs with no `ON CONFLICT`, so an auth retry fails user creation. | Function bodies §5.2. |
| **I-DB-08** | **Low** | **Money precision inconsistency:** wallets/payouts/submissions/`spent_budget` still `numeric(10,2)` while `total_budget` is `numeric(12,2)`; `locked_earnings`/`final_earnings`/`reserved_amount`/`rate_value` unconstrained `numeric`; `rate_value` has no upper bound (only `>= 0`). | §1.2. |
| **I-DB-09** | **Low** | **Missing indexes incl. an FK column with no index at all** (`final_submission_reviews.final_submission_id`), plus `final_submissions(user_id)` (Seq Scan proven by EXPLAIN), `payouts(user_id, status, created_at)`, `submissions(campaign_id, status, created_at)` / `(creator_id, created_at)`, `notifications(user_id, created_at)`, `admin_logs(created_at)`, `campaign_assignments(user_id)`, `campaign_disqualifications(payout_id)`. | §2.1 + EXPLAIN outputs. |
| **I-DB-10** | **Low** | **Dead tables `campaign_analytics`, `clipper_stats`, `referrals`:** 0 rows, referenced only in generated types, no reader/writer in code — schema cruft carrying FKs/indexes/policies. | §1.4. |
| **I-DB-11** | **Low** | **Audit-log gaps:** no `admin_logs` rows for campaign create/update/complete, brand-application decisions, assignment changes, `complete_expired_campaigns` runs, or `threshold` earnings reversals (which move real wallet money with zero audit trace). `admin_logs.admin_id` is `ON DELETE CASCADE` — deleting an admin deletes their audit rows. | §8; 12 distinct actions in 123 rows. |

### Re-verified prior findings (status at end of this workstream)

| Prior bug | Status now |
|---|---|
| B-BE-06 wallet drift / B-BE-07 stale `spent_budget` | **Fixed, holds** — 0 mismatches on 77 wallets, 0 spend diffs (§6) |
| B-BE-08 casing variants | **Fixed for new writes; 15 legacy rows + 3 live duplicate groups remain, no backfill** (§4.3) |
| B-BE-11 rejected-payout re-request | **Fixed in code + index** (code-verified; live cycle not run — BLOCKED, needs writes) |
| B-BE-10 payout_reject type / E1 partial amounts / B-BE-01 screenshots | Fixed in code; live payout-reject flow not run (BLOCKED, needs writes). E1's partial-amount support is what *enables* I-DB-01 |
| E3 empty/non-URL clip URLs | **Still open** — 5 live rows |
| E8 budget overflow | Closed for `total_budget`; residual in I-DB-08 |
| H-DB-01 service_role pending-metric mutation | **Still open** (trigger text unchanged); extended by the `final_earnings → 0` guard-precedence quirk (§5.3) |
| H-DB-02 admin-log fabrication | **Still open** (policy + shipped client hook, §4.5) |
| H-DB-03 banned submit / H-DB-04 paused-private submit / H-DB-05 assignment read | **Still open** (policy/trigger text unchanged) |
| H-DB-06 validation gaps / B-MED-01 raw constraint names | Still open (1 zero-budget, 1 empty-name campaign live) |
| H-DB-07 no migration history / old `config.toml` project_id | **Still open**; but the *content* drift sub-finding is **resolved** — 28/28 function bodies identical to repo (§7.2) |
| B-BE-02 auto-completion | Still open in the same form: gate exists, no scheduler/pg_cron (no `pg_cron` extension installed — only `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`), `complete_expired_campaigns()` is callable-only. Live: 0 campaigns active past `end_date` at query time (churn-dependent) |

---

## 13. Confirmed vs suspected vs blocked

**Confirmed (live query or function body in hand):** 18 tables + 1 view; no float money; 22 FKs + 4 un-FK'd reference columns + 1 live orphan; 17 CHECKs (13 NOT VALID); 10 catalog uniques; RLS on all tables; 26 triggers; 28 functions, 28/28 bodies identical to repo; wallet reconciliation exact on 77 wallets; Hh/cs2 over-budget; 3 duplicate social groups; 15 unnormalized social rows; unbounded admin hooks (no limits in code); EXPLAIN Seq Scans on `final_submissions(user_id)` and `payouts(user_id,status)`; `update-all-views` sequential loop + 8-min guard; dead tables (0 rows, types-only references); audit-log gaps (code search); `request-payout` accepts arbitrary positive amounts.

**Suspected (code inference, no live row):** I-DB-01's stranding (three independent blocks proven in code; the end-to-end partial→paid→re-request sequence was **not** executed — it needs real payout writes); `profiles` derived-field staleness (`approval_rate`, `total_views_generated` — no recompute trigger found, no mismatch measured); UI delete-campaign partial-failure mode; `withApprovedSpend` payload size at 10k clips (extrapolated, not measured).

**Blocked (needs a write, out of scope for this read-only workstream):** live B-BE-11 re-request cycle; live payout-reject notification flow; live partial-amount payout flow (I-DB-01 end-to-end); live concurrency test of `ensure_user_setup` (I-DB-07); live `complete_expired_campaigns` run; `update-all-views` on a real campaign (same safety block as prior audits — unscoped global run risk, now scoped but still touches real rows).

## Evidence files (this VM, not in repo)

Raw query outputs: `/tmp/uni-db/*.json` (tables, columns, indexes, FKs, CHECKs, uniques, policies, triggers, functions, sizes, EXPLAIN plans, drift/wallet/orphan censuses, `pg_stat_statements` top-25). Function bodies: `/tmp/uni-db/11_functions.json`. No secret values were read, printed, or stored.
