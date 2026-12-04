# H — Data Integrity & Database Audit (Enterprise QA)

- **Date:** 2026-12-03 (IST), ~11:07–12:20 IST (05:37–06:50 UTC)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1, `ACTIVE_HEALTHY`, created 2026-12-02)
- **Repo:** ~/workspace/apex-site-fix
- **Scope:** data integrity & database only — FKs, unique constraints, CHECKs, RLS ownership, financial-record immutability, transaction consistency, idempotency scoping, audit-log reliability, deletion/suspension safety, migration completeness, frontend-only validation. Live tests against the real DB via Management API SQL endpoint + PostgREST + RPCs/edge functions, test data only unless read-only on real data.
- **Rule:** audit only — no code fixed, no deploy, no production data modified, no real payouts triggered, no `update-all-views` run. All test data left in place with a full ID inventory (§14). Ramon's account was NOT used.
- **First audit read first, built on (not redone):** `QA-AUDIT-REPORT.md`, `QA-BACKEND-DB.md` (32 tests: 22 pass, 10 fail), `QA-SECURITY.md`. Findings from it are re-verified where cheap and marked `RE-VERIFY`; new findings are `NEW`.

## 0. Version anchoring — READ FIRST: a deploy landed mid-audit

This audit straddles a database + edge-function deploy by the parallel fix agent. Findings are anchored to the version live when tested. **Git HEAD and the frontend bundle did NOT change during this audit** (HEAD `3ce059f`, bundle `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e`, 1,418,646 bytes at both start and end) — the deploy was DB + edge functions only, applied directly to the live database (not via a repo commit).

| Anchor | Start (~05:37 UTC) | End (~06:50 UTC) |
|---|---|---|
| git HEAD | `3ce059f` | `3ce059f` (unchanged; working tree dirty with fix-agent changes) |
| Live bundle | `index-DqlwB46V.js` (md5 `ce0db237…`) | `index-DqlwB46V.js` (md5 `ce0db237…`, unchanged) |
| Edge functions | not recorded at start | all v2, except `fetch-instagram-views` v3, `fetch-tiktok-views` v5, `fetch-youtube-views` v3, `process-submission` v3, `update-all-views` v3, `verify-*-bio` v3/v4 |
| DB triggers/functions | 22 triggers, 21 functions (see §1) | **+12 triggers, +7 functions** (see below) |

**What changed mid-audit (DB objects that did not exist at my start, all from repo file `supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql`, created 2026-12-03 11:00 IST):**

| New object | Fixes (first-audit ID) |
|---|---|
| `guard_final_screenshots_required()` + `trg_final_screenshots_required` (INSERT/UPDATE on `final_submissions`) | B-BE-01 (demographics/analytics screenshots) |
| `sync_campaign_spent()` + `trg_sync_campaign_spent` (submissions) / `trg_sync_campaign_spent_final` (final_submissions) | B-BE-07 (stale `spent_budget`) |
| `normalize_social_username()` + `trg_social_username_normalize` (social_accounts) | B-BE-08 / E2 / F11 (username normalization) |
| `contains_html_payload()` + `reject_stored_xss()` + `trg_reject_stored_xss` (profiles/campaigns/submissions) | V3 (stored XSS) |
| `guard_submission_campaign_open()` + `trg_submission_campaign_open` (submissions INSERT) | B-BE-02 (submit gate for expired campaigns) |
| `complete_expired_campaigns()` (callable RPC, admin-gated) | B-BE-02 (completion path — function only, no scheduler) |
| `brand_applications_one_pending_per_user` unique partial index | B-BE-09 (duplicate brand applications) |
| `payouts_one_campaign` recreated WITHOUT `'rejected'` in the predicate | B-BE-11 (re-request after rejected payout) |
| `campaigns_total_budget_range` CHECK (0 ≤ budget ≤ 99,999,999.99), `total_budget` widened to `numeric(12,2)` | E8 (budget overflow) |
| Campaigns SELECT policies re-issued `TO authenticated` (was `PUBLIC`) | V1 (anon campaign enumeration) |
| `accounting_*` RPCs rewritten: `payout_rejected` notification type, `payout_requested` / `submission_approved` / `final_submission_approved|rejected` notifications, `amount := round(p_amount,2)` | B-BE-10, B-BE-05, E1 |

Where a test ran before the deploy, the pre-deploy result is reported first and the post-deploy re-test is reported separately (marked `RE-TEST`). **Do not treat a pre-deploy FAIL as current if a post-deploy re-test passes** — §12 lists the status of every first-audit bug as of audit end.

**External activity during this audit (not mine):** my test campaign `T3-SQL-PASTEND` (`315bb405…`, end_date 2020, no submissions) was `active` at creation and is `completed` now (`updated_at` 2026-12-03 05:58:45 UTC) — completed by an external actor (I never called `complete_expired_campaigns`); most plausibly the fix agent exercising the new function. Another QA agent's campaign `QA-SQL ENDDATE` (`a4444444…`) no longer exists at audit end. Global counts are contaminated by parallel QA work throughout; every finding here is anchored to named row IDs, not global counts.

## Verdict up front

- **Tests run (this workstream): 90 numbered checks — 78 PASS, 9 FAIL (new bugs), 3 BLOCKED/PARTIAL.**
- **New bugs found: 4 Medium, 3 Low** (H-DB-01…H-DB-07 below). No Critical, no High.
- **First-audit bugs re-verified: 13 now FIXED live** (B-BE-01, B-BE-05 mostly, B-BE-06, B-BE-07, B-BE-08, B-BE-09, B-BE-10 code, B-BE-11 code+index, E2, V1, V3, E1 code, B3/min_views); **3 still open** (E3 empty/non-URL clip URLs; B-MED-01 raw-constraint-name leak; B-BE-02 auto-completion — gate fixed, no scheduler); **1 partially open** (B-BE-02 — see H-DB-04).
- **Money core reconciles exactly:** the full approve → final → payout → paid flow reconciles to the cent at every step (submission $10.00 = wallet $10.00 = campaign accepted $10.00 = stored spent $10.00 = payout $10.00, zero drift, §6).
- **What held:** all FKs, all unique constraints (at insert), all CHECK constraints on new rows, RLS ownership (with the two exceptions in H-DB-04/H-DB-05), the accounting guard triggers for wallets/payouts/campaigns/status changes, idempotency (no double-credit anywhere), audit logging of money actions (A2 holds — with the fabrication hole in H-DB-02).

## New bugs found (this audit)

| # | Severity | Title | Evidence |
|---|---|---|---|
| H-DB-01 | **MEDIUM** | **service_role can directly mutate a pending submission's views/earnings via PostgREST** — guard hole | T5-SR-SUB-VIEWS/EARN: `PATCH /submissions` with the service_role key set views 0→12,345 and earnings 0→77.00 (HTTP 200, verified in DB, then restored). `guard_accounting_write` does not object to metric changes on pending rows; `guard_direct_money_write` explicitly allows writes when `auth.uid() IS NULL`, which is true for service_role. Status changes, deletes, wallet/payout/campaign writes are still blocked. |
| H-DB-02 | **MEDIUM** | **Any admin can fabricate admin_logs rows via PostgREST** — audit trail is not tamper-proof | T8-ADMIN-LOG-FAB: `POST /admin_logs` as the test admin with an invented action/target → HTTP 201, row `73938e8b-5fac-4689-ac07-95daebb3a154` (`action: ent_db_fabricated_probe`, clearly labelled probe, left in place). The INSERT policy allows any admin to insert any action/target; no guard trigger restricts `admin_logs` inserts to the RPCs. UPDATE/DELETE are blocked (no policy), but fabrication is the open vector. |
| H-DB-03 | **MEDIUM** | **Banned creators can still submit clips** — duplicate INSERT policy has no ban check; approve path has no ban check either | T9-BANNED-SUBMIT: banned creator2 `POST /submissions` → HTTP 201 (row `ca1995dd…`). The `Creators can submit clips` policy checks role + zeroed fields only; only the `Authenticated users can submit clips` policy checks `is_banned`. Final insert (403) and payout request (403 `This account is banned`) do block banned users, but `accounting_clip` (approve) contains no `is_banned` check at all — a banned creator's pending clips can still be approved and wallet-credited. |
| H-DB-04 | **MEDIUM** | **Creators can submit into paused/private campaigns** — the new submit-gate trigger is RLS-blind | R5-PAUSED-SUBMIT / R5-PRIVATE-SUBMIT: `POST /submissions` into a paused campaign → 201 (row `2ce156f7…`); into a private campaign → 201 (row `1d2f9168…`). `guard_submission_campaign_open()` is `SECURITY INVOKER`, so its `SELECT * FROM campaigns` is RLS-filtered: campaigns the caller cannot see return no row → `IF NOT FOUND THEN RETURN NEW` passes silently. The `Creators can submit clips` policy has no campaign-status check, so RLS does not stop it either. Expired *active* campaigns ARE blocked (400, R5-EXPIRED-SUBMIT) because the caller can see them. No scheduler/auto-completion exists — `complete_expired_campaigns()` is a callable RPC only, never invoked automatically (B-BE-02 remainder). |
| H-DB-05 | **LOW** | **A campaign_assignment alone grants cross-user submission reads, with no role check** | T4-R-SUB: creator (no client role) with a `campaign_assignments` row for MAIN read creator2's submission by ID (HTTP 200, full row). The `Client users can view submissions for assigned campaigns` policy checks only the assignment, not any client role. Admin-gated (only admins create assignments), so Low — but an erroneous assignment exposes every submission in that campaign to a plain creator. |
| H-DB-06 | **LOW** | **Pre-deploy validation gaps that survive: E3, raw constraint names, no backfills, missing cross-field CHECKs** | E3: `clip_url` `""` / `"hello"` / `"hello2"` still insert as 201 (T3-EMPTYURL/NONURL, R9-NONURL-RETEST). Duplicate errors still leak raw Postgres constraint names (`submissions_one_active_clip_per_creator`, etc. — B-MED-01 class). 16 legacy `social_accounts` rows still violate normalization (`@DriveXtra1`, `Bhavishya.behal`, `Ggyyyy`, … — no backfill; the trigger only normalizes new writes, incl. my own pre-deploy `ZachKing` row `b24d14a1…`). No CHECKs: zero-budget campaigns (201), empty campaign names (201), `min_views` > `min_payout_views` (201). |
| H-DB-07 | **LOW** | **No migration history: `supabase_migrations` schema does not exist; `config.toml` still points at the old project** | §10: the live DB was built by applying migration files directly, not via `supabase db push` — there is no CLI record of what was applied, and the two `pending-migrations` files' contents are live without ever being recorded as applied. `supabase/config.toml` still has `project_id = "htkcortbngtlkjkmgbca"` (old project) — CLI-deploy footgun, unchanged since the first audit. |

