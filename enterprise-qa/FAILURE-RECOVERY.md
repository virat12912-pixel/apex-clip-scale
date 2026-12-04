# Failure & Recovery QA — Apex Clip Scale (Enterprise Audit)

- Date: 2026-12-03, ~05:38–06:08 UTC (11:08–11:38 IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Workstream: FAILURE & RECOVERY TESTING only. Audit only — no code fixed, nothing deployed, no production data modified, no real payouts triggered, no global `update-all-views` run.
- Method: live API / edge-function / PostgREST tests with isolated test accounts (`ent-fail-*`). No mocks. Nothing marked passed without executing it. Raw log: `/tmp/entfail/results.jsonl` (ephemeral scratch on this VM; every material result is copied into this report).
- Prior work read first and built on (not redone): `QA-AUDIT-REPORT.md`, `QA-EDGE-CASES.md` (82 tests), `QA-BACKEND-DB.md`. Where this audit re-tests a prior finding it says so; new tests are the ones the prior audits did not cover (concurrent approve, concurrent process-payout approve, exact-budget exhaustion, interrupted-payout lock inspection, global-payout validity, scraper-timeout stall/recovery at API level, signed-out-token writes, post-fix re-verification).

## 0. Version anchoring — READ FIRST: a DB migration landed mid-audit

The frontend and repo did **not** change during this audit, but the **database did** — the parallel fix agent applied a SQL migration live mid-audit. Findings below are anchored to whether they were tested before or after that apply, because several verdicts flipped.

- **Audit start (05:38 UTC):** live bundle `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e`; git HEAD `3ce059f`.
- **Audit end (06:08 UTC):** live bundle `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e` (unchanged); git HEAD `3ce059f` (unchanged; working tree dirty with the fix agent's uncommitted changes).
- **Mid-audit DB apply (~05:59–06:02 UTC):** the fix agent's `supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql` was applied to the live database. Evidence for the timing: at 05:55 my final insert failed on the new `trg_final_screenshots_required` trigger (already live); at 05:53–05:59 every global payout via the API failed with the generic error (the 42702 bug the file diagnoses); at 06:00:27 a direct-SQL global payout succeeded; at 06:02 a fresh `pg_get_functiondef` showed `accounting_request_payout` now contains the file's `sum(pay.amount)` qualification and `QA-SQL FIX` comment, which the ~06:00 read did **not** contain. So the apply happened in stages or in full between ~05:59 and ~06:02 UTC. Anything marked **pre-fix** below was observed before that window; anything marked **post-fix** after it.
- **Scraper state at test time (Test 7, 06:05 UTC):** local scraper `http://127.0.0.1:8080/health` → **connection refused** (down); public scraper `https://amplify-scraper.shares.zrok.io/health` → 200 `{"ok":true}`. Fetches still succeeded via the public scraper. The local scraper was NOT restarted by this audit (per task).

## Verdict up front

**Failure handling is strong in the money core; recovery is manual-only; session revocation is the open hole.** Concurrent and duplicate money operations cannot double-credit anywhere (approve, process-submission, refresh-views, request-payout, process-payout approve/paid — all resolve to exactly one winner). Budget exhaustion caps exactly, auto-completes, and now surfaces the budget reason. The interrupted-payout lock works exactly (pending→locked→paid, once). Campaign completion auto-rejects pending clips with reason, flag, and notification, and the new submit gate blocks further submissions. A stalled clip is recoverable via Reprocess — but only if the client waits out the ~27–39 s fetch; nothing recovers it server-side.

**New findings: 1 High (fixed mid-audit), 1 Medium, 1 Low/Medium (mechanism unproven), 2 Low/Info.** The High is the global-payout 42702: **every global (non-campaign) payout requested through the API failed** until the mid-audit migration fixed it — the global payout path had never worked live. The Medium is new and open: **a signed-out token can still WRITE via PostgREST** (a submission row was inserted with a logged-out token) — E4's read-only form, now proven for writes.

**First-audit bugs verified FIXED live during this audit:** B-BE-01 (screenshots enforced at insert + review), E1 (partial campaign payouts now honored), E7 (budget reason surfaces), B-BE-02 submit gate (new submissions to completed/expired campaigns rejected at insert), B-BE-05 (notifications now sent on approve/reject/final-review/auto-reject/payout-request), B-BE-10 (`payout_rejected` type), B-BE-11 global half (rejected global payout is re-requestable). B-BE-11 campaign half is still a dead end by design (disqualification), but now fails with the specific disqualification message instead of the generic overlap error.

**Counts:** 44 sub-tests — 35 pass, 6 fail (3 of the 6 were fixed mid-audit by the migration), 2 blocked/masked, 1 info. Plus 8 first-audit fixes re-verified as fixed.

## Test users / fixtures (all `ent-fail-`, test data only)

| User | Email | ID |
|---|---|---|
| Creator C1 | ent-fail-creator-20261203@example.com | `256fcebc-a9c7-4ff2-a066-2aa015241641` |
| Creator C2 | ent-fail-creator2-20261203@example.com | `246db29b-70e5-43a6-83d9-04eb7ed5da25` |
| Creator C3 | ent-fail-creator3-20261203@example.com | `d2d5b08d-4b56-4fed-8741-d81743b271e6` |
| Creator C4 | ent-fail-creator4-20261203@example.com | `b934612b-896f-4d95-b373-1c39912da76f` |
| Admin A | ent-fail-admin-20261203@example.com | `755037c5-dc5d-4f9f-b854-af6fdab28129` (role `admin`) |

Temp password for all test accounts (throwaway, test-only): `EntFail#20261203`. Verified social accounts: C1 TikTok `@zachking` (`f7a15eee-60c8-4c0f-a215-d60baec349ca`), C1 Instagram `@instagram` (`12dcb157-4a76-46fa-8ba8-41af56a06524`), C2 TikTok `@zachking` (`3fa281f0-cea9-45fb-8452-5ef41b3db1fc`), C3/C4 TikTok `@zachking` (rows created in-test; see inventory). Videos used are public Zach King TikToks (fresh IDs from ReefAPI, never processed before this audit except where noted) and the public Instagram reel `instagram.com/reel/DgLBIFYxY4O/` (107.9M views). Campaigns: 12 × `ENT-FAIL *`, all $1/1,000 views, min_views 1 (see inventory).

---

## Test 1 — Expired / invalid auth mid-flow

Preconditions: C1 signed in; JWT `exp−iat` = 3600 s (decoded from the token; `jwt_exp` 3600 confirmed). No JWT secret is exposed by the Management API (`config/auth` has no `jwt_secret`), so no expired token could be minted — see FR-1.8 (blocked).

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-1.1 | PostgREST `GET /profiles?id=eq.<C1>` with the token **after `POST /auth/v1/logout` → 204** | 401 / empty | **200, profile row returned** | **FAIL** — E4 re-confirmed |
| FR-1.2 | `fetch-tiktok-views` with the signed-out token | 401 | 401 `Unauthorized` (3.13 s) | PASS |
| FR-1.3 | `request-payout` with the signed-out token | 401 | 401 `Unauthorized` (1.05 s) | PASS |
| FR-1.4 | `calculate-earnings` (approve) with the signed-out token | 401 | 401 `Unauthorized` (1.21 s) | PASS |
| FR-1.5 | PostgREST `POST /submissions` (real clip row, MAIN campaign) with the signed-out token | 401 / rejected | **201 — row `970a18d5-86df-4f64-88a7-e8b6fe5f006c` created**, status pending, views 0, earnings $0.00 | **FAIL — NEW (FR-NEW-2)** |
| FR-1.6 | Tampered token (last 2 signature chars flipped): edge fetch + PostgREST profile read | 401 both | Edge 401 `Unauthorized`; PostgREST 401 `PGRST301 No suitable key or wrong key type` | PASS |
| FR-1.7 | Two sessions of C1 (TA, TB): sign out TA, test TB on edge 20 s later (T-EDGE-52 re-check) | TB unaffected | **TB → 401 on edge functions**; TB still 200 on PostgREST profile read. Caveat: TB's pre-logout probe timed out client-side at 30 s (transport timeout, not a 401), so TB's working before-state is inferred from its fresh sign-in, not proven in this run. Second observation of the same shape in this audit: a creator token proven working on edge at 05:43:25 returned 401 by 05:44:40 with no logout in between — the only intervening event was a logout+re-sign-in of the same user minutes earlier. See FR-NEW-3. | **FAIL** — E4/T-EDGE-52 re-confirmed |
| FR-1.8 | Call submit/refresh with a genuinely **expired** token | 401 both paths | **BLOCKED** — no JWT secret available via the Management API to mint an expired JWT; natural expiry is 3600 s and waiting it out is not feasible in this audit. | BLOCKED |

**Test 1 conclusion:** edge functions enforce revocation (401 everywhere, including money calls); PostgREST enforces nothing — a signed-out token keeps reading **and writing** until its 1-hour expiry. The write case (FR-1.5) is new: a logged-out session can still create a money row (a pending submission) for up to an hour after logout. Logout also appears to kill *other* sessions' edge tokens (FR-1.7/FR-NEW-3).

## Test 2 — Duplicate requests (sequential + rapid re-send)

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-2.1 | `calculate-earnings` approve, same clip, twice in rapid succession (clip `bb9574a3…`, 5,000 views) | 1×200 + 1×409, wallet +$5 once | 200 `earnings: 5` then 409 `Only pending clips can be approved`; wallet $5→$10 total, unchanged by the resend | PASS |
| FR-2.2 | `process-submission`, same clip + **same assertion**, twice sequentially (clip `307386f2…`, 22.1M views) | 1×200 + 1×409, row processed once | 200 `views 22100000, earnings $100.00` (capped to PROC $100 budget) then 409 `Only newly created pending submissions can be processed`; row unchanged (pending, 22.1M views, $100) | PASS |
| FR-2.3 | `request-payout` (campaign), same campaign+amount, twice in rapid succession (PAYOUT campaign, $10) | 1×200 + 1×409, one payout, wallet locks once | 200 payout `f3d36fed…` $10 pending, then 409 `A payout already exists for this campaign or overlaps an active global request`; wallet pending $114→$104, locked $0→$10 | PASS |
| FR-2.4 | `process-payout` `paid`, same payout, twice sequentially (payout `f3d36fed…`) | 2nd returns `already_processed:true`, wallet unchanged | 200 `status: paid` then 200 `status: paid, already_processed: true`; wallet pending $104 / locked $10 / paid $10 identical after both | PASS |

**Test 2 conclusion:** all sequential re-sends resolve to exactly one effect. No double credit anywhere.

## Test 3 — Concurrent updates

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-3.1 | Two **simultaneous** `calculate-earnings` approves on the same pending clip (clip `3bf886ba…`, 5,000 views) — *new: prior audits tested approve twice only sequentially* | Exactly one 200, wallet +$5 once | 1×200 `earnings: 5` + 1×409 `Only pending clips can be approved` (2.58 s / 3.27 s); wallet $0→$5; row approved $5.00 | PASS |
| FR-3.2 | Two **simultaneous** `process-submission` calls with the **same assertion** on one clip (clip `48480513…`, 13.1M views) — *new: prior burst used fresh assertions per call* | Exactly one 200, one row processed once | 1×200 `views 13100000, earnings $100.00` + 1×409 `Submission has already been processed`; row pending, 13.1M views, $100 once | PASS |
| FR-3.3 | Two **simultaneous** `refresh-views` on the same approved clip (clip `4749832b…`, 7.5M views, $90) | No double credit; wallet unchanged | 2×200, both `earnings: 90, verified_views: 7500000` (25.9 s / 28.1 s); wallet $100 pending unchanged; row unchanged. Note: `refresh-views` is **admin-only** — as creator it returns 403 `Forbidden` (live token, verified); the concurrent run used the admin token. This differs from QA-EDGE T-EDGE-45, which reported 2×200 without stating the caller — presumably admin there too. See FR-NEW-4. | PASS |
| FR-3.4 | Two **simultaneous** `process-payout` `approve` on the same pending payout (payout `e9087893…`, $10) — *new: prior audit tested this only sequentially* | Exactly one 200 | 1×200 `status: approved` + 1×409 `Payout has already been processed or is not in the required status`; wallet unchanged (pending $104 / locked $10 / paid $10) | PASS |

**Test 3 conclusion:** every concurrent money race resolves to exactly one winner with no double effect. The only wrinkle is FR-3.3's role gate (creators cannot refresh at all — 403 by design per the code).

## Test 4 — Budget exhaustion mid-flow

Two disposable $2-budget campaigns. Wallet snapshots taken before/after every step (see reconciliation note in Test 5).

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-4.1 | BUDGET-OVER: approve clip `05c0056f…` with 5,000 views (raw $5.00) against a $2 budget | Capped to $2, campaign auto-completes | 200 `earnings: 2`; campaign `completed`, `spent_budget: 2.00`; wallet pending $100→$102 | PASS |
| FR-4.2 | BUDGET-OVER: the second pending clip after exhaustion | Auto-rejected, $0, no half-credit | Clip `41d54088…`: `rejected`, $0.00, `auto_rejected: true`, reason `Campaign ended before review` | PASS |
| FR-4.3 | BUDGET-OVER: approve the second clip after exhaustion | Safe failure with a **budget** reason | 409 **`Campaign budget is exhausted`** (2.3 s); wallet unchanged ($102). **E7 is fixed** — the first audit's `Only pending clips can be approved` masking is gone. | PASS |
| FR-4.4 | BUDGET-EXACT: approve clip `f896bc26…` with exactly 2,000 views (= $2.00, exactly the budget) | Exact credit + auto-complete at exact exhaustion | 200 `earnings: 2`; campaign `completed`, spent $2.00; wallet $102→$104; second clip auto-rejected | PASS |
| FR-4.5 | BUDGET-EXACT: approve the second clip after exact exhaustion | Safe failure, budget reason | 409 `Campaign budget is exhausted`; wallet unchanged ($104) | PASS |
| FR-4.6 | Reconciliation after each step (wallet pending vs campaign spent vs row status) | All agree, no half-credit | After FR-4.1: wallet $102, spent $2.00, row approved $2. After FR-4.4: wallet $104, spent $2.00, row approved $2. No clip left half-credited. | PASS |

**Test 4 conclusion:** budget exhaustion is exact in both directions (over-cap and exact-exhaustion boundary), auto-complete fires, the next approval fails safely *with the budget reason*, and no clip is left half-credited.

## Test 5 — Partial transaction failure / reconciliation / over-balance

Reconciliation: after each of C2's three $5 approves in `ENT-FAIL C2-GLOBAL`, wallet pending == campaign spent == expected ($5/$10/$15) — all agreed exactly.

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-5.1 | Global payout $0 (C2, $15 approved, no final) | 400 | 400 `Invalid request fields` | PASS |
| FR-5.2 | Campaign payout $0 (C2, no final) | 400 | 400 `Invalid request fields` | PASS |
| FR-5.3 | Campaign payout $999,999 with no approved final (C2) | 409, specific reason | 409 `Final analytics approval required before payout` | PASS |
| FR-5.4 | Global payout $999,999 (C2, $15 approved, no final) — **pre-fix, 05:53 UTC** | 409, specific insufficient-balance reason | 409 **generic `Accounting operation failed`**; wallet untouched (no partial credit) | **FAIL (pre-fix)** — the 42702 bug (FR-NEW-1) |
| FR-5.5 | Global payout $10 (C2, $15 approved, no final) — **pre-fix** | 409 specific (no final) or 200 | 409 **generic `Accounting operation failed`**; wallet untouched | **FAIL (pre-fix)** — same 42702 bug |
| FR-5.6 | Global payout $999,999 (C1, approved final $10 in place) — **pre-fix, 05:57 UTC** | 409, specific insufficient reason | 409 **generic `Accounting operation failed`**; wallet untouched | **FAIL (pre-fix)** — same 42702 bug |
| FR-5.7 | Global payout $999,999 (C3, approved final $10, no payouts) — **pre-fix, 05:59 UTC** | 409, specific insufficient reason | 409 **generic `Accounting operation failed`**; wallet untouched | **FAIL (pre-fix)** — same 42702 bug |
| FR-5.8 | Global payout $10 (C4, approved final $10, no payouts) — **post-fix, 06:03 UTC** | 200, $10 locked | **200** payout `d763977e…` $10 pending; wallet pending $10→$0, locked $0→$10 | PASS (post-fix) |
| FR-5.9 | Global payout $999,999 (C4, after a $10 global payout is pending) — post-fix | 409 overlap (masked) | 409 `A payout already exists for this campaign or overlaps an active global request` — the over-balance branch is masked by the pending payout, so the post-fix specific insufficient-balance message is still **unproven** | BLOCKED (masked) |

**Test 5 conclusion:** reconciliation after every approve is exact; $0 and campaign over-balance rejections are safe and specific. The global payout path was broken pre-fix (FR-NEW-1) and works post-fix; the post-fix over-balance *message* could not be isolated because a pending payout blocks the probe.

## Test 6 — Interrupted payout

PAYOUT campaign (C1): 2 clips approved $5+$5, final `4d0faa3b…` approved baseline $10 / earnings $10.

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-6.1 | Request campaign payout $10 → approve as admin, do **NOT** mark paid | Wallet stays locked: pending −$10, locked +$10, paid $0; payout `approved` | Request 200 payout `f3d36fed…` $10 pending; wallet $114→$104 pending, $0→$10 locked. Approve 200 `status: approved`; wallet unchanged (pending $104 / locked $20 incl. REJ payout / paid $0); payout row `approved`, $10. Not paid, not double-available. | PASS |
| FR-6.2 | Then mark paid | pending→locked→paid exactly once | `paid` 200 `status: paid`; wallet pending $104 / locked $20→$10 / paid $0→$10; payout row `paid` $10 | PASS |
| FR-6.3 | Re-request after paid | 409 | 409 `A payout already exists for this campaign or overlaps an active global request` | PASS |
| FR-6.4 | REJ campaign: request $10, then **reject** as admin (after concurrent approve, FR-3.4) | Full reversal: locked released, clips + final zeroed, disqualification row | Reject 200 `status: rejected`; wallet locked $10→$0, paid stays $10; payout `rejected` $10; final `0dcfbf25…` → `rejected`, $0; both clips → `rejected`, $0; disqualification row created (`user_id` C1, `campaign_id` REJ, `payout_id` `e9087893…`) | PASS |
| FR-6.5 | Re-request after a **rejected campaign** payout (B-BE-11 re-check) | 409 (known dead end) | 409 — but now with the specific message **`You are disqualified from this campaign`** (previously the generic overlap message). Outcome unchanged (no re-request path), reason now surfaced. | **CONFIRMED (B-BE-11, campaign half)** |
| FR-6.6 | Re-request after a **rejected global** payout (C3: global payout `4f9c2a0d…` rejected by admin, funds returned pending $10 / locked $0) | 409 pre-fix (B-BE-11) / 200 post-fix | **200** — new payout `42d2b577…` $10 pending; wallet pending $10→$0, locked $0→$10. **B-BE-11 global half is FIXED live.** | PASS (post-fix) |

**Test 6 conclusion:** the interrupted payout stays locked (not paid, not double-available) and converts to paid exactly once; rejection fully reverses the campaign (clips, final, disqualification); a rejected global payout is now re-requestable, a rejected campaign payout still is not (by design — disqualification).

## Test 7 — Scraper slow / unreachable; stalled submission; Reprocess recovery

No restart was performed by this audit (per task). Local scraper was down at test time (connection refused); public scraper healthy — fetches ran against the public scraper.

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-7.1 | `fetch-instagram-views`, real reel `DgLBIFYxY4O`, **10 s client timeout** | Bounded error / fast fail / stale data (one of them) | **Client-side timeout** (10.28 s, no HTTP response). No error body, no stale data — the caller just hangs until its own timeout. | PASS (characterization; matches E5) |
| FR-7.2 | `fetch-instagram-views`, nonexistent reel, **10 s client timeout** | Bounded error | **Client-side timeout** (10.23 s). Prior audit measured 83.7 s to fail server-side; there is still no fast-fail. | PASS (characterization; matches E5) |
| FR-7.3 | Insert submission for the reel (PROC campaign) while the fetch is slow; poll the row immediately and 30 s after the aborted fetch | Row recovers / errors visibly | Row `5c4d77b6…` stays **pending, 0 views, $0.00** immediately and 30 s later. **Nothing recovers it server-side — there is no background job.** This is the B-CRIT-01 shape reproduced at API level. | **FAIL** — stall persists without user action |
| FR-7.4 | Reprocess recovery (UI's Reprocess = `process-submission` again for the same row), with a **long** client timeout | Row recovers with real views | Fetch 27.38 s → 107,930,636 views + assertion; process → 409 `This campaign only accepts clips from: tiktok` — the PROC campaign is TikTok-only and the row is an Instagram clip (my fixture error; the platform rule itself worked correctly). Retried on a fresh Instagram campaign (FR-7.5). | INCONCLUSIVE (fixture error) |
| FR-7.5 | Reprocess recovery, corrected fixture (new `ENT-FAIL IG` campaign, same reel) | Row recovers | Fetch 27.17 s → 107,931,190 views + assertion; process **200** `views 107931190, earnings $100.00`; row `1e55e513…` pending with 107.9M views / $100 estimate. **Recovery works when the client waits out the fetch.** | PASS |

**Test 7 conclusion:** a slow fetch looks like a hang to any client with a short timeout, and the resulting stalled row sits at 0/0 indefinitely with no server-side recovery — but Reprocess *does* recover it end-to-end when given a long enough timeout (27 s here, 39 s in the prior audit). The defect is the missing client timeout/progress (B-CRIT-01), not an unrecoverable server state.

## Test 8 — Stale / duplicate final submissions

FINAL campaign (C1): 4 clips approved $5 each = $20 baseline.

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-8.1 | Insert final #1 (tracked 20,000, both screenshots — now required, see B-BE-01) | 201 | 201 final `a2a080c7…` | PASS |
| FR-8.2 | Insert final #2, same campaign+clipper, different tracked_views (99,999) | 409, first unaffected | 409 `duplicate key value violates unique constraint "final_submissions_campaign_id_user_id_key"` — raw Postgres constraint name leaked to the caller (same class as B-MED-01; see FR-NEW-5). First final unchanged: `submitted`, tracked 20,000, $0. | PASS (with Low note) |
| FR-8.3 | Admin review-approve final #1 (verified 20,000) | 200, baseline $20 / earnings $20 | 200 `baseline: 20, earnings: 20, capped_to_baseline: false` | PASS |
| FR-8.4 | E1 re-check: request campaign payout $999,999 against final $20 | 409, specific insufficient reason | 409 **`Insufficient available balance`** | PASS (E1 fixed) |
| FR-8.5 | E1 re-check: request campaign payout **$10 of $20** (partial) | Payout $10 (fixed) — not $20 (old bug) | **200, payout `ad497d7c…` amount $10.00 pending**; wallet pending $124→$114 (only $10 locked). **E1 is FIXED live.** | PASS |

**Test 8 conclusion:** duplicate finals are rejected and the first is untouched; partial campaign payouts now work exactly as requested.

## Test 9 — Campaign completion during pending review

COMPLETE campaign (C1): one pending clip `02f4b1dd…` (unprocessed, 0 views — see note), then admin completes the campaign.

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| FR-9.1 | Complete the campaign with a pending clip | Clip auto-rejects with reason + $0 + flag | Clip → `rejected`, earnings $0.00, `auto_rejected: true`, reason `Campaign ended before review`; campaign `completed`, spent $0.00 | PASS |
| FR-9.2 | Wallet after completion | Unchanged (no approved earnings to reverse) | Pending $114 / locked $10 / paid $10 before and after | PASS |
| FR-9.3 | Creator notification for the auto-reject | Notified | New `submission_rejected` / `Clip Auto-Rejected` notification: "Your clip in ENT-FAIL COMPLETE was auto-rejected because the campaign ended before review." (rejection notifications 2→3). **B-BE-05 completion notification is FIXED live.** | PASS |
| FR-9.4 | Submit a new clip into the completed campaign | Rejected at insert | **400** `Campaign is closed or has ended; new submissions are not accepted` (trigger `trg_submission_campaign_open`). **B-BE-02 submit gate is FIXED live.** | PASS |
| FR-9.5 | Approve the auto-rejected clip | 409 | 409 `Only pending clips can be approved` (correct here: spent $0 < budget $100, so no budget reason applies) | PASS |
| FR-9.6 | Process the auto-rejected clip | 409 | 409 `Only newly created pending submissions can be processed` | PASS |

Note on FR-9.1: the pending clip was unprocessed (0 views) because the video I chose had already been approved in the FINAL campaign and the H-04 cross-campaign guard correctly blocked processing it (`This clip has already been processed`). The auto-reject behavior is independent of that; the clip still carried a pending review state when the campaign completed.

**Test 9 conclusion:** completion during pending review resolves cleanly — auto-reject with reason/flag/notification, no further submits, no further approve/process, wallet untouched.

---

## New findings

| ID | Severity | Title | Evidence |
|---|---|---|---|
| FR-NEW-1 | **HIGH — fixed mid-audit** | **Global (non-campaign) payouts could never be requested through the API: every attempt died with the generic error (Postgres 42702, ambiguous `sum(amount)` in `accounting_request_payout`)** | FR-5.4/5.5/5.6/5.7: 4× 409 `Accounting operation failed` across 3 users (C1/C2/C3), 05:53–05:59 UTC, including a fully eligible $10 request (approved final, $10 pending, no payouts). The fix agent's migration diagnoses it exactly (unqualified `sum(amount)` — `amount` is both a PL/pgSQL variable and a `payouts` column) and qualifies it to `sum(pay.amount)`. Post-fix (06:03 UTC): C4's clean global $10 → 200 (FR-5.8); live function now contains the fix. Note: a direct-SQL call of the same RPC at 06:00:27 succeeded, so the 42702 appears to be specific to the PostgREST/edge invocation path (or the apply landed between the two calls) — the API-facing failure itself is proven regardless. The global path had never been live-tested before this audit (QA-BACKEND-DB explicitly left it unrun). |
| FR-NEW-2 | **MEDIUM — open** | **A signed-out token can still WRITE via PostgREST, not just read (E4 extended)** | FR-1.5: after `logout` → 204, `POST /submissions` with the dead token returned **201** and created row `970a18d5…` (pending, MAIN campaign). E4 proved reads survive logout; this proves writes do too, for up to the 1-hour JWT lifetime. Edge functions correctly 401 the same token. |
| FR-NEW-3 | **LOW/MEDIUM — open, mechanism unproven** | **Logging out one session kills other sessions' edge tokens — including, once, a session created AFTER the logout** | FR-1.7: session TB 401'd on edge 20 s after session TA's logout (T-EDGE-52 re-confirmed, with the caveat that TB's pre-logout probe timed out rather than returning 200). Separately, a creator token proven working on edge at 05:43:25 was dead by 05:44:40 with no logout in between; the only preceding event was a logout+re-sign-in of the same user. A controlled idle test (fresh token, 2 min idle, no logout) stayed valid, and a refresh-grant flow works with the old token surviving — so this is not spontaneous expiry. Likely an async/revocation-window effect of GoTrue logout; needs a dedicated retest with token `jti`/`iat` tracking before a fix is attempted. |
| FR-NEW-4 | **INFO** | **`refresh-views` is admin-only (creator → 403); QA-EDGE T-EDGE-45's creator-refresh 200s are unexplained** | FR-3.3: creator call with a live token → 403 `Forbidden`; admin call → 200. The code requires `admin`/`platform_admin`. T-EDGE-45 reported 2×200 without stating the caller — most likely it called as admin. Not a product bug on current evidence; needs a one-line clarification, not a fix. |
| FR-NEW-5 | **LOW — open** | **Duplicate-final 409 leaks the raw Postgres constraint name** | FR-8.2: `duplicate key value violates unique constraint "final_submissions_campaign_id_user_id_key"`. Same class as B-MED-01 (submit flow). The duplicate is correctly blocked; only the message leaks internals. |

Environment note (not a product bug): the **local** views-scraper was down (connection refused on `127.0.0.1:8080/health`) during Test 7 while the public scraper was healthy; fetches succeeded via the public scraper. Worth a restart/health check of the local scraper, but no product code is implicated.

## First-audit bugs re-verified as FIXED live (not new findings)

| Finding | Evidence in this audit |
|---|---|
| B-BE-01 (HIGH) screenshots | Final insert without screenshots → 400 `Final submission requires both a demographics screenshot and an account analytics screenshot` (new trigger `trg_final_screenshots_required` / `guard_final_screenshots_required`, read from the live DB). Insert with both → 201; review-approve works. |
| E1 (HIGH) payout amount | FR-8.4/8.5: $999,999 → 409 `Insufficient available balance`; $10 of $20 → payout $10.00 exactly. Live RPC contains the E1 fix comment. |
| E7 (LOW) budget reason | FR-4.3/4.5: post-exhaustion approve → 409 `Campaign budget is exhausted` (was: `Only pending clips can be approved`). |
| B-BE-02 (HIGH) submit gate | FR-9.4: insert into completed campaign → 400 `Campaign is closed or has ended; new submissions are not accepted` (trigger `trg_submission_campaign_open`). Note: automatic completion on `end_date` is still only the callable `complete_expired_campaigns()` RPC — no scheduler was verified; the gate + manual completion path is what was proven. |
| B-BE-05 (MEDIUM) notifications | C1 notification tally at end: `submission_approved` ×10, `submission_rejected` ×3 (incl. auto-rejects), `final_submission_approved` ×3, `payout_requested` ×3, `payout_approve` ×2, `payout_paid` ×1, `payout_rejected` ×1. Approve/reject/final-review/auto-reject/payout-request all notify now. |
| B-BE-10 (LOW) notification type | Reject notification is type `payout_rejected` (was `payout_reject`). |
| B-BE-11 (LOW/MEDIUM) global half | FR-6.6: rejected global payout re-requested successfully (200). Campaign half still dead-ends by design, now with the specific disqualification message (FR-6.5). |
| B-BE-06 / B-BE-07 (data) | Present as corrections in the applied migration file (harvishreddy4 wallet → $500.00; spent_budget recompute for all campaigns). **Not independently re-verified by this audit** — the file states they were verified 2026-12-03. |

## Blocked / inconclusive

- **FR-1.8 (expired token):** blocked — the Management API does not expose the JWT secret, so an expired JWT cannot be minted; natural expiry is 3600 s. The sign-out and tampered-token cases are covered instead.
- **FR-5.9 (post-fix global over-balance message):** masked — once a global payout is pending, the overlap check fires before the balance check, so the post-fix specific insufficient-balance message for global payouts is still unproven (pre-fix it was provably generic because of the 42702).
- **FR-7.4 (first Reprocess attempt):** inconclusive by fixture error (Instagram clip in a TikTok-only campaign); redone correctly as FR-7.5 (pass).
- **FR-1.7 caveat:** session B's pre-logout working state was not proven (its probe timed out client-side); the cross-session kill is therefore a re-confirmation with a caveat, not a clean proof.

## Wallet reconciliation (final state, all test users)

| User | Pending | Locked | Paid | Accepted earnings check |
|---|---|---|---|---|
| C1 `256fcebc…` | $114.00 | $10.00 | $10.00 | $134.00 = MAIN $100 + BUDGET-OVER $2 + BUDGET-EXACT $2 + PAYOUT final $10 (paid) + FINAL final $20 (of which $10 locked in pending payout `ad497d7c…`); REJ $0 after rejection. Pending+locked+paid = $134.00 ✓ |
| C2 `246db29b…` | $15.00 | $0 | $0.00 | 3 × $5 approved clips, no final, no payouts ✓ |
| C3 `d2d5b08d…` | $0.00 | $10.00 | $0.00 | Final $10; global payout `42d2b577…` pending $10 ✓ |
| C4 `b934612b…` | $0.00 | $10.00 | $0.00 | Final $10; global payout `d763977e…` pending $10 ✓ |

Pending estimates that are **not** wallet money (correctly): PROC clips `307386f2…` + `48480513…` ($100 each, capped estimates), IG clip `1e55e513…` ($100 estimate). No test payout was ever marked paid except `f3d36fed…` ($10, test-only). No real-user data was modified; no real payouts triggered.

## Test data inventory (DO NOT delete until authorized cleanup)

**Users (5):** C1 `256fcebc-a9c7-4ff2-a066-2aa015241641`, C2 `246db29b-70e5-43a6-83d9-04eb7ed5da25`, C3 `d2d5b08d-4b56-4fed-8741-d81743b271e6`, C4 `b934612b-896f-4d95-b373-1c39912da76f`, admin `755037c5-dc5d-4f9f-b854-af6fdab28129` (roles: creator + admin; `user_roles` row `f010caeb-6fc1-48fc-b296-82eb053c6b11`).

**Campaigns (12, all `ENT-FAIL *`, created_by the test admin):**
- MAIN `9a1ea7b1-83f7-4941-abb3-0ded39ec9aaa` ($100, completed, spent $100.00)
- BUDGET-OVER `f19e6dc6-c297-4348-9adb-4ac49b23de19` ($2, completed, spent $2.00)
- BUDGET-EXACT `cdd01764-cc94-4d10-8eee-a2144785d1e0` ($2, completed, spent $2.00)
- PAYOUT `7cb26322-9888-4f32-a007-40981ed7b4d1` ($100, active, spent $10.00)
- REJ `8c161ea3-6566-452c-a9ea-bc3f1033566c` ($100, active, spent $0.00 — disqualified)
- FINAL `8da74302-274e-4304-baa7-1d2716da2295` ($100, active, spent $20.00)
- COMPLETE `395074b9-f909-43fb-971f-03554e143145` ($100, completed, spent $0.00)
- C2-GLOBAL `a1f67bf1-725b-4ce6-beac-4c8f1b589088` ($100, active, spent $15.00)
- PROC `8612bcc8-1b6e-46a8-ad68-07d57d49777d` ($100, active, spent $0.00)
- C3-GLOBAL `b673c571-5802-4edc-9aa8-666566e4dcfb` ($100, active, spent $10.00)
- C4-GLOBAL `8367a66c-05ca-4fdb-9c13-b6fff44fb5b9` ($100, active, spent $10.00)
- IG `62c950e7-af44-4dcc-833b-72b4e8d996f1` ($100, active, spent $0.00)

**Social accounts (verified, admin-set):** C1 TikTok zachking `f7a15eee-60c8-4c0f-a215-d60baec349ca`; C1 IG instagram `12dcb157-4a76-46fa-8ba8-41af56a06524`; C2 TikTok zachking `3fa281f0-cea9-45fb-8452-5ef41b3db1fc`; C3/C4 TikTok zachking rows (created in-test; IDs in `/tmp/entfail/results.jsonl`, `create_c3`/`create_c4` steps — C3's row id was not captured in the log line; look up by user_id before cleanup).

**Submissions (29):**
- C1 (22): `970a18d5-86df-4f64-88a7-e8b6fe5f006c` (MAIN, rejected/auto, 0/0 — the signed-out-token insert, FR-1.5); `3bf886ba-7c0d-48f6-98e1-79ce24ad688e` (MAIN, approved $5); `bb9574a3-fd94-4fe5-ac15-540c859bb8ba` (MAIN, approved $5); `4749832b-aa4c-417a-859c-ca22dd643962` (MAIN, approved $90); `245f7416-7b0c-467c-b617-fd7df5942cf3` (MAIN, rejected/auto, 0/0); `307386f2-5301-4c29-9cd0-602ad42b2045` (PROC, pending, 22.1M views, $100 est.); `48480513-c905-4a41-b95b-2be609995c96` (PROC, pending, 13.1M views, $100 est.); `05c0056f-a083-48e3-9e14-2740d599815f` (BUDGET-OVER, approved $2); `41d54088-974f-493e-b726-1f9f41d6ab3c` (BUDGET-OVER, rejected/auto, $0); `f896bc26-98c1-486f-a9e5-b416640cae6b` (BUDGET-EXACT, approved $2); `931bf01f-78ec-4cdb-a882-135517a948bc` (BUDGET-EXACT, rejected/auto, $0); `a646448a-bfbe-4a12-8eda-dc9ec6a98b22` (PAYOUT, approved $5); `007118b6-27d3-4447-9041-991a5e2b2139` (PAYOUT, approved $5); `61e2cfd6-fb37-4f04-b911-8969d5f869d6` (REJ, rejected $0 — was approved $5, zeroed by payout reject); `ddea5a6c-1f0d-4c38-9a50-46eee23fa52f` (REJ, rejected $0 — same); `f3ca8186-fbdc-4f8b-9744-923fb8447951` (FINAL, approved $5); `ce7081f2-ec14-4229-9c32-49fdf8d26071` (FINAL, approved $5); `184c991b-c4ce-4d28-9cea-c2ddb9e6e246` (FINAL, approved $5); `230cbe42-2519-46de-bdd4-d6e142a6d842` (FINAL, approved $5); `02f4b1dd-1333-464a-a1fb-a77f7f67b99d` (COMPLETE, rejected/auto, 0/0); `5c4d77b6-7760-4228-a660-416b99053f0c` (PROC, pending, 0/0 — Instagram clip in a TikTok-only campaign, cannot process); `1e55e513-de31-45d6-86cd-4c71fd6ae50c` (IG, pending, 107,931,190 views, $100 est.).
- C2 (3): `ef9b5998-b75a-4718-8ca1-456f44ea9f0e`, `4e832960-99dd-4cb3-a2f9-5458f3443a41`, `59f1d887-30a6-4eaf-bc4f-b3d111423db1` (all C2-GLOBAL, approved $5).
- C3 (2): `f0f55287-e3b2-4f6e-9fdc-edc90947b7e8`, `8b1716a1-6daa-471b-811e-42e8221780ce` (C3-GLOBAL, approved $5).
- C4 (2): `cb8bb6a8-9b5b-4b46-b1d2-d85075902fdf`, `f66e7434-ece9-416d-b2ae-3f114f735f88` (C4-GLOBAL, approved $5).

**Final submissions (5):** `4d0faa3b-5d51-46f7-a83a-567df9da2b99` (PAYOUT, paid $10); `0dcfbf25-1ac8-44f7-8288-3f19196555d6` (REJ, rejected $0); `a2a080c7-0a5f-46a5-83d3-de53c480d07c` (FINAL, approved $20); `5e76e0ed-9504-4513-9d8f-2f8387628b4b` (C3-GLOBAL, approved $10); `20fc69a6-66e7-4922-a05d-ae08c1e11b4e` (C4-GLOBAL, approved $10).

**Payouts (7, all test-only, none real):** `f3d36fed-2ab9-41e2-bb5e-12d8e52f94db` (PAYOUT, $10, **paid**); `e9087893-7bee-43e9-8e8b-f2dacd9dd562` (REJ, $10, **rejected**); `ad497d7c-fb70-40cd-9a51-0ca96ea6e077` (FINAL, $10, **pending**); `4f9c2a0d-d21f-4e7e-9b31-98629a345875` (C3 global, $10, **rejected** — created via direct SQL during diagnosis, then admin-rejected); `42d2b577-e54e-4fbc-ad88-6bf3d584bd1e` (C3 global, $10, **pending**); `d763977e-5833-4827-87c8-cf14ea08518d` (C4 global, $10, **pending**).

**Other rows:** disqualification C1 × REJ (payout `e9087893…`); notifications for C1/C3/C4 (submission_approved ×10, submission_rejected ×3, final_submission_approved ×3, payout_requested ×3, payout_approve ×2, payout_paid ×1, payout_rejected ×1 for C1; plus C3/C4 rows); admin_logs for the test admin (approvals, final reviews, payout processing). Two pending payouts (`ad497d7c…`, `42d2b577…`, `d763977e…`) hold $10 each locked in their wallets — reconcile via the payout flow (approve/paid or reject), not a raw delete.
