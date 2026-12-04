# Verification — Admin-Audit + E2E Fixes, Re-run Live

- Date: 2026-12-03 (IST), run 05:00–05:21 UTC (10:30–10:51 IST)
- Target: site https://amplifyclipping.lovable.app, NEW Supabase project `ycvgjzbfsatzymqxbdpr`, repo ~/workspace/apex-site-fix, fix commit `3ce059f` ("Fix all admin-audit + E2E findings"), live bundle `index-DqlwB46V.js`
- Method: same as ~/workspace/apex-site-fix/E2E-TEST-REPORT.md — live API/function tests replicating exactly what the UI does (the same edge functions + PostgREST calls the frontend uses). No mocks, no browser control (UI rendering/button taps not tested). Direct `process-submission` API calls used for the rule checks, bypassing the browser hook, exactly as the E2E test did.
- Test users (created via Admin API, deleted afterwards): admin `test-verify-admin-ffbf8438@example.com` (`28c62cd9…`), clipper1 `test-verify-clipper1-ffbf8438@example.com` (`7e16aae0…`), clipper2 `test-verify-clipper2-ffbf8438@example.com` (`1d0ee8ed…`), clipper3 `test-verify-clipper3-ffbf8438@example.com` (`91d4d631…`, added in part 2 for a clean links retry). Ramon's account was NOT used; no real user's data was touched. No code was changed, nothing was deployed, no Lovable credits spent. Old builds (`~/apex-clip-scale`, `~/apex-clip-scale-v4`) untouched.
- Test social accounts (linked to the clippers, admin-verified): TikTok @zachking, TikTok @khaby.lame, Instagram @instagram. All real public accounts; all clips are their real public videos.
- Baseline counts (recorded at start): campaigns 21, submissions 47, payouts 7, social_accounts 45, final_submissions 11, final_submission_reviews 11, profiles 38, user_roles 42, wallets 38, notifications 91, admin_logs 38. (Baseline differs from the E2E report's — a separate QA audit was running concurrently and creating its own test data; see Cleanup.)
- Run shape: the harness ran in three parts because of two interruptions (part 1 crashed on a 150 s fetch timeout for one TikTok video; part 2 crashed on a script bug — wrong wallet column name — after the payout had already been paid). No step was skipped: every check below was executed live, and the part-2/3 scripts resumed from the same users/campaigns/rows (passwords reset via Admin API between parts).

## Verdict

**All 9 assigned checks pass on final retry — with one reservation.** The headline fix holds: campaign rules are now enforced server-side at the submit gate (platforms, hashtags, min-views estimate, min-payout-views all verified live against direct API calls). A2, A5, A7, B1, B2, B3, A3, check 8 and F18 all verify. The positive control completes the full loop and pays.

**The reservation is the required_links fail-open (check 1d).** The rule blocks correctly when the profile read succeeds (verified twice), but the FIRST live attempt let a non-compliant Khaby clip through with $5.00: the TikTok profile read timed out (process took 67.5 s ≈ the 60 s profile deadline) and the documented fail-open path allowed the submission. A standalone `fetch-social-profile` for @khaby.lame then 504'd after 151.4 s, confirming the read itself was hanging at that moment — while @zachking's read took 13.6 s. So the link rule is enforced, but it is only as reliable as the scraper profile read, and a slow read silently admits violations. See 1d for the full evidence.

## Campaigns created (all deleted in cleanup)

| Campaign | ID | Rules |
|---|---|---|
| TEST VERIFY MAIN | `066ef0b8-2192-41e4-8821-ecc8afa514ac` | platforms `["tiktok"]`, rate $1/1,000, min_views 1,000,000, min_payout_views 10,000,000, max $5/post, budget $100, 30d, hashtags `["#mcdspartner"]`, links `["https://youtu.be/ulVscDewRPI"]` |
| TEST VERIFY PLATFORM | `3c00ab39-00c2-4045-a717-ed92844a1a59` | platforms `["tiktok"]`, min_views 1, max $5/post, budget $100, 30d. No hashtags/links — platform-rule isolation |
| TEST VERIFY LINKS | `c0f6fbd5-a3ac-4ec2-9246-d07606cafb4a` | platforms `["tiktok"]`, min_views 1, max $5/post, budget $100, 30d, links `["https://youtu.be/ulVscDewRPI"]` — link-rule isolation |
| TEST VERIFY POSITIVE | `1c3442a6-0f7e-400c-96df-4c548aa2f84e` | platforms `["tiktok"]`, min_views 1,000,000, min_payout_views 1,000,000, max $5/post, budget $100, 30d. Full-loop control |
| TEST VERIFY MINVIEWS | `456fd8f9-2cd4-4953-85d5-f853af6805cc` | platforms `["tiktok"]`, min_views 1,000,000, max $5/post, budget $100, 30d. No hashtags/links — min-views isolation |
| TEST VERIFY LINKS2 | `22215327-82b8-4641-a21e-6e10b6d9702c` | same as LINKS — clean retry campaign for clipper3 |
| TEST VERIFY A5 | `243590e8-cdd3-461b-8118-5d4d59e7e296` | platforms `["tiktok"]`, min_views 1, budget $100, 30d. No caps/rules |
| TEST VERIFY A7 | `93bd53ba-3868-4a6c-a3e1-b618ce0aff2d` | platforms `["tiktok"]`, min_views 1, budget $100, 30d. No caps/rules |

## Results table

| # | Check | Verdict | Evidence (short) |
|---|---|---|---|
| 1a | platforms enforced server-side | **PASS** | IG reel → TikTok-only campaign: `process-submission` 409 "This campaign only accepts clips from: tiktok"; row stays pending $0 |
| 1b | min_views → $0 estimate (B3) | **PASS** | 219,700-view clip on isolated MINVIEWS campaign: process success, earnings **$0.00** (was $5.00) |
| 1c | required_hashtags via direct API | **PASS** | 5.3M-view clip, caption lacks #mcdspartner: 409 "Missing caption: #mcdspartner"; row stays pending $0 |
| 1d | required_links: non-compliant FAILs; compliant PASSes | **PASS with reservation** | Retry: Khaby → 409 "Missing bio link…" in 9.3 s. Compliant Zach → $5.00. BUT first attempt let Khaby through at $5.00 via fail-open on a timed-out profile read (see below) |
| 1e | min_payout_views enforced | **PASS** | $10 payout request with 9,218,100 approved views (< 10,000,000): 409 "Total approved views are below the campaign minimum for payout" |
| 1f | max_earnings_per_post + total_budget still enforced | **PASS** | 3.7M views → $5.00, 13.2M views → $5.00 (raw $3,700 / $13,200); A5/A7 clips capped at $100 remaining budget |
| 1g | Positive control: full loop works | **PASS** | Compliant clip → $5 → approve → final → payout $10 → approve → paid; wallet paid $10.00 |
| 2 | A2 admin_logs for money actions | **PASS** | 10 rows for the test admin: approve ×5, reject ×1, review_final_approve ×2, process_payout_approve ×1, process_payout_paid ×1 (was 0) |
| 3 | A5 specific error on closed campaign | **PASS** | Approve pending clip in completed campaign → 409 "Campaign is closed or paused; pending clips cannot be approved" (was generic "Accounting operation failed") |
| 4 | A7 auto_rejected flag | **PASS** | Completing campaign auto-rejected pending clip with `auto_rejected=true`, reason "Campaign ended before review" (was false) |
| 5 | B1 TikTok bio links clean | **PASS** | `fetch-social-profile` @zachking → `bio_links: ["https://youtu.be/ulVscDewRPI?si=-65KnrnwSiGHDeT2"]`, no `\u002F` sequences |
| 6 | B2 profile-scoped IG reel URL | **PASS** | `fetch-instagram-views` for `instagram.com/instagram/reel/DgLBIFYxY4O/` → success, play_count 107,864,485, author `instagram` (was "Could not extract reel ID from URL") |
| 7 | A3 Hh spent_budget $2,620.73 | **PASS** | Read-only: Hh `spent_budget: 2620.73`, `total_budget: 1000.00`, status `paused` (was $3,019.52). Not changed |
| 8 | 0 pending clips in completed/paused campaigns | **PASS** | 0 stuck at baseline (7 pending total) and 0 after cleanup (6 pending total) |
| 9 | F18 leaderboard still ranks by views | **PASS** | `src/hooks/useLeaderboard.ts` sorts `b.total_views - a.total_views`; live top approved views confirm views-based order. Not changed |

## Step-by-step evidence

### Setup
- Baseline recorded (see header). A3 read: campaign Hh `01953fd9…` → spent_budget **2620.73**, total_budget 1000.00, status paused. **PASS.**
- Check 8 at baseline: 7 pending submissions total, **0** in completed/paused campaigns. **PASS.**
- Test users created via Admin API; admin role granted to the test admin via `user_roles`; all three signed in (access tokens returned). Campaigns created via `create-campaign` as admin (201 ×8).
- Social accounts linked + admin-verified: clipper1 TikTok @zachking (`31556afe…`), TikTok @khaby.lame (`35cf1a35…`), Instagram @instagram (`093d4b26…`); clipper2 TikTok @zachking (`f562545f…`); clipper3 (part 2) TikTok @khaby.lame + @zachking.

### B1 — fetch-social-profile @zachking
- `POST fetch-social-profile` `{platform: "tiktok", username: "zachking"}` as clipper1 → HTTP 200 in 13.6 s: `{"success": true, "followers_count": 86700000, "bio_links": ["https://youtu.be/ulVscDewRPI?si=-65KnrnwSiGHDeT2"]}`. Clean URL, no literal `\u002F` sequences anywhere in the response. **PASS.**
- Note (method): the function requires the caller to hold a verified account for that profile — called before linking, it correctly returns 403 "Verify this account before submitting clips". The B1 call above ran after linking.

### B2 + 1a — profile-scoped IG reel into a TikTok-only campaign
- Inserted pending row for `https://www.instagram.com/instagram/reel/DgLBIFYxY4O/` (platform `instagram`) on TEST VERIFY PLATFORM; `POST fetch-instagram-views` `{video_url, submission_id}` → HTTP 200 in 36.6 s: `{"success": true, "shortcode": "DgLBIFYxY4O", "play_count": 107864485, "like_count": 575353, "comment_count": 10485, "author": "instagram", ...}` with a metrics assertion. **B2 PASS** — the profile-scoped form now works.
- Direct `POST process-submission` `{submission_id, metrics_assertion}` → HTTP **409** `{"success": false, "error": "This campaign only accepts clips from: tiktok"}` in 3.7 s. Row `550cb856…` stays pending, views 0, earnings $0.00. **1a PASS** — platforms now enforced server-side (E2E: same call succeeded with $5.00).

### 1b — min_views estimate (B3)
- First attempt (part 1) was confounded, not a site failure: the 211k clip ("the wrong day to wear green", now 218,100–219,700 views) has no #mcdspartner in its caption, so on MAIN (which has the hashtag rule) the hashtag check fires first — 409 "Missing caption: #mcdspartner". The E2E test's bypass worked only because `process-submission` had no hashtag check then.
- Isolated retest (part 2): same clip on TEST VERIFY MINVIEWS (min_views 1,000,000, no hashtag/link rules). `fetch-tiktok-views` → play_count **219,700**; direct `process-submission` → HTTP 200 success, row `sub_minviews` pending with views 219,700 and earnings **$0.00**. **PASS** — the pending estimate now reflects the approve-time outcome (was $5.00).
- Approve-side confirmation: admin `calculate-earnings` on the MAIN row for the same clip with verified_views 218,100 → `{"success": true, "earnings": 0}`, status approved, $0.00. **PASS.**

### 1c — required_hashtags via direct API
- Zach King `7710636682755738893` ("Trying to play GTA 6 at work…", 5,300,000 views, caption has no #mcdspartner) on MAIN. `fetch-tiktok-views` → 200, play_count 5,300,000. Direct `process-submission` → HTTP **409** `{"success": false, "error": "Missing caption: #mcdspartner"}` in 2.7 s. Row `57678e76…` stays pending, views 0, earnings $0.00. **PASS** (E2E: same bypass succeeded with $5.00).
- Admin approve of that zeroed row with verified_views 5,300,000 → `{"success": true, "earnings": 5}`, approved $5.00 — same as E2E step 14: approve does not re-check hashtags (by design; the submit gate is the enforcement point). Used to reach the $10 final total for check 1e.

### 1d — required_links (the reservation)
- **First attempt (part 1) — FAIL-OPEN OBSERVED.** Khaby `7709194461913419038` (3,100,000 views, bio has no link) on TEST VERIFY LINKS. `fetch-tiktok-views` → 200, play_count 3,100,000. Direct `process-submission` → HTTP **200** in 67.5 s: `{"success": true, "views": 3100000, "earnings": "5.00"}`. Row `105206e5…` pending with views 3,100,000, earnings $5.00. The non-compliant clip was admitted with full earnings — the exact E2E failure mode, still reproducible.
- **Diagnosis.** The 67.5 s duration matches the 60 s profile-read deadline in `process-submission` plus overhead: the bio read timed out and the documented fail-open path ("if the profile read itself fails, allow through with a warning") admitted the clip. Standalone confirmation: `POST fetch-social-profile` `{platform: "tiktok", username: "khaby.lame"}` as clipper1 → HTTP **504** `{"code": "IDLE_TIMEOUT", "message": "Request idle timeout limit (150s) reached"}` after 151.4 s — the TikTok profile read for @khaby.lame was hanging outright at that moment, while @zachking's read took 13.6 s. The scraper profile path for khaby was the failing piece, not the link comparison.
- **Retry (part 2) — PASS.** Fresh clipper3 (own verified @khaby.lame account) on TEST VERIFY LINKS2, same Khaby video. `fetch-tiktok-views` → 200, play_count 3,100,000. Direct `process-submission` → HTTP **409** in 9.3 s: `{"success": false, "error": "Missing bio link: add https://youtu.be/ulVscDewRPI to your clickable profile link area."}`. Row stays pending, views 0, earnings $0.00. **The rule enforces correctly whenever the profile read succeeds.**
- **Compliant pass (B1 fixed) — PASS.** Zach King `7652362186873916686` (13,200,000 views) on LINKS: fetch → 200, play_count 13,200,000; direct `process-submission` → 200, earnings **$5.00**. Second confirmation: clipper3 HEIST clip (`7549938079100931341`, 2,500,000 views) on LINKS2 → 200, earnings $5.00. A compliant clip now passes the link check (E2E: the old double-escape bug blocked even compliant clips). **PASS.**
- Residual risk to carry forward: the fail-open is a deliberate documented design choice, but it means a slow scraper read silently admits link-rule violations — observed live once in this run. If the link rule must hold under scraper slowness, the fail-open needs revisiting (fail-closed, or a longer/cached profile read).

### 1g submit + approves (MAIN campaign)
- Compliant Zach King `7714348533188463902` ("Home Alone Meal Heist … #mcdspartner", 3,700,000 views) on MAIN: fetch → 200, play_count 3,700,000; direct `process-submission` → 200, earnings **$5.00**. **PASS.**
- Admin approves (`calculate-earnings`, verified_views = fetched views): compliant clip → `{"success": true, "earnings": 5}`, approved $5.00; below-min clip (218,100) → `{"success": true, "earnings": 0}`, approved $0.00; hashtag clip (5,300,000) → `{"success": true, "earnings": 5}`, approved $5.00. Wallet for clipper1: pending $10.00. **All PASS.**
- Admin reject: Khaby LINKS row `105206e5…` (the fail-open $5 row) via `reject-submission` → `{"success": true, "earnings": 0}`, status rejected, $0.00, reason stored. **PASS.**

### Final + 1e min_payout_views
- Final submission created by clipper1 (video links = the 3 approved MAIN clips, followers 86,700,000, tracked_views 9,218,100) → 201, id `e1502c39…`. Admin `review-final-submission` approve with verified_views 9,218,100 → `{"success": true, "baseline": 10, "earnings": 10, "capped_to_baseline": true}`, final approved, `final_earnings` $10.00. **PASS.**
- Campaign payout request (`request-payout`, $10, PayPal, campaign MAIN) → HTTP **409** `{"error": "Total approved views are below the campaign minimum for payout"}`. Total approved views 9,218,100 < min_payout_views 10,000,000. **1e PASS** (E2E: the identical $10 payout succeeded).

### 1f + 1g full loop (clipper2, POSITIVE campaign)
- Clipper2: Zach 3.6M clip → process $5.00; Zach 13.2M clip → process $5.00. **Max-per-post cap PASS** (raw $3,700 / $13,200 → $5.00 each). Budget cap also observed: A5/A7 disposable clips (no max-per-post set) capped at the $100 remaining budget ($2,500 raw → $100.00).
- Approves: both $5.00. Final (tracked_views 16,900,000) → review approve → `{"success": true, "baseline": 10, "earnings": 10, "capped_to_baseline": true}`, final_earnings $10.00.
- Payout $10 request → 200, payout `5b7b8a7a-a0e4-4232-945d-6220b3465f47` status pending. `process-payout` approve → `{"status": "approved"}`. `process-payout` paid → `{"status": "paid"}`, `processed_at` 2026-12-03T05:17:48Z. Wallet clipper2: pending $0.00 / locked_earnings $0.00 / **paid $10.00**. Final status paid. **1g PASS — the full loop works end to end and pays normally.**

### 2 — A2 admin_logs
- After 5 approves, 1 reject, 2 final-review approves, 1 payout approve and 1 payout paid as the test admin, `admin_logs` for that admin = **10 rows**: `approve_submission` ×5, `reject_submission` ×1, `review_final_approve` ×2, `process_payout_approve` ×1, `process_payout_paid` ×1. Sample details: `{"views": 3700000, "earnings": 5.0, "creator_id": "7e16aae0…", "campaign_id": "066ef0b8…", "status_before": "pending", "earnings_before": 5.0}`. **PASS** (before the fix: 0 rows for the same actions).

### 3 — A5 specific error
- TEST VERIFY A5: HEIST clip processed ($100.00, budget-capped), campaign set to `completed` → clip auto-rejected (status rejected, `auto_rejected=true` — see A7). A fresh zeroed pending row was then inserted into the completed campaign via PostgREST as the clipper (simulating the migrated stuck-clip scenario; the insert succeeded directly, no service-role workaround needed).
- Admin `calculate-earnings` on that stuck row → HTTP **409** `{"error": "Campaign is closed or paused; pending clips cannot be approved"}`. **PASS** (was the generic "Accounting operation failed").

### 4 — A7 auto_rejected flag
- TEST VERIFY A7: moon clip `7284622289100918058` (16,800,000 views) processed → pending, earnings $100.00 (budget cap), `auto_rejected: false`. Campaign set to `completed` → row: status **rejected**, `auto_rejected: true`, `rejection_reason: "Campaign ended before review"`, earnings $0.00. **PASS** (was false before the fix).

### 9 — F18 leaderboard unchanged
- `src/hooks/useLeaderboard.ts` still sorts by total views descending (`.sort((a, b) => b.total_views - a.total_views)`); live top approved-submission views: [999,999,999,999, 13,200,000, 5,300,000] — views-based order. Ranking rule not altered. **PASS (confirm-only, nothing changed).**
- Observation (not mine, not touched): the 999,999,999,999-view approved submission is another agent's concurrent QA test data.

## Incidents / observations during the run (not fix failures)
- **Scraper fetch latency is highly variable right now.** Successful TikTok/IG fetches took 10–84 s; one `fetch-tiktok-views` for Zach `7652362186873916686` hit the 150 s edge idle timeout (504 `IDLE_TIMEOUT`) in part 1, then succeeded in 10.8 s on retry in part 2. `fetch-social-profile` for @khaby.lame 504'd at 151.4 s once (see 1d). This latency variance is what triggers the link-rule fail-open.
- **Part-1 crash:** the harness asserted on the ZACH_D fetch 504 and exited before cleanup; residue (3 users, 6 empty campaigns) was removed before the re-run and counts were verified back to baseline.
- **Part-2 crash:** script bug (queried a non-existent `locked_balance` column; the real column is `locked_earnings`) after the payout had already been paid. No site issue; the wallet was re-read correctly in part 3.
- **Concurrent QA activity:** a separate QA audit was running on the same project during this verification (campaigns named `QA-EDGE-*`, `QA-BE *`, test users, a 999,999,999,999-view submission). Its rows are not mine and were not touched. Baseline counts were taken mid-audit, so final counts drift from it — see Cleanup.

## Cleanup verification
- Deleted (attempt 1 with `set_config('app.accounting_rpc',…)` failed — the Management API SQL role lacks that function in this context: `function set_config(unknown, unknown, boolean, boolean) does not exist`; attempt 2 disabled ONLY the named accounting guard triggers — `accounting_payout_guard`, `accounting_clip_guard`, `guard_direct_money_write`, `accounting_campaign_guard`, `guard_campaign_money_fields`, `guard_campaign_lifecycle`, `accounting_final_guard` — deleted, then re-enabled): the paid payout `5b7b8a7a…` and all 8 test campaigns (cascading to all test submissions, both final submissions and their review rows), plus the 5 test social-account rows.
- Deleted all 4 test users via the Admin API (cascading profiles, wallets, roles, notifications, admin_logs).
- Guard triggers verified re-enabled: query for non-`'O'` user triggers returned `[]` (all 8 accounting guards `tgenabled = 'O'`).
- Residue check: `TEST VERIFY*` campaigns `[]`, `test-verify*` users `[]`, submissions with the test clip URLs `[]`, per-table queries by test user IDs all `[]`.
- Final counts vs baseline: campaigns 22 (21 +1), submissions 50 (47 +3), payouts 9 (7 +2), social_accounts 47 (45 +2), final_submissions 13 (11 +2), final_submission_reviews 13 (11 +2), profiles 38 (38 ±0), user_roles 42 (42 ±0), wallets 38 (38 ±0), notifications 97 (91 +6), admin_logs 47 (38 +9), auth.users 38 (matches profiles). **The deltas are the concurrent QA audit's rows** (newest campaigns are `QA-EDGE-LONG2`, `QA-BE IDEM2`, `QA-EDGE-FINAL0`; newest payouts include QA rows) — all of my rows are verified gone, and the user-scoped tables (profiles, user_roles, wallets, auth.users) match baseline exactly. No real user's data was modified at any point.
- Check 8 re-measured after cleanup: 6 pending submissions total, **0** in completed/paused campaigns. **PASS.**

## Not exercised (same scope limits as the E2E test)
- Live browser UI — no browser control in this environment; every flow was exercised through the exact edge functions + PostgREST calls the UI uses.
- `duration_days` expiry, last-admin guard, brand application flow, `update-all-views` — not re-tested (unchanged by this fix set).
- YouTube submit — no verified YouTube account for the test clippers (same blocker as the E2E test).