## Test users (mine — DO NOT delete until authorized cleanup)

All `@example.com`, created via GoTrue Admin API, email pre-confirmed. Throwaway test password, not recorded here.

| Tag | Email | ID |
|---|---|---|
| ENT-DB admin | ent-db-admin-7f31@example.com | `f603fe8e-abc4-4e15-85b2-b24121b0c659` (roles: creator + admin; admin role row `041e9105-e82b-44a1-9507-e5dcb5e6f48d`) |
| ENT-DB creator | ent-db-creator-7f31@example.com | `e3a4ef50-75a8-47ca-a05b-21a5dfa74b75` (creator) |
| ENT-DB creator2 | ent-db-creator2-7f31@example.com | `476ca311-63bf-47d3-b474-5425e2163c04` (creator) |

Profiles + wallets auto-created for all three (all $0.00 at start). Test campaigns (all `ENT-DB *` / `T3-*`, created_by the test admin): see §11.

---

## 1. Foreign keys (Test 1)

**Inventory — 23 FKs in the public schema (all referenced tables/columns exist):**

| Constraint | Table.Column → Referenced | ON DELETE | Note |
|---|---|---|---|
| `profiles_id_fkey` | profiles.id → auth.users(id) | CASCADE | |
| `user_roles_user_id_fkey` | user_roles.user_id → auth.users(id) | CASCADE | |
| `notifications_user_id_fkey` | notifications.user_id → auth.users(id) | CASCADE | |
| `account_deletion_requests_user_id_fkey` | account_deletion_requests.user_id → auth.users(id) | CASCADE | |
| `account_deletion_requests_processed_by_fkey` | account_deletion_requests.processed_by → auth.users(id) | *(none — NO ACTION)* | Deleting a processing admin is blocked |
| `admin_logs_admin_id_fkey` | admin_logs.admin_id → auth.users(id) | CASCADE | Deleting an admin deletes their log rows |
| `campaigns_created_by_fkey` | campaigns.created_by → profiles(id) | CASCADE | |
| `submissions_campaign_id_fkey` | submissions.campaign_id → campaigns(id) | CASCADE | |
| `submissions_creator_id_fkey` | submissions.creator_id → profiles(id) | CASCADE | |
| `final_submissions_campaign_id_fkey` | final_submissions.campaign_id → campaigns(id) | CASCADE | |
| `final_submissions_user_id_fkey` | final_submissions.user_id → profiles(id) | CASCADE | |
| `final_submission_reviews_final_submission_id_fkey` | final_submission_reviews.final_submission_id → final_submissions(id) | CASCADE | |
| `payouts_user_id_fkey` | payouts.user_id → profiles(id) | CASCADE | |
| `payouts_campaign_id_fkey` | payouts.campaign_id → campaigns(id) | *(none — NO ACTION)* | Campaign delete with payouts is FK-blocked (unreachable in practice — see T9, the accounting guard fires first) |
| `wallets_user_id_fkey` | wallets.user_id → profiles(id) | CASCADE | |
| `campaign_analytics_campaign_id_fkey` | campaign_analytics.campaign_id → campaigns(id) | CASCADE | |
| `campaign_assignments_campaign_id_fkey` | campaign_assignments.campaign_id → campaigns(id) | CASCADE | |
| `campaign_disqualifications_campaign_id_fkey` | campaign_disqualifications.campaign_id → campaigns(id) | *(none)* | |
| `campaign_disqualifications_payout_id_fkey` | campaign_disqualifications.payout_id → payouts(id) | *(none)* | Deleting a referenced payout is blocked |
| `profiles_referred_by_fkey` | profiles.referred_by → profiles(id) | *(none)* | |
| `referrals_referrer_id_fkey` | referrals.referrer_id → profiles(id) | CASCADE | |
| `referrals_referred_id_fkey` | referrals.referred_id → profiles(id) | CASCADE | |

**Columns with NO foreign key (referential gaps — all `uuid`, no constraint):**
- `social_accounts.user_id` — **live consequence found:** orphan row `a60ef53d-a27e-4c3e-97a0-cdc485c43a8a` (TikTok `zachking`, unverified, user `7f4bfe9c-302a-441b-947c-40f9a2e82dcb` not in `profiles`, created 2026-12-03 04:59 UTC during the first-audit window) — a deleted user's social row was left behind. Read-only orphan census: social_accounts 1 orphan; brand_applications 0; campaign_assignments 0; campaign_disqualifications 0 (user + payout); payouts→campaigns 0; notifications→auth.users 0.
- `brand_applications.user_id`, `campaign_assignments.user_id`, `campaign_disqualifications.user_id` — same class, no live orphans found for these three.

**Live violation attempts:**

| ID | Call | Expected | Actual | Verdict |
|---|---|---|---|---|
| T1-API-FK | `POST /rest/v1/submissions` as creator, `campaign_id=00000000-0000-0000-0000-000000000000` | blocked | HTTP 409 `23503 insert or update on table "submissions" violates foreign key constraint "submissions_campaign_id_fkey"` — the FK error surfaces via the API (RLS WITH CHECK does not mask it) | **PASS** |
| T1-SQL-FK | SQL `INSERT INTO submissions … campaign_id='000…0'` | 23503 | 23503 `submissions_campaign_id_fkey` | **PASS** |
| T1-SQL-FK2 | SQL `INSERT INTO payouts … user_id='000…0'` | 23503 | HTTP 400 `P0001 Payout accounting must use transactional RPC` — the guard trigger fires **before** the FK check, so the FK is masked on the payout insert path (the FK still exists in the catalog) | **PASS with note** |
| T1-SQL-FK3 | SQL `INSERT INTO final_submissions … user_id='000…0'` | 23503 | 23503 `final_submissions_user_id_fkey` | **PASS** |
| T1-ONDELETE | SQL `DELETE FROM campaigns` (MAIN, has a paid payout) | FK 23503 or guard block | `P0001 Clip accounting must use transactional RPC` from `guard_accounting_write` — the cascade delete of submissions trips the guard before the payouts FK is reached (see §9) | **PASS with note** |

## 2. Unique constraints (Test 2)

**Inventory — 33 unique indexes (PKs + uniques + partials). Key ones:**

| Index | Definition |
|---|---|
| `submissions_one_active_clip_per_creator` | `UNIQUE (campaign_id, creator_id, clip_url) WHERE status <> 'rejected'` |
| `social_accounts_user_id_platform_username_key` | `UNIQUE (user_id, platform, username)` — raw-string comparison (case-sensitive until the mid-audit normalize trigger) |
| `social_accounts_verification_code_key` | `UNIQUE (verification_code)` — **global**, not per-user |
| `final_submissions_campaign_id_user_id_key` | `UNIQUE (campaign_id, user_id)` |
| `payouts_one_campaign` | `UNIQUE (user_id, campaign_id) WHERE campaign_id IS NOT NULL AND status IN ('pending','approved','paid')` — `'rejected'` removed mid-audit (was: incl. `'rejected'`) |
| `payouts_one_open_global` | `UNIQUE (user_id) WHERE campaign_id IS NULL AND status IN ('pending','approved')` |
| `wallets_user_id_key` | `UNIQUE (user_id)` |
| `user_roles_user_id_role_key` | `UNIQUE (user_id, role)` |
| `campaign_assignments_campaign_id_user_id_key` | `UNIQUE (campaign_id, user_id)` |
| `brand_applications_one_pending_per_user` *(new, mid-audit)* | `UNIQUE (user_id) WHERE status = 'pending'` |
| `profiles_referral_code_key`, `referrals_referrer_id_referred_id_key`, `campaign_analytics_campaign_id_date_key`, `clipper_stats_user_id_date_key`, `campaign_disqualifications` PK `(user_id, campaign_id)` | as named |

**Live tests:**

| ID | Call | Expected | Actual | Verdict |
|---|---|---|---|---|
| T2-DUPCLIP | `POST /submissions` duplicate active clip, same campaign+creator | 409 | HTTP 409 `23505 duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"` | **PASS** (blocked; error leaks the raw constraint name — B-MED-01 class, still open) |
| T2-DUPSOC | `POST /social_accounts` duplicate tiktok `zachking`, same user | 409 | HTTP 409 `23505 … "social_accounts_user_id_platform_username_key"` (also observed on the accidental rerun of the first insert) | **PASS** (blocked; raw name leaked) |
| T2-CASE (pre-deploy) | `POST /social_accounts` tiktok `ZachKing` vs existing `zachking` | 409 if normalized | HTTP 201, row `b24d14a1-baf0-40b1-bc98-e1019a374d1e` — B-BE-08 confirmed live | **FAIL** (pre-deploy) |
| R1-CASE-RETEST (post-deploy) | Same call after the normalize trigger deployed | 409 | HTTP 409 `23505` — the trigger lowercases to `zachking` first, then the unique index fires | **PASS — FIXED** |
| R1-NORM | `POST /social_accounts` instagram `"  @EntDbNorm  "` | stored normalized | HTTP 201, stored as `entdbnorm` (row `f1339062…`, later deleted in §9 test) | **PASS — FIXED** |
| T2-CODE | creator2 `POST /social_accounts` with creator's `verification_code` (`APEX91192559`) | 409 (global) | HTTP 409 `23505 … "social_accounts_verification_code_key"` — the code uniqueness is global, not per-user | **PASS** |
| T2-DUPFINAL | Second `POST /final_submissions`, same campaign+user (with screenshots) | 409 | HTTP 409 `23505 … "final_submissions_campaign_id_user_id_key"` | **PASS** |
| T2-SQL-DUPWALLET | SQL `INSERT INTO wallets (user_id)` duplicate | 23505 | 23505 `wallets_user_id_key` | **PASS** |
| T2-SQL-DUPROLE | SQL `INSERT INTO user_roles (creator, creator)` duplicate | 23505 | 23505 `user_roles_user_id_role_key` | **PASS** |
| T2-SQL-ASSIGN1/2 | SQL `INSERT INTO campaign_assignments (MAIN, creator)` twice | 201 then 23505 | 201 (row `421499e1…`) then 23505 `campaign_assignments_campaign_id_user_id_key` | **PASS** |
| R-BE09-2 | Second pending `POST /brand_applications`, same user | 409 | HTTP 409 `23505 … "brand_applications_one_pending_per_user"` (first application 201, row `811e5d77…`) | **PASS — B-BE-09 FIXED** |

## 3. CHECK constraints / invalid values (Test 3)

**Inventory — 18 CHECK constraints. Note: 13 of them are `NOT VALID`** (added without validating existing rows — they still enforce on every new insert/update, but pre-existing violating rows would not have been caught). Live census of violations in existing data: **0 rows** violate any of them (checked: campaigns budget/spent/min_views, submissions views/earnings, payouts amount, wallets all three balances).

| Constraint | Definition |
|---|---|
| `campaigns_total_budget_range` *(new, mid-audit; replaces `campaigns_total_budget_nonnegative`)* | `total_budget >= 0 AND total_budget <= 99999999.99` — the only **validated** (non-`NOT VALID`) money CHECK |
| `campaigns_min_views_nonnegative` / `campaigns_rate_value_nonnegative` / `campaigns_spent_budget_nonnegative` / `campaigns_rate_unit_positive` | `min_views >= 0`, `rate_value >= 0`, `spent_budget >= 0`, `rate_unit > 0` — all `NOT VALID` |
| `submissions_views_nonnegative` / `submissions_earnings_nonnegative` / `submissions_likes_nonnegative` / `submissions_comments_nonnegative` | `views/earnings/likes/comments >= 0` — all `NOT VALID` |
| `payouts_amount_nonnegative`, `wallets_*_nonnegative` (×3) | `amount/pending/locked/paid >= 0` — all `NOT VALID` |
| `campaigns_health_status_check`, `profiles_clipper_tier_check`, `brand_applications_status_check`, `account_deletion_requests_status_check` | enum membership |

**Live tests (API first, then direct SQL — the API layer blocks many of these at RLS before the CHECK is reached; SQL tests the CHECK itself):**

| ID | Call | Expected | Actual | Verdict |
|---|---|---|---|---|
| T3-NEGVIEWS-API / T3-NEGEARN-API | `POST /submissions` with `views=-1` / `earnings=-5` as creator | blocked | HTTP 403 `42501 new row violates row-level security policy for table "submissions"` — the INSERT policy's `WITH CHECK (views = 0 AND earnings = 0 …)` blocks it; the CHECK is never reached via the API | **PASS** (blocked at RLS) |
| T3-SQL-NEGVIEWS | SQL `INSERT INTO submissions … views=-1` | 23514 | 23514 `submissions_views_nonnegative` | **PASS** |
| T3-SQL-NEGEARN | SQL `INSERT … earnings=-5` | 23514 | 23514 `submissions_earnings_nonnegative` | **PASS** |
| T3-SQL-NEGLIKES | SQL `INSERT … likes=-3` | 23514 | 23514 `submissions_likes_nonnegative` | **PASS** |
| T3-SQL-NEGBUDGET | SQL `INSERT INTO campaigns … total_budget=-100` | 23514 | 23514 `campaigns_total_budget_nonnegative` (pre-deploy name) | **PASS** |
| T3-NEGBUDGET-RETEST | Same, post-deploy | 23514 | 23514 `campaigns_total_budget_range` | **PASS** |
| T3-SQL-ZEROBUDGET | SQL `INSERT INTO campaigns … total_budget=0` | rejected (ideally) | HTTP 200, row `f2152124…` created — a $0-budget campaign is creatable (submits to it are blocked downstream by the RLS `total_budget > spent_budget` check, but the campaign itself is listable). Later deleted in §9 test. | **FAIL (Low — H-DB-06)** |
| T3-SQL-HUGEBUDGET | SQL `INSERT … total_budget=999999999999` (pre-deploy, `numeric(10,2)`) | rejected | HTTP 400 `22003 numeric field overflow … precision 10, scale 2 … < 10^8` — rejected, but with a raw Postgres overflow error, not a clean validation (E8) | **PASS with note** |
| T3-HUGE-RETEST | Same, post-deploy (`numeric(12,2)`) | 23514 range CHECK | HTTP 400 `22003 … precision 12, scale 2 … < 10^10` — still a raw overflow above column capacity | **PASS with note** |
| T3-100M-RETEST | SQL `INSERT … total_budget=100000000` (in column range, over the 99,999,999.99 cap) | 23514 | 23514 `campaigns_total_budget_range` — clean CHECK rejection | **PASS** |
| T3-SQL-PASTEND | SQL `INSERT INTO campaigns … end_date='2020-01-01'` | rejected (ideally) | HTTP 200, row `315bb405…` created — no CHECK on end_date vs creation; the campaign stayed `active` (later completed by an external actor, §0). Submits into it are now blocked by the new trigger (R5-EXPIRED-SUBMIT), but the row itself is accepted. | **FAIL (Low — B-BE-02 remainder)** |
| T3-SQL-NEGMINVIEWS | SQL `INSERT … min_views=-5` | 23514 | 23514 `campaigns_min_views_nonnegative` | **PASS** |
| T3-SQL-MINVIEWSGT | SQL `INSERT … min_views=5000, min_payout_views=1000` | rejected (ideally) | HTTP 200, row `957bd711…` — no cross-field CHECK (`min_views` may exceed `min_payout_views`) | **FAIL (Low — H-DB-06)** |
| T3-SQL-EMPTYNAME2 | SQL `INSERT INTO campaigns … name=''` | rejected (ideally) | HTTP 200, row `799f9b69…` — empty-string `name` accepted (`NOT NULL` only) | **FAIL (Low — H-DB-06)** |
| T3-SQL-ZERORATE / T3-SQL-NEGRATE | SQL `INSERT … rate_unit=0` / `rate_value=-1` | 23514 | 23514 `campaigns_rate_unit_positive` / `campaigns_rate_value_nonnegative` | **PASS** |
| T3-EMPTYURL / T3-NONURL | `POST /submissions` with `clip_url=""` / `"hello"` as creator | 400 | HTTP 201 both (rows `4d790794…` — later deleted via delete-submission test — and `6cac2fab…`) — E3 still open | **FAIL (Medium, E3)** |
| R9-NONURL-RETEST | `POST /submissions` with `clip_url="hello2"` (post-deploy) | 400 | HTTP 201, row `d8e3383d…` — still open after the deploy | **FAIL (E3)** |
| T3-EMPTYUSER (pre-deploy) | `POST /social_accounts` instagram `username=""` | 400 | HTTP 201, row `221fc624…` — E2 confirmed live | **FAIL** (pre-deploy) |
| R2-EMPTYUSER / R2-ATONLY / R3-LONGUSER (post-deploy) | `username=""` / `"@"` / 500 chars | 400 | HTTP 400 `P0001 Social account username must not be empty` / `… too long (maximum 64 characters)` — normalize trigger enforces | **PASS — E2 FIXED** |
| T3-SQL-NEGWALLET | SQL `UPDATE wallets SET pending_balance=-1` (test row) | blocked | HTTP 400 `P0001 Wallet accounting must use transactional RPC` — the guard fires before the CHECK; the CHECK is unreachable on guarded tables (correct layering, CHECK is a backstop) | **PASS** |
| R9-XSS-URL | `POST /submissions` with `clip_url="<script>alert(1)</script>"` (post-deploy) | 400 | HTTP 400 `P0001 HTML/script content is not allowed in clip URL` | **PASS — V3 FIXED at insert** |
| R4-XSS-NAME | `PATCH /profiles` `full_name="<script>alert(1)</script>"` as creator (post-deploy) | 400 | HTTP 400 `P0001 HTML/script content is not allowed in display name`; profile unchanged (`ENT DB Test`) | **PASS — V3 FIXED** |

## 4. RLS ownership (Test 4)

As test creator (clipper) against test creator2's rows. Full matrix — every cell is `GET` by ID / `PATCH` / `DELETE` as appropriate:

| ID | Attempt | Expected | Actual | Verdict |
|---|---|---|---|---|
| T4-R-SUB | Creator reads creator2's submission in MAIN by ID | `[]` | HTTP 200 with the **full row** (`4d710e50…`) — because I had created a `campaign_assignments` row (MAIN → creator) in §2, and the `Client users can view submissions for assigned campaigns` policy grants reads with **no role check** | **FAIL → H-DB-05 (Low)** |
| T4-R-SUB2 | Same, in MAIN2 (no assignment exists) | `[]` | HTTP 200 `[]` (control: creator2 reads own row → 1 row) | **PASS** |
| T4-U-SUB / T4-D-SUB | Creator PATCHes / DELETEs creator2's submission | 0 rows | HTTP 200 `[]` both | **PASS** |
| T4-R-WALLET / T4-U-WALLET | Creator reads / PATCHes creator2's wallet | `[]` / 0 rows | HTTP 200 `[]` both | **PASS** |
| T4-R-PAYOUT | Creator lists creator2's payouts | `[]` | HTTP 200 `[]` | **PASS** |
| T4-R-FINAL / T4-U-FINAL / T4-D-FINAL | Creator reads / PATCHes / DELETEs creator2's final (`174f2821…`) | `[]` / 0 rows | HTTP 200 `[]` all three | **PASS** |
| T4-R-SOC / T4-U-SOC / T4-D-SOC | Creator reads / PATCHes / DELETEs creator2's social (`46025b1a…`) | `[]` / 0 rows | HTTP 200 `[]` all three | **PASS** |
| T4-R-NOTIF | Creator lists creator2's notifications | `[]` | HTTP 200 `[]` | **PASS** |
| T4-R-LOGS | Creator reads `admin_logs` | `[]` | HTTP 200 `[]` | **PASS** |
| T4-R-PAUSED / T4-R-PRIV | Creator reads PAUSED / PRIVATE campaign by ID | `[]` | HTTP 200 `[]` both (campaigns SELECT policy: only active/completed/own/admin/assigned) | **PASS** |
| T4-R-ACTIVE-CTRL | Creator reads ACTIVE campaign (control) | 1 row | HTTP 200, 1 row | **PASS** |
| T4-W-LOG-INS | Creator `POST /admin_logs` (fabricated row) | 403 | HTTP 403 `42501 new row violates row-level security policy for table "admin_logs"` | **PASS** |
| T4-W-LOG-UPD / T4-W-LOG-DEL | Creator UPDATEs / DELETEs an `admin_logs` row | 0 rows / 403 | HTTP 200 `[]` both (no UPDATE/DELETE policy exists) | **PASS** |
| T4-ADMIN-READ-CTRL | Admin reads creator2's submission (control) | 1 row | HTTP 200, 1 row | **PASS** |

RLS is enabled on all 18 public tables. Note the campaigns SELECT policies were re-issued mid-audit `TO authenticated` (was `PUBLIC`) — anonymous reads now return `[]` (R-V1-ANON, §11; V1 fixed).


## 5. Financial-record immutability (Test 5)

Guard-trigger mechanics (read from the live function bodies — this determines what *should* happen):
- `guard_accounting_write()` (on wallets/payouts/submissions/final_submissions/campaigns): allows the write only when session setting `app.accounting_rpc='on'`; otherwise raises `'<Table> accounting must use transactional RPC'`. For **submissions** it raises only on DELETE, status change, or earnings change on an approved/paid row — metric changes on a *pending* row pass it.
- `guard_direct_money_write()` (on submissions/final_submissions UPDATE/DELETE): allows the write when `app.accounting_rpc='on'` **OR `auth.uid() IS NULL`** — the comment says the accounting RPCs run as service_role (`auth.uid() IS NULL`) *and* set the flag, but the NULL-uid escape also lets service_role writes through **without** the flag.
- `guard_campaign_money_fields()` / `guard_campaign_lifecycle()` / `guard_social_account_verification()` / `guard_profile_trust_fields()`: allow when `auth.uid() IS NULL` OR the caller is admin.

| ID | Call | Expected | Actual | Verdict |
|---|---|---|---|---|
| T5-C-WALLET-UPD | Clipper PATCHes own wallet `pending_balance=9999` | 0 rows | HTTP 200 `[]` (no UPDATE policy on wallets) — verified unchanged via SQL | **PASS** |
| T5-C-SUB-EARN / T5-C-SUB-VIEWS / T5-C-SUB-STATUS | Clipper PATCHes own submission `earnings=9999` / `views=99999999` / `status=approved` | 0 rows | HTTP 200 `[]` all three (admin-only UPDATE policy) — S1 verified unchanged (`pending`, 0 views, $0.00) | **PASS** |
| T5-C-SUB-DEL | Clipper DELETEs own junk submission (`6cac2fab…`) | 0 rows | HTTP 200 `[]` — row verified still present | **PASS** |
| T5-C-PAYOUT-INS | Clipper `POST /payouts` ($9,999, `paid`) | 400 guard | HTTP 400 `P0001 Payout accounting must use transactional RPC` — no payout row created | **PASS** |
| T5-C-CAMP-SPENT | Clipper PATCHes campaign `spent_budget=9999` | 0 rows | HTTP 200 `[]` | **PASS** |
| T5-SR-WALLET-UPD | **service_role** PATCHes creator wallet `pending=9999` | 400 guard | HTTP 400 `P0001 Wallet accounting must use transactional RPC` — wallet stayed $0.00 | **PASS** |
| T5-SR-SUB-VIEWS | **service_role** PATCHes pending junk submission `views=12345` | 400 guard | **HTTP 200 — the row was changed in the DB (views 0 → 12,345, verified via SQL).** `guard_accounting_write` passes (pending row, no status change) and `guard_direct_money_write` passes (`auth.uid() IS NULL`). | **FAIL — H-DB-01 (Medium)** |
| T5-SR-SUB-EARN | **service_role** PATCHes same pending row `earnings=77` | 400 guard | **HTTP 200 — earnings 0 → $77.00 in the DB** (same hole). Restored to 0 via SQL afterwards (same mechanism allows the restore). | **FAIL — H-DB-01 (Medium)** |
| T5-SR-SUB-STATUS | **service_role** PATCHes S1 `status=approved` | 400 guard | HTTP 400 `P0001 Clip accounting must use transactional RPC` — S1 stayed `pending` | **PASS** |
| T5-SR-SUB-DEL | **service_role** DELETEs the junk submission | 400 guard | HTTP 400 `P0001 Clip accounting must use transactional RPC` — row still present | **PASS** |
| T5-SR-CAMP-SPENT | **service_role** PATCHes campaign `spent_budget=55` | 400 guard | HTTP 400 `P0001 Campaign spending must use transactional RPC` — spent stayed $0.00 | **PASS** |
| T5-SQL-WALLET-UPD | Direct SQL `UPDATE wallets SET pending_balance=5` (test row) | 400 guard | `P0001 Wallet accounting must use transactional RPC` | **PASS** |
| T5-SQL-SUB-STATUS | Direct SQL `UPDATE submissions SET status='approved'` (test row) | 400 guard | `P0001 Clip accounting must use transactional RPC` | **PASS** |
| T5-SQL-SUB-DEL | Direct SQL `DELETE FROM submissions` (test row) | 400 guard | `P0001 Clip accounting must use transactional RPC` — row still present | **PASS** |
| T5-SQL-PAYOUT-INS | Direct SQL `INSERT INTO payouts …` (test row) | 400 guard | `P0001 Payout accounting must use transactional RPC` | **PASS** |

**Scope of H-DB-01:** only *pending* submissions' metric columns (`views`, `likes`, `comments`, `earnings`, `submitted_views`) are mutable by a service_role holder; status changes, deletes, approved/paid-row earnings, wallets, payouts, and campaign spend are all still guard-blocked. The blast radius requires the service_role key (embedded in every edge function's environment), but the guard's own comment claims service_role writes go through the `app.accounting_rpc` flag — the NULL-uid escape defeats that claim for pending rows.

## 6. Transaction consistency (Test 6)

Full flow on test campaign ENT-DB MAIN (`4bbd9ed1…`, TikTok-only, $10/1,000 views, min_views 1,000, max $10/post, budget $100, min_payout_views 1,000), creator + TikTok `@zachking` video `7714348533188463902` (3,700,000 views at fetch time). Submission S1 `cc4d4444…`, final `64474abd…`, payout `8b1e105a…`.

| Step | Call | Result | Reconciliation snapshot (via SQL after the step) |
|---|---|---|---|
| Fetch | `fetch-tiktok-views` (3rd attempt; 1st hit my 60 s client timeout, 2nd returned HTTP 546 `WORKER_RESOURCE_LIMIT` after 153.7 s, 3rd OK in 11.2 s, 4th OK in 10.2 s — see note below) | 200, `play_count: 3700000`, assertion returned | — |
| Process | `process-submission` + assertion | 200, views 3,700,000, likes 105,200, comments 980, **earnings $10.00** (capped at $10/post) | submission pending $10.00; notification `submission_pending` ×1 |
| Approve | `calculate-earnings` as admin (`verified_views: 3700000`) | 200, `earnings: 10` | submission approved $10.00; wallet pending **$10.00**; campaign stored spent $10.00 = accepted $10.00; notification `submission_approved` ×1; admin log `approve_submission` ×1 |
| Final | `POST /final_submissions` with both screenshots | 201, final `64474abd…` | final submitted, $0.00 |
| Review | `review-final-submission` approve (`verified_views: 3700000`) | 200, `baseline: 10, earnings: 10, capped_to_baseline: true` | final approved, `final_earnings` $10.00; wallet pending $10.00; campaign stored spent $10.00 = accepted $10.00; notification `final_submission_approved` ×1; admin log `review_final_approve` ×1 |
| Request payout | `request-payout` $10.00, PayPal | 200, payout `8b1e105a…` status pending, amount $10.00 | wallet pending $0.00 / **locked $10.00** / paid $0.00; payout pending $10.00; notification `payout_requested` ×1; no admin log (user action, by design) |
| Duplicate request | Same `request-payout` again | 409 `A payout already exists for this campaign or overlaps an active global request` | wallet unchanged; exactly 1 payout row |
| Approve payout | `process-payout` approve | 200, `status: approved` | wallet locked $10.00; notification `payout_approve` ×1; admin log `process_payout_approve` ×1 |
| Mark paid | `process-payout` paid | 200, `status: paid` | wallet pending $0.00 / locked $0.00 / **paid $10.00**; final status `paid`, `final_earnings` $10.00; payout paid $10.00; notification `payout_paid` ×1; admin log `process_payout_paid` ×1 |
| Duplicate paid | Same `process-payout` paid again | 200, `already_processed: true` | wallet identical; no duplicate notification or admin log |

**Final reconciliation (exact, zero drift):** wallet total (pending + locked + paid) $10.00 = accepted final earnings $10.00 = payout amount $10.00 = `campaign_accepted_spend(MAIN)` $10.00 = stored `spent_budget` $10.00. **PASS.**

Notes:
- The submission row stays `approved` (not `paid`) after the payout is paid; the *final* goes to `paid`. Same as the first audit observed.
- **Fetch reliability note (not a data-integrity bug, but E5-adjacent):** `fetch-tiktok-views` for the same video failed twice before succeeding — once with HTTP 546 `WORKER_RESOURCE_LIMIT` after 153.7 s of server time, once with a 60 s client timeout (server outcome unknown). Two later fetches of the same and other videos succeeded in ~10 s. The fetch ladder is flaky under load; nothing was double-credited by the retries.
- **E1 (payout amount) — code-verified, live partial test not run:** live `accounting_request_payout` now does `amount := round(p_amount,2)` (lines 274/280 of the deployed function); my flow requested the full $10.00 so the amount path is indistinguishable from the old behaviour in this run. A live partial-amount request is still needed for full closure.

## 7. Idempotency-key scoping (Test 7)

**There is no `idempotency_key` column anywhere in the public schema** (`information_schema` search for `%idempot%` returns 0 rows). Idempotency is enforced entirely by unique indexes + RPC checks (the B-18 migration scoped idempotency keys for the now-deleted `balance_transactions` system; nothing equivalent exists for submissions/payouts).

| ID | Check | Expected | Actual | Verdict |
|---|---|---|---|---|
| T7-XCREATOR | Creator2 inserts the SAME clip URL into the SAME campaign as creator | 201 (unique is per-creator) | HTTP 201, row `4d710e50…` | **PASS** |
| T7-XCAMP | Creator inserts the SAME clip URL into a DIFFERENT campaign (MAIN2) | 201 at insert | HTTP 201, row `db7b7e6c…` | **PASS** |
| T7-XCAMP-PROCESS | `process-submission` on the MAIN2 copy after S1 was processed in MAIN | 409 | HTTP 409 `This clip has already been processed` — S1B stayed pending, 0 views, $0.00. Cross-campaign dedup is app-layer (process-submission + assertion-hash), not a DB constraint — the DB index is per-campaign by design. | **PASS** (H-04 holds) |
| T7-PAYOUT-SCOPE | `payouts_one_campaign` is per `(user_id, campaign_id)` | two creators can each hold a payout for one campaign | Index definition confirms per-user scoping. Live data cannot confirm it (no campaign currently has payouts from >1 distinct user). First audit's concurrent double-request tests (one winner, one 409) still hold — re-verified in §6 (duplicate request 409, duplicate paid `already_processed`). | **PASS** (index + re-verified RPC checks) |
| T7-GLOBAL-PAYOUT | `payouts_one_open_global` is per-user for `campaign_id IS NULL` | per-user | Index definition confirms. Live data: global payouts exist for 3 users (up to 3 rows for one user — all in non-open statuses, consistent with the partial index covering only pending/approved). | **PASS** |
| T7-CODE-GLOBAL | `verification_code` unique is global | 409 cross-user | HTTP 409 `23505 … "social_accounts_verification_code_key"` (§2) | **PASS** |
| T7-SAME-CLIP-LIVE | Same clip URL submitted by different creators (live data, read-only) | allowed per-creator | Yes — e.g. `…/7710636682755738893` submitted by **6 creators, 15 rows**; `…/7709194461913419038` by 2 creators. Per-creator scoping is the live behaviour. | **PASS** |
| T7-BE11 | Re-request after a *rejected* payout | allowed now | **Code-verified only:** `payouts_one_campaign` recreated without `'rejected'`; `accounting_request_payout` header comment: "`'rejected'` no longer blocks a new request" and "`'rejected'` is deliberately NOT in this exclusion list". A live rejected-payout → re-request cycle was not run (no rejected payout exists in my flow). | **PARTIAL (code-verified)** |

## 8. Audit-log reliability (Test 8)

Admin money actions as the test admin, with `admin_logs` verified after each step (actor = test admin `f603fe8e…`, correct `action`, correct `target_id`):

| ID | Action | Expected log | Actual | Verdict |
|---|---|---|---|---|
| T8-APPROVE | Approve S1 (`calculate-earnings`) | `approve_submission` → S1 | Row present: `approve_submission`, target `cc4d4444…` | **PASS** |
| T8-REJECT | Reject HIGH_SUB (`reject-submission`, reason `ENT-DB audit reject probe`) | `reject_submission` → HIGH_SUB | Row `cf6d8066…`, `reject_submission`, target `76a3bd3f…`, created 2026-12-03 06:01:20 UTC; submission row `rejected`, $0.00, reason stored; notification `submission_rejected` ×1 (was 0 before) | **PASS** |
| T8-REVIEW | Review-approve final (`review-final-submission`) | `review_final_approve` → final | Row present ×2 (MAIN + MINPAY finals) | **PASS** |
| T8-PAY-APPROVE / T8-PAY-PAID | `process-payout` approve then paid | `process_payout_approve`, `process_payout_paid` → payout | Both rows present, target `8b1e105a…` | **PASS** |
| T8-DEL-SUB | `delete-submission` as admin on EMPTY_SUB (`4d790794…`) | `delete_submission` → submission | Row `3e846eef…`, `delete_submission`, target `4d790794…`; row gone afterwards | **PASS** |
| T8-REQ-PAYOUT | `request-payout` (creator action) | no admin log (user action) | No new admin log — by design, consistent with the first audit | **PASS (by design)** |
| T8-ADMIN-LOG-UPD / T8-ADMIN-LOG-DEL | Admin UPDATEs / DELETEs an `admin_logs` row | blocked (no policy) | HTTP 200 `[]` both — 0 rows affected; the sampled log row is intact | **PASS** |
| T8-ADMIN-LOG-FAB | **Admin `POST /admin_logs` with a fabricated action/target** | 403 / blocked | **HTTP 201 — row `73938e8b-5fac-4689-ac07-95daebb3a154` created** (`action: ent_db_fabricated_probe`, `target_id: cc4d4444…`, clearly labelled probe, left in place as evidence). The `Admins can insert logs` policy allows any admin to insert any action/target; no trigger restricts inserts to the RPCs. | **FAIL — H-DB-02 (Medium)** |
| T8-CLIPPER-LOG | Clipper UPDATEs / DELETEs an `admin_logs` row | blocked | HTTP 200 `[]` both | **PASS** |

**Unlogged money actions remaining:** none found among the tested admin actions — approve, reject, final review, payout approve/paid/reject (code path), and delete-submission all log. `request-payout` logs nothing (creator action, not admin). Campaign completion has no log sender and no notification type (B-BE-05 remainder — see §11). **B-BE-10:** the RPC now writes notification type `payout_rejected` (live function body line 360: `CASE WHEN p_action='reject' THEN 'payout_rejected' …`) — code-verified; no live payout-reject flow was run in this audit.

**Notifications (B-BE-05) — largely fixed mid-audit:** the deployed RPCs now insert `submission_approved` (approve), `submission_rejected` (reject), `final_submission_approved` / `final_submission_rejected` (review), and `payout_requested` (request) — all four were verified live in §6/§8 tallies for my creator (1 each, except `submission_approved` ×2 and `final_submission_approved` ×2 across the two flows). `final_submission_rejected` and `payout_rejected` are code-verified only.

## 9. Deletion / suspension safety (Test 9)

| ID | Call | Expected | Actual | Verdict |
|---|---|---|---|---|
| T9-BANNED-FINAL | Banned creator2 `POST /final_submissions` | 403 | HTTP 403 `42501 … "final_submissions"` — the insert policy checks `is_banned` | **PASS** |
| T9-BANNED-PAYOUT | Banned creator2 `request-payout` | blocked | HTTP 403 `{"error":"This account is banned"}` | **PASS** |
| T9-BANNED-SUBMIT | Banned creator2 `POST /submissions` | 403 | **HTTP 201, row `ca1995dd…`** — the `Creators can submit clips` policy has no `is_banned` check (only the other INSERT policy does) | **FAIL — H-DB-03 (Medium)** |
| T9-UNBAN-CLEAN2 | Unbanned creator2 `POST /submissions` (fresh URL) | 201 | HTTP 201, row `83fc91f8…`; `is_banned` verified `false` | **PASS** (unban works; the two earlier 409s were duplicate-URL artefacts of the banned-insert row, not unban failures) |
| T9-DEL-SOCIAL | Creator DELETEs own Instagram account (`f1339062…`, `entdbnorm`) | 200, row gone | HTTP 200 with the deleted row; SQL re-read `[]`. No child rows reference `social_accounts`, so nothing can orphan. | **PASS** |
| T9-DEL-PAIDCLIP | Admin `delete-submission` on S1 (approved, payout paid) | refused | HTTP 409 `Cannot reverse clips with a processing or paid payout` — S1 verified still present | **PASS** |
| T9-DEL-CAMP-EMPTY | Admin PostgREST DELETEs empty test campaign (`T3-SQL-ZEROBUDGET`) | 200 | HTTP 200 with the deleted row; campaign gone | **PASS** |
| T9-DEL-CAMP-WITHSUBS | Admin PostgREST DELETEs MAIN2 (has submissions) | 400 guard (must use UI flow) | HTTP 400 `P0001 Clip accounting must use transactional RPC` — the cascade delete of submissions trips `guard_accounting_write`; MAIN2 intact. The supported path is the UI's `useDeleteCampaign` (deletes each submission via the `delete-submission` RPC first, then the campaign). | **PASS with note** |
| T9-DEL-CAMP-PAYOUT / T9-DEL-CAMP-CASCADE | Direct SQL DELETE of MAIN (paid payout) / HIGHMIN (rejected submission) | blocked | Both `P0001 Clip accounting must use transactional RPC` (guard, not the FK) — both campaigns intact. Consequence: **a campaign containing a paid clip can never be deleted by any path** (the RPC refuses paid clips, and direct delete is guard-blocked). Operational limitation, not a data-integrity bug. | **PASS with note** |

**Orphan check after deletions:** no orphan rows were created by any deletion in this audit (social delete has no children; submission delete via RPC reverses wallet/campaign figures server-side — EMPTY_SUB was a $0 pending row, so no reversal was due; campaign deletes of empty campaigns cascade cleanly).


## 10. Migration completeness (Test 10)

**Project identity confirmed:** Management API `GET /v1/projects/ycvgjzbfsatzymqxbdpr` → `id: ycvgjzbfsatzymqxbdpr`, `name: 7508338005@aA`, `region: ap-northeast-1`, `status: ACTIVE_HEALTHY`, created 2026-12-02. This is the live project, not the old `htkcortbngtlkjkmgbca` — but **`supabase/config.toml` still has `project_id = "htkcortbngtlkjkmgbca"`** (CLI-deploy footgun, unchanged since the first audit).

**No CLI migration history exists:** the `supabase_migrations` schema does not exist on the live project (only `auth`, `storage`, `realtime` have a `schema_migrations` table). The live DB was built by applying migration files directly (dashboard/SQL), not via `supabase db push`. There is therefore no authoritative record of which repo migrations were applied — the comparison below is object-by-object (every `CREATE TABLE/FUNCTION/TRIGGER/POLICY/INDEX` and `ADD CONSTRAINT` in each repo file checked against the live catalog).

### 10a. Comparison table (51 files in `supabase/migrations` + 2 in `supabase/pending-migrations`)

"Objects" = named objects extracted per file; "missing" = named in the file but absent live. Parser false positives (prose words matched as identifiers, e.g. `function:to`, `index:for`, `index:fails`) were manually verified and are **not** counted as missing below.

| Migration file | Objects | Missing live | Assessment |
|---|---|---|---|
| 20251220173748_381ed944… | 28 | — (`on_auth_user_created` exists in the **auth** schema; my checker only scanned public) | Applied |
| 20251220173810_bea033f4… | 2 | — | Applied |
| 20251220184243_44f93ac7… | 0 | — | No objects (data/config only) |
| 20251220185906_e29f340a… | 2 | — | Applied |
| 20251220191601_f845bd7b… | 6 | — (2 parser false positives) | Applied |
| 20251220203512_54f5d7d5… | 0 | — | No objects |
| 20251220210455_5446e2b2… | 0 | — | No objects |
| 20251221121436_41be721c… | 2 | — | Applied |
| 20251221153627_ec7a49a0… | 0 | — | No objects |
| 20251221165624_f0ffb541… | 6 | — | Applied |
| 20260128204711_97f39125… | 0 | — | No objects |
| 20260128205343_08836b02… | 2 | — | Applied |
| 20260128211245_f99c2bd4… | 0 | — | No objects |
| 20260223222032_e5bd2ec2… | 3 | `client_balances`, `balance_transactions` tables + trigger | **Dropped later** by 20261201120000 (below) — expected |
| 20260224021512_8fe3d709… | 1 | — | Applied |
| 20260224021705_24bbafdb… | 0 | — | No objects |
| 20260224024723_6cf1ad30… | 0 | — | No objects |
| 20260226182933_874db7c8… | 3 | — | Applied |
| 20260226184727_5d7e11f6… | 0 | — | No objects |
| 20260226190800_be7a72b2… | 0 | — | No objects |
| 20260226193833_8ffb0118… | 2 | — (1 parser false positive) | Applied |
| 20260227191934_0e5f79d5… | 0 | — | No objects |
| 20260228015005_e3f505c0… | 2 | — | Applied |
| 20260228020000_fix_submissions_insert_policy | 0 | — | Policy text only (re-created; current policies verified live in §4) |
| 20260309011726_21a1b387… | 0 | — | No objects |
| 20260309012008_4cc68996… | 0 | — | No objects |
| 20260309012508_98d00051… | 0 | — | No objects |
| 20260903225642_448510cc… | 0 | — | No objects |
| 20260906193818_9ef4683a… | 0 | — | No objects |
| 20261002060716_c371aa93… | 3 | — | Applied |
| 20261002060723_61743021… | 0 | — | No objects |
| 20261121010001_audit_p0_role_lockdown | 2 | — | Applied |
| 20261121010002_audit_p0_trust_triggers | 6 | — | Applied |
| 20261121010003_audit_p0_policy_tightening | 8 | — (1 parser false positive) | Applied |
| 20261121010004_audit_p0_client_balances | 8 | `ensure_client_balance_row`, `admin_adjust_balance` functions, `balance_transactions_idempotency_key_uidx` | **Dead system** — tables dropped by 20261201120000; objects correctly absent |
| 20261121010005_audit_p0_money_checks | 34 | `client_balances_*` constraints (×4, dead system) | Applied for live tables; `campaigns_total_budget_nonnegative` was **replaced** mid-audit by `campaigns_total_budget_range` (see below) |
| 20261121010006_audit_p0_storage | 0 | — | No objects |
| 20261121020001_notification_preferences | 0 | — | No objects |
| 20261121020002_audit_p0_assertion_hash | 1 | — | Applied |
| 20261201000000_account_deletion_requests | 3 | — | Applied |
| 20261201080001_fix_b03_drop_campaign_insert_policy | 0 | — | Policy drop (verified: no INSERT policy on campaigns) |
| 20261201080002_fix_b08_narrow_admin_write_policies | 4 | — | Applied |
| 20261201080003_fix_b09_campaign_update_guard | 3 | — | Applied |
| 20261201080004_fix_b19_b14_submission_insert_gate | 0 | — | Policy text only |
| 20261201080005_fix_b18_scope_idempotency_keys | 3 | `admin_adjust_balance`, `balance_transactions_idempotency_key_uidx` | **Dead system** (client_balances dropped) — B-18's scoping is moot; no equivalent idempotency-key mechanism exists for submissions/payouts (§7) |
| 20261201080006_fix_b27_topup_amount_check | 2 | `balance_transactions_topup_amount_positive` | **Dead system** — moot |
| 20261201080007_fix_b21_guard_profile_email_referral | 3 | — | Applied |
| 20261201080008_fix_b22_role_priority | 2 | — | Applied |
| 20261201080009_fix_b16_public_campaigns_view | 0 | — | View `public_campaigns` verified live (exposes campaigns minus budget/spend columns) |
| 20261201080010_fix_b04_release_campaign_reservation | 4 | `release_campaign_reservation` function + 2 triggers | **Dead system** — the reservation release served `client_balances`, which no longer exists; absence is coherent, not drift |
| 20261201120000_drop_client_balances | 4 | — | Applied (`DROP TABLE client_balances/balance_transactions` — verified: no `*balance*` tables live) |
| **pending** 20261108020000_atomic_accounting | 20 | **none — all 20 objects live** | **Applied live but still in `pending-migrations`** — the atomic accounting RPCs + guard triggers that the whole money core runs on |
| **pending** 20261203110000_qa_backend_sql_fixes | 37 | **none — all 37 objects live** | **Applied live mid-audit but still in `pending-migrations`** — the deploy in §0 (screenshots trigger, spent sync, username normalize, XSS reject, submit gate, completion RPC, brand dedup, payout index, budget range, V1 policies, notification/RPC rewrites) |

**Applied but not in the repo:** none — every live function/table/trigger name appears in repo migration text. The drift is **placement + history**, not content: the two `pending-migrations` files are live without ever being recorded as applied, and there is no `supabase_migrations` history at all.

**Repo but not applied (genuinely):** none for live tables. The only repo-named objects absent live all belong to the deliberately deleted client-balances/funding system (`client_balances`, `balance_transactions`, `admin_adjust_balance`, `ensure_client_balance_row`, `release_campaign_reservation`, and their indexes/triggers/constraints) — coherent with `20261201120000_drop_client_balances.sql`, not drift. (The funding/top-up system itself is dead on both ends per the first audit — B-BE-03's remainder.)

## 11. Frontend-only validation (Test 11)

Re-verified via direct API calls, post-deploy state (the fix agent's 3ce059f server-side rule enforcement + the mid-audit migration):

| ID | Rule (was frontend-only) | Call | Expected | Actual | Verdict |
|---|---|---|---|---|---|
| T11-MINVIEWS | `min_views` at submit/process | Process a 5,300,000-view clip in a `min_views=100,000,000` campaign (HIGHMIN) | $0.00 estimate | HTTP 200, `views: 5300000, earnings: "0.00"` (row `76a3bd3f…`, later rejected) — B3 fix holds | **PASS** |
| T11-HASHTAG-LINK | `required_hashtags` + `required_links` at submit | Process a clip in RULES campaign (`required_hashtags: [#entdbqa]`, `required_links: [youtu.be/ulVscDewRPI]`); clip caption has neither | 409 | HTTP 409 `Missing caption: #entdbqa` — enforced. The hashtag check fires first, so the **links rule was not isolated** in this run (a clip passing hashtags but failing links was not tested). | **PASS (hashtags); PARTIAL (links)** |
| T11-PLATFORM | `platforms` at submit | Process a TikTok clip in an Instagram-only campaign (IGONLY) | 409 | HTTP 409 `This campaign only accepts clips from: instagram` | **PASS** |
| T11-MINPAY-REQ | `min_payout_views` at payout | Approve + final + review a 5,300,000-view clip, then request payout against `min_payout_views=10,000,000` (MINPAY) | 409 | HTTP 409 `Total approved views are below the campaign minimum for payout`; no payout row created. (Note: the process step itself hit H-04 409 because the same clip URL had already been processed in HIGHMIN — the approve path takes admin-supplied `verified_views` directly and does not require a prior process, so the flow still completed.) | **PASS** |
| T11-FINAL-NULLSHOT | Demographics screenshot at final (B-BE-01) | `POST /final_submissions` with both screenshots NULL | 400 | HTTP 400 `P0001 Final submission requires both a demographics screenshot and an account analytics screenshot` (trigger `trg_final_screenshots_required`) | **PASS — B-BE-01 FIXED** |
| T11-FINAL-DEMOG-ONLY | Demographics set, analytics NULL | Same, one screenshot NULL | 400 | HTTP 400, same message | **PASS — FIXED** |
| T11-FINAL-WITHSHOT | Both screenshots set (control) | Same, both set | 201 | HTTP 201, final `64474abd…` | **PASS** |
| T11-REVIEW-NULLSHOT | Review-approve a final without screenshots | `review-final-submission` approve | 400 | No such final could be created (insert blocked), and live `accounting_review_final` also checks both screenshots (lines 179–180: `Final submission is missing required verification screenshots`) — defence in depth | **PASS — FIXED** |
| R-V1-ANON | (Security, re-checked here) anon campaign read | `GET /rest/v1/campaigns` with anon key only | `[]` | HTTP 200 `[]` — policies now `TO authenticated` | **PASS — V1 FIXED** |

**Still frontend-only (no server enforcement found):** the clip-URL *format* check (E3 — empty/non-URL URLs still insert, §3) and the "no rules/guidelines" display concerns are UI matters outside this workstream. The `demographics_screenshot` *content* (a real screenshot vs any string) is not validated server-side — the trigger checks non-NULL only; a placeholder URL passes (as used in this audit's own test data).

## 12. First-audit findings — status after this audit

| Finding | Status at audit end |
|---|---|
| B-BE-01 demographics screenshots | **FIXED** (trigger + RPC gate, §11) |
| B-BE-02 end_date | **PARTIALLY FIXED** — submit gate blocks expired campaigns (400) and `complete_expired_campaigns()` exists, but nothing invokes it automatically (no pg_cron, no scheduler; the GitHub cron file was deleted from the working tree). Expired campaigns still sit `active` until someone calls the RPC. H-DB-04 adds the paused/private hole in the same gate. |
| B-BE-03 brand/client | Not re-tested (other workstream's scope); no change observed in the DB role model. |
| B-BE-04 update-all-views | Not invoked (same safety block as the first audit). Its function is now v3; the scheduler file was deleted from the working tree. |
| B-BE-05 notifications | **MOSTLY FIXED** — approve/reject/final-review/payout-requested notifications now sent server-side (verified live); campaign-completion notification still has no type/sender. |
| B-BE-06 harvishreddy4 wallet +$1,006.07 | **FIXED** — wallet now pending $500.00, reconciling with $500 accepted (Wrizz). |
| B-BE-07 stale spent_budget | **FIXED** — stored `spent_budget` == `campaign_accepted_spend` on all 6 real campaigns (She Viral $750.00, cs2 $1,416.67, Clip Gen $600.00, Hh $2,620.73, Wrizz $500.00, Eclipse $111.10 — diffs all $0.00), via backfill + sync trigger. |
| B-BE-08 casing-variant social accounts | **FIXED** for new writes (normalize trigger); 16 legacy rows still un-normalized (no backfill). |
| B-BE-09 duplicate brand applications | **FIXED** (partial unique index; 409 on second pending application). |
| B-BE-10 payout_reject type mismatch | **FIXED in code** (RPC writes `payout_rejected`); no live payout-reject flow run. |
| B-BE-11 rejected payout dead-end | **FIXED in code + index** (`'rejected'` removed from both); live re-request cycle not run. |
| E1 payout amount ignored | **FIXED in code** (`amount := round(p_amount,2)`); live partial-amount request not run. |
| E2 social-account validation | **FIXED** (empty/`@`/overlong usernames rejected server-side). |
| E3 empty/non-URL clip URLs | **STILL OPEN** (201 for `""`, `"hello"`, `"hello2"`). |
| E8 budget overflow | **IMPROVED** — `numeric(12,2)` + validated range CHECK (0–99,999,999.99); in-range over-limit values get a clean 23514; only values ≥ $10B still hit a raw 22003 overflow. |
| B-MED-01 raw constraint names | **STILL OPEN** (duplicate errors still return raw `23505 … "constraint_name"` strings). |
| V1 anon campaign enumeration | **FIXED** (`[]` anonymously). |
| V3 stored XSS | **FIXED at insert** (400 on HTML payloads in display name, campaign fields, clip URL, rejection reason). |
| A2 audit trail | **HOLDS, with H-DB-02** (fabrication hole). |
| H-04 duplicate submission / idempotency | **HOLDS** (re-verified §6–§7). |

## 13. Not tested / limitations

- `update-all-views` as admin: deliberately not invoked (unscoped global run — same safety block as the first audit; it would still touch real rows).
- `complete_expired_campaigns()`: deliberately not invoked — it takes no campaign parameter, so a call would complete **every** expired active campaign including another QA agent's `QA-SQL ENDDATE` (since deleted) and auto-reject their pending clips. Code-read only (admin-gated, completes `active`/`private` campaigns with `end_date <= now()`, counts pending clips for auto-reject via the existing trigger).
- Live re-request after a rejected payout (B-BE-11 live leg): not run — would need a full second approve→final→payout→reject flow; code + index verified instead.
- Live payout-reject notification type (B-BE-10 live leg): not run — same reason; code-verified.
- Live partial-amount payout (E1 live leg): not run — my flow requested the full amount; code-verified.
- `required_links` in isolation: not tested — the hashtag check fires first on the same clip (see §11).
- Brand-application approve → role grant, last-admin guard, `refresh-views` on a real clip, YouTube positive path: not re-tested (covered by the first audit; no change observed in the DB paths).
- The `fetch-tiktok-views` 546 `WORKER_RESOURCE_LIMIT` (once, 153.7 s) is a reliability observation, not a data-integrity finding; two subsequent fetches succeeded in ~10 s.
- Raw per-test evidence (144 log entries, HTTP statuses + body excerpts) is in `/tmp/entdb/results.jsonl` on this VM; full schema dumps in `/tmp/entdb/introspect.txt`, `/tmp/entdb/introspect2.txt`, `/tmp/entdb/guards.txt`, `/tmp/entdb/acct_clip.txt`. Keys/tokens are in `/tmp/entdb-keys-raw.json` and `/tmp/entdb/tokens.json` (mode 600) — no secret value is printed in this report.

## 14. Test data inventory (for authorized cleanup — DO NOT delete yet)

All rows below are mine (`ENT-DB` / `T3-*` prefix or linked to the test users). Other QA agents' rows (`QA-BE-*`, `QA-SEC-*`, `QA-EDGE-*`, `QA-SQL *`, browser-QA rows) are NOT mine and are NOT in this inventory. **Nothing was deleted by this audit except the four rows explicitly marked DELETED below** (each deletion was itself the test).

**Users (auth.users + profiles + wallets + user_roles) — delete via Admin API to cascade:**
- `f603fe8e-abc4-4e15-85b2-b24121b0c659` — ent-db-admin-7f31@example.com (creator + admin; admin role row `041e9105-e82b-44a1-9507-e5dcb5e6f48d`); wallet all $0.00.
- `e3a4ef50-75a8-47ca-a05b-21a5dfa74b75` — ent-db-creator-7f31@example.com (creator); wallet **paid $10.00** (the §6 flow).
- `476ca311-63bf-47d3-b474-5425e2163c04` — ent-db-creator2-7f31@example.com (creator); wallet all $0.00.

**Campaigns (created_by the test admin):**
- `4bbd9ed1-ede6-461a-b0de-6b2fec2898f3` — ENT-DB MAIN (active, TikTok-only, $10/1k, min 1,000, max $10, budget $100, min_payout_views 1,000; stored spent $10.00 = accepted $10.00)
- `e875262a-fc21-4a34-8ee8-0a984a95831a` — ENT-DB MAIN2 (active, same rules; spent $0.00)
- `de6f0477-b804-4c33-882d-eec52f92bdcb` — ENT-DB RULES (active; required_hashtags `[#entdbqa]`, required_links `[youtu.be/ulVscDewRPI]`)
- `c072dfdb-c7b1-4b70-bbdd-114a7e11c393` — ENT-DB IGONLY (active, Instagram-only)
- `1d247480-3a56-4849-a228-cb1e5dfacf0a` — ENT-DB MINPAY (active, min_payout_views 10,000,000; accepted $10.00, stored spent $10.00)
- `533ccb84-3caa-4fd2-9309-2f2224a3723f` — ENT-DB PAUSED (paused)
- `70ffae84-a9c4-441f-984f-87d147cab4f7` — ENT-DB PRIVATE (private)
- `994514ff-0657-4f05-afad-10d383c5d35b` — ENT-DB HIGHMIN (active, min_views 100,000,000)
- `315bb405-b7e5-4e18-aa03-52133e6e05d2` — T3-SQL-PASTEND (end_date 2020-01-01; **completed by an external actor at 2026-12-03 05:58:45 UTC, not by me**)
- `957bd711-1541-4010-acbc-3ff015239df3` — T3-SQL-MINVIEWSGT (min_views 5,000 > min_payout_views 1,000)
- `f8b2bf65-cfe5-4b5b-af35-ef539c399857` — T3-SQL-EMPTYNAME (name `T3-SQL-EMPTYNAME`)
- `799f9b69-9cd8-4ccf-9150-156532a61587` — T3-SQL-EMPTYNAME2 (name `""`, empty string)
- `f2152124-28d8-4fb8-9dff-2732c882b47e` — T3-SQL-ZEROBUDGET — **DELETED** (admin PostgREST delete test, §9)

**Submissions:**
- `cc4d4444-0ef7-4eee-ad7c-759e377b391f` — S1, creator, MAIN, TikTok `@zachking/video/7714348533188463902`, **approved, 3,700,000 views, $10.00** (in paid payout P1)
- `db7b7e6c-8cc0-4c7c-810a-0103504d3e54` — S1B, creator, MAIN2, same clip, pending $0 (cross-campaign dup-process 409)
- `4d710e50-1fd3-4207-8dea-c2d703b0fbf7` — S2B, creator2, MAIN, same clip, pending $0
- `47f5d02b-757e-4317-b0e3-9f5d2418c212` — S2M2, creator2, MAIN2, `@zachking/video/7710636682755738893`, pending $0
- `6cac2fab-8379-4dbc-ac27-13b1de200c13` — creator, MAIN, clip_url `"hello"`, pending $0 (E3 evidence; views/earnings temporarily set by the service_role test, restored to 0)
- `4d790794-14ce-4ae1-80ac-7e70a2c1230c` — creator, MAIN, clip_url `""` — **DELETED** (admin delete-submission test, §8)
- `d8e3383d-01b0-4ced-8f1c-cbbe6d9f5b14` — creator, MAIN, clip_url `"hello2"`, pending $0 (E3 re-test evidence)
- `6c48d02e-f20f-4c9c-988d-a6b91210858c` — RULES_SUB, creator, RULES, Z3 video, pending $0 (hashtag 409)
- `5b301aed-74f6-472e-a40a-1cd9ca32ada9` — IG_SUB, creator, IGONLY, Z3 video, pending $0 (platform 409)
- `76a3bd3f-c7b3-4861-9a4b-a44e475aada2` — HIGH_SUB, creator, HIGHMIN, Z3 video, **rejected** $0, 5,300,000 views (min_views $0 + reject test)
- `4555b4c2-d0b1-4ce3-bcf0-ac7fa9347cb7` — MINPAY_SUB, creator, MINPAY, Z3 video, **approved $10.00**, 5,300,000 views (payout blocked by min_payout_views)
- `1d2f9168-dee9-4287-87a8-b4460cd0d8a3` — PRIVSUB, creator, PRIVATE campaign, Z3 video, pending $0 (H-DB-04 evidence)
- `2ce156f7-4168-41cb-b151-39b5af831f9f` — PAUSED_SUB, creator, PAUSED campaign, Z3 video, pending $0 (H-DB-04 evidence)
- `ca1995dd-deaf-4dc0-9ad5-a3d014eba220` — creator2, MAIN2, ZACH video, pending $0 (banned-insert probe, H-DB-03 evidence)
- `83fc91f8-f7a2-4479-88b9-33266cd34f6b` — creator2, MAIN2, `@zachking/video/7720000000000000000`, pending $0 (unban check)

**Final submissions:**
- `64474abd-2203-44dc-a4b9-41cc48bbacbd` — creator, MAIN, **paid, final_earnings $10.00**, verified_views 3,700,000, both screenshots set
- `174f2821-c9e4-4b3a-869c-e5a32a2142d1` — creator2, MAIN, submitted $0 (RLS test row; screenshots NULL — created *before* the screenshots trigger deployed)
- `20fcb675-c7b2-48e1-afba-44bb38e17a9e` — creator, MINPAY, **approved, final_earnings $10.00**, verified_views 5,300,000, both screenshots set

**Payouts:**
- `8b1e105a-ecae-41a0-99f4-c99db5ed3964` — creator, MAIN, **$10.00, paid**, PayPal ent-db-creator-7f31@example.com

**Social accounts:**
- `71afdfc3-6494-4d97-81a6-2b8f9b349258` — creator, TikTok `zachking`, verified, code `APEX91192559`
- `46025b1a-1a08-478a-ba24-77c6d82aee90` — creator2, TikTok `zachking`, verified, code `APEX7019FE26`
- `b24d14a1-baf0-40b1-bc98-e1019a374d1e` — creator, TikTok `ZachKing`, unverified (pre-deploy casing evidence; legacy un-normalized row)
- `221fc624-582d-4911-8205-fbd04adcc062` — creator, Instagram `""`, unverified (pre-deploy E2 evidence)
- `f1339062-ae0c-4837-95ed-d2bf62b5865c` — creator, Instagram `entdbnorm` — **DELETED** (own-account delete test, §9)

**Campaign assignment:** `421499e1-121f-4dea-8a7e-4292ae490645` — MAIN → creator (created for the RLS assignment test, §4).

**Brand application:** `811e5d77-253e-4337-812d-2d9b2f2d1ea1` — creator, "ENT-DB Brand Co", pending (B-BE-09 test).

**Notifications (creator):** `submission_pending` ×1, `submission_approved` ×2, `final_submission_approved` ×2, `payout_requested` ×1, `payout_approve` ×1, `payout_paid` ×1, `submission_rejected` ×1. **Notification (creator2):** `a082ad22-f54d-4d41-a0ad-6f804de3a6bd` (`submission_pending`, SQL-inserted probe for the RLS test).

**Admin logs (test admin `f603fe8e…`):** `approve_submission` ×2, `review_final_approve` ×2, `process_payout_approve` ×1, `process_payout_paid` ×1, `reject_submission` ×1, `delete_submission` ×1 — plus the **fabricated probe row `73938e8b-5fac-4689-ac07-95daebb3a154`** (`action: ent_db_fabricated_probe`, target `cc4d4444…`) created by the T8-ADMIN-LOG-FAB test. It is clearly labelled as a probe; delete it with the rest of the test data at authorized cleanup.

**Cleanup notes:** deleting the three test users via the Admin API cascades profiles/wallets/roles/notifications/admin_logs. Campaigns + submissions + finals + payouts + social rows + brand application + assignment need explicit deletion: delete submissions via the `delete-submission` RPC first where they carry earnings (S1/MINPAY_SUB are in approved/paid states and the RPC refuses paid clips — delete the payout-adjacent rows via the UI delete-campaign flow or SQL with the accounting guard in mind), then delete campaigns. Social rows have no FK cascade and must be deleted explicitly. The pre-existing live orphan `a60ef53d…` is NOT mine — leave it for the data-fix decision, do not delete it as part of this inventory.
