# H — Reliability & Chaos (Division 8) — Unicorn Audit, Workstream D

- **Date:** 2026-12-03, ~06:28–06:38 UTC (11:58–12:08 IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- **Workstream:** Division 8 (Reliability & Chaos, deeper) — controlled failure simulation on test accounts/campaigns only. Audit only — nothing fixed, deployed, or deleted; no production data modified; no real payouts triggered; no `update-all-views` global run; no `complete_expired_campaigns()` invocation.
- **Prior work read first, not redone:** `QA-AUDIT-REPORT.md` (§9, E5), `QA-EDGE-CASES.md` (82 tests), `enterprise-qa/FAILURE-RECOVERY.md` (44 sub-tests, 35 pass), `enterprise-qa/G-PERFORMANCE-SCALABILITY.md`. Where this report re-tests a prior finding it says so; new tests are the ones the prior audits did not cover (duplicate final-review, duplicate campaign completion, duplicate notification, two-clip budget race, admin-edit-during-approve, refresh-after-logout, failure isolation under a live slow fetch, client-abort/retry recovery, bad-input sweep across 13 edge-function calls, `update-all-views` scoping re-verification, verify rate-limit burst).

## 0. Version anchoring — a deploy landed BEFORE this workstream; none landed during it

- **Workstream start:** live bundle `index-BaEeOZYw.js` (md5 `f43608d709526f8394cb98dda65e6002`, 1,428,138 B), git HEAD `3ce059f`, working tree dirty (fix agent actively editing; 35 files changed, uncommitted).
- **Workstream end:** live bundle `index-BaEeOZYw.js`, md5 identical; git HEAD `3ce059f` unchanged. **No deploy landed during this workstream.**
- The bundle changed from the enterprise audit's `index-DqlwB46V.js` (md5 `ce0db237…`) to `index-BaEeOZYw.js` before this workstream started. The live bundle contains the new submit-progress stage strings (`fetching_views`, "not processed"), so the fix batch's B-CRIT-01 UI timeout work IS deployed live. The working tree contains further uncommitted fix-batch changes (bounded fetch ladder, verify rate limits, scoped `update-all-views`, submit timeouts in `src/lib/timeouts.ts`); **every verdict below is from live behavior, not from reading that diff** — where live behavior matches the diff it is noted, where it does not (FR-NEW-2) it is flagged.
- **Scraper state during this workstream:** public scraper `https://amplify-scraper.shares.zrok.io/health` → 200 throughout. Local scraper `http://127.0.0.1:8080/health` → connection refused throughout (same as the enterprise audit). All fetches ran against the public scraper.
- **Parallel QA activity:** other audits were running concurrently — campaigns grew 84 → 101 and submissions 112 → 181 during this workstream. Every finding is anchored to named row IDs, not global counts.
- **Raw log:** `/tmp/unicorn-d/results.jsonl` (221 records, this VM's scratch; every material result is copied into this report).

## Verdict up front

**Reliability is strong in the money core and materially better than the last audit on the fetch path — but session revocation is still open, and the new verify rate limit does not bind under a burst.** Concurrent and duplicate operations resolve to exactly one winner everywhere tested, including the three non-money paths never tested before (duplicate final-review, duplicate campaign completion, duplicate notification). The budget race between two different clips is exact. Bad inputs fail cleanly with no partial writes. `update-all-views` is now safely scoped (B-BE-04 fixed live). The fetch ladder is bounded (worst fail 28.3s, down from 116.1s — see G-PERFORMANCE.md). A slow scraper call does not slow the rest of the app, and an abandoned submit recovers fully on retry.

**Open holes:** a signed-out token can still WRITE via PostgREST (FR-NEW-2, re-confirmed live — the fix batch did not touch it); logging out one session still kills other sessions' edge tokens (FR-NEW-3, re-confirmed incidentally); the new 10/min verify rate limit allowed 12 concurrent calls through with 0× 429 (UNI-D-01, new). No background recovery exists for a stalled clip — recovery is still client-driven (Reprocess), though it now works within bounded time.

## Test fixtures (all `UNI-D`, test data only — do NOT delete until authorized cleanup)

| Account | Email | ID | Notes |
|---|---|---|---|
| Creator C1 (reused) | ent-fail-creator-20261203@example.com | `256fcebc-a9c7-4ff2-a066-2aa015241641` | Verified TikTok `@zachking`, verified IG `@instagram` |
| QA creator (reused) | qa-creator-test-20261203@example.com | `f253a977-3a56-47b5-9490-c6fade0d364b` | Verified IG `@instagram`; password reset by this workstream via Admin API to a throwaway test password for sign-in (test account only) |
| QA admin (reused) | qa-admin-test-20261203@example.com | `538b4a79-a70e-434f-9879-064687e947eb` | Role `admin` |
| Ent-fail admin (reused) | ent-fail-admin-20261203@example.com | `755037c5-dc5d-4f9f-b854-af6fdab28129` | Role `admin` (second admin for concurrent-admin tests) |

Campaigns (all `UNI-D *`, $1/1,000 views, min_views 1, min_payout_views 1, created via `create-campaign` as admin):
`BUDGET-RACE b1765cbc…` ($2, TikTok), `DUP-FINAL 45c7b2eb…` ($100, TikTok), `DUP-COMPLETE 3bad28cd…` ($100, TikTok, now `completed`), `EDIT-RACE 841e660b…` ($100, TikTok), `ISOLATION 6566d349…` ($100, Instagram), `NOTIF 17dfd633…` ($100, TikTok, now `completed`, spent $100.00), `EMPTY 4f32cae6…` ($100, TikTok), `PAYOUT-RACE 80c7fd38…` ($100, TikTok, unused), `PROBE 01979d74…` ($100, TikTok, created while diagnosing the `create-campaign` schema change).

Note for other workstreams: **`create-campaign` now requires `rate_value`, not `rate_per_1000_views`.** The enterprise audit's setup body (`rate_per_1000_views`) now returns 400 `Invalid request fields`; the response shape is `{success, campaign: {...}}`. This is a schema change since the enterprise audit, not a bug — but any saved setup script using the old field will fail.

## 1. Failure scenarios

### 1.1 Expired / revoked sessions (FR-NEW-2, E4, FR-NEW-3)

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| D1.1 | Sign in qa-creator, `logout` → 204, then PostgREST profile READ with the dead token | 401 / empty | **200, profile row returned** | **FAIL — E4 re-confirmed** |
| D1.2 | PostgREST `POST /submissions` (real IG reel row, ISOLATION campaign) with the dead token | 401 / rejected | **201 — row `0043bd40-e63e-4e95-a4cf-061bf56509cf` created**, pending, 0 views, $0.00 | **FAIL — FR-NEW-2 STILL OPEN (UNI-D-02)** |
| D1.3 | `fetch-tiktok-views` with the same dead token (control) | 401 | 401 `Unauthorized` (1.13s) | PASS |
| D1.4 | Refresh-token grant with the pre-logout refresh token, AFTER logout | 400 (revoked) | **400 `refresh_token_not_found`** — the refresh grant IS revoked on logout | PASS (new nuance) |
| D1.5 | Phase-1 qa-creator token (different session) used on edge functions after the D1.4 sign-out of another session | Unaffected | **401 on edge functions** (fetch calls that previously worked now `Unauthorized` in ~1s); the same token still returns 200 on PostgREST reads | **FAIL — FR-NEW-3 re-confirmed, incidentally** |

**Conclusion:** the fix batch did not touch session revocation. The hole is precisely scoped now: GoTrue revokes the **refresh token** correctly on logout (D1.4), and edge functions enforce revocation (D1.3) — but the **access JWT itself stays cryptographically valid until its 1-hour expiry, and PostgREST does not check revocation**, so a logged-out token can still read AND write (insert a money row) for up to an hour. Separately, logging out one session kills other sessions' edge tokens (D1.5) — a second observation of the same shape, mechanism still unproven (likely a GoTrue revocation-window effect; needs `jti`/`iat` tracking before a fix is attempted). FR-1.8 (genuinely expired token) remains blocked: no JWT secret is exposed to mint one.

### 1.2 Bad input / edge-function failures (new sweep)

13 calls, all with test accounts only. Wallet snapshot for C1 before and after: pending $114.00 / locked $10.00 / paid $10.00 — **identical after all 13 calls (unchanged: true)**. No partial writes anywhere.

| Call | Input | Result |
|---|---|---|
| `fetch-tiktok-views` | `{}` | 400 `video_url is required` (2.10s) |
| `fetch-tiktok-views` | `"not-a-url"` | 400 `A valid TikTok video URL is required` (1.20s) |
| `fetch-tiktok-views` | `""` | 400 `video_url is required` (2.42s) |
| `fetch-instagram-views` | `{}` | 400 `video_url is required` (1.61s) |
| `fetch-youtube-views` | `https://example.com/not-a-video` | 400 `A valid YouTube video URL is required` (1.39s) |
| `process-submission` | `{}` | 400 `submission_id is required` (1.68s) |
| `process-submission` | bogus id, no assertion | 404 `Submission not found` (1.19s) |
| `calculate-earnings` | `{}` | 400 `Invalid request fields` (2.11s) |
| `calculate-earnings` | bogus id, 5000 views | **409** `Submission not found` (2.20s) — clear message, wrong status family (UNI-D-03, Low) |
| `request-payout` | `{}` | 400 `Invalid request fields` (1.77s) |
| `review-final-submission` | `{}` | 400 `Invalid request fields` (3.13s) |
| `create-campaign` | `{"name": ""}` | 400 `Invalid request fields` (1.47s) |
| `verify-tiktok-bio` | `{}` | 400 `TikTok account was not found or is already verified` (1.08s) |

**Conclusion:** error visibility is good — every failure is a specific 400/404 with a human-readable message, no raw Postgres leakage in this sweep, no 500s, no partial writes. The one wart is the 409-for-not-found status on `calculate-earnings` (UNI-D-03).

### 1.3 Duplicate / concurrent execution (non-money paths — NEW)

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| D5.1 | Two admins concurrently `review-final-submission` APPROVE the same final (`86de0da6…`, baseline $10) | Exactly one 200, final approved once, one notification | **1×200 `baseline: 10, earnings: 10` + 1×409 `Analytics already reviewed`** (2.38s / 2.70s); final `approved`, earnings $10.00; `final_submission_approved` notifications 3 → 4 (exactly +1) | PASS |
| D5.0 | (Setup note) Final insert with only `video_link_1/2` (no `video_link_3`) | 201 or a specific error | 400 (error body not captured in this run); retry with all three links → 201. `video_link_3` is required by the insert path. Observation only, not filed as a bug. | NOTE |
| D6 | Two admins concurrently PATCH the same campaign (`DUP-COMPLETE`) to `completed` | One winner or idempotent same-state | **2×200**, campaign `completed`, spent $0.00, no duplicate side effects (no pending clips in that campaign to auto-reject) | PASS (benign idempotent write) |
| D7 | Two DIFFERENT clips in a $2-budget campaign, concurrent approve, 5000 views each ($5 raw each) | Exactly one winner capped to $2; loser fails safe with a budget reason; wallet +$2 | **1×200 `earnings: 2` (clip `5f6b8399…`) + 1×409 `Campaign budget is exhausted`** (1.62s / 2.03s); loser `c9f29e61…` auto-rejected, $0.00, `auto_rejected: true`, reason `Campaign ended before review`; campaign `completed`, spent $2.00; wallet +$2.00 exactly | PASS |
| D8 | Admin PATCHes campaign `total_budget` 100 → 50 concurrently with an approve of a $5 clip in that campaign | Consistent final state, no lost update, no over-budget credit | **Both 200**; clip approved $5.00; campaign budget $50.00, spent $5.00, `active`; wallet +$5.00 exactly | PASS |
| D9 | Approve a clip, then re-approve (409); count creator notifications at each step | +1 notification on approve, +0 on the 409 | **31 → 32 after approve, 32 after re-approve** (409 `Only pending clips can be approved`); `submission_approved` count unchanged by the re-approve | PASS |

**Conclusion:** idempotency now holds on the non-money paths too, not just the money paths the prior audits covered. The budget race (D7) is the strongest result here: two different clips racing for the last $2 resolve to exactly one capped winner with the loser cleanly auto-rejected and the budget reason surfaced — no half-credit, no over-spend. (Money-path duplicates — approve, process-submission, refresh-views, request-payout, process-payout — were already proven by both prior audits and were not re-run except as controls inside D5/D7/D9.)

### 1.4 Scraper failure / slow fetch / stalled submission (E5, B-CRIT-01, FR-7)

Full ladder timings are in G-PERFORMANCE.md §3; the reliability reading is:

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| D10.1 | Nonexistent video per platform (ladder failure path) | Clean failure, no partial credit, no stuck state beyond pending 0/0 | IG nonexistent 28.27s → 200 `success:false, scrape_failed`; TikTok nonexistent (owned acct) 14.39s → 200 `scrape_failed`; YT nonexistent 1.75s → 200 `VIDEO_NOT_FOUND`. No rows were written by any failed fetch; no partial credit. | PASS — E5 fixed at API level |
| D10.2 | Real IG fetch in flight (~25s) while issuing core reads (profile ×5, campaigns ×3) | Core reads stay fast (failure isolation) | **Profile 0.58–1.15s, campaigns 1.10–1.30s, all 200**, while the fetch ran 25.09s in parallel | PASS — one slow scraper call does not degrade the app's core paths |
| D10.3 | Submit then abandon mid-flight: `fetch-instagram-views` with a 10s client timeout on the D1 orphan row (`0043bd40…`, IG reel `DgLBIFYxY4O`) | Client-side timeout, row unchanged, retry unaffected | **Transport `TimeoutError` at 10.26s**; row stays pending, 0 views, $0.00 | PASS |
| D10.4 | Retry the same fetch with a full timeout, then `process-submission` (Reprocess recovery) | Row recovers with real views | Fetch 200 in 25.63s (107,964,708 views + assertion); process 200 in 2.76s; row now pending, **107,964,708 views, $100.00 estimate** | PASS |
| D10.5 | First attempt at D10.2/D10.3 with the phase-1 token after the D1.4 sign-out | (control) | Both fetch calls returned 401 in ~1s — the token had been killed by another session's logout (FR-NEW-3, D1.5). The probe was re-run with a fresh token (D10.2–D10.4 above). The first attempt's core reads still returned 200 in 0.65–1.05s via PostgREST, consistent with D1.1. | INVALID first run, redone |

**Conclusion:** the stalled-clip failure mode is now bounded and recoverable: a fetch that outruns the client leaves a clean pending 0/0 row (no partial state), and Reprocess recovers it end-to-end in ~28s. There is still **no server-side recovery** — nothing retries a stalled row without a client driving it — but with the ladder bounded at ~40s and the UI now carrying a 60s per-attempt deadline + progress stages (in the live bundle), the client-driven path is sufficient at current scale. The scraper itself was not stopped or disrupted (shared service; per task).

### 1.5 `update-all-views` scoping (B-BE-04 re-verification)

| ID | Action | Expected (old bug) | Actual | Verdict |
|---|---|---|---|---|
| D3.1 | `update-all-views` with no scope `{}` as admin | Old: runs globally | **400** `campaign_id (or user_id) is required — global view refresh is disabled. Refresh one campaign at a time.` (1.28s) | PASS — B-BE-04 FIXED live |
| D3.2 | `update-all-views` with a bogus campaign id | 404 | **404** `Campaign not found` (1.57s) | PASS |
| D3.3 | `update-all-views` scoped to `UNI-D EMPTY` (0 submissions) as admin | 200, zero work | **200** `{success: true, total: 0, updated: 0, skipped: 0, errors: 0}` (4.95s) | PASS |
| D3.4 | `update-all-views` scoped, as creator | 403 | **403** `Forbidden` (3.70s) | PASS |

The GitHub cron file that invoked it unscoped (`.github/workflows/update-views-cron.yml`, pointing at the old project) is **deleted in the working tree**; whether that deletion is deployed could not be verified from the live site (the file is not served). Either way the function now refuses unscoped calls, so the dead scheduler is harmless even if still present. A scoped run against a campaign with live submissions was deliberately not executed (its per-row refresh would touch test rows only, but the zero-submission run already proves the scoping gate; the per-row path is covered by `refresh-views` in G-PERFORMANCE.md).

### 1.6 Verify rate limit under burst (V2 follow-up — NEW)

| ID | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| D4 | 12 concurrent `verify-tiktok-bio` calls as C1, all against the already-verified `@zachking` account (fast-fail path: 400 after the limit check, no scraper burn) | First 10 pass the 10/min/user cap, calls 11–12 → 429 | **12×400, 0×429** (latencies 4.87–5.66s each). Every call passed the user limit. | **FAIL — UNI-D-01 (Medium, new)** |

The code (`_shared/rate-limit.ts`, and the new `checkRateLimit` calls in all three `verify-*-bio` functions) is explicit: the bucket is **in-memory, per function instance, not shared across instances**. Twelve simultaneous calls evidently spread across ≥2 instances (or the burst landed before any single bucket saw 10), so the nominal 10/min cap did not bind. This extends the enterprise audit's V-SEC-3 (fetch cap doesn't trip under concurrency) to the NEW verify cap: the V2 fix is real code and works sequentially, but it is not a quota guarantee under a burst. A caller fanning verify calls across instances can still burn scraper/ReefAPI quota. (Also observed: these ~1s fast-fail calls took 4.9–5.7s each under the 12-way burst — the same shared-bottleneck signature as the 10-way read degradation; see G-PERFORMANCE.md §4, UNI-D-04.)

### 1.7 Campaign expiry / background jobs / watchdog (read-only)

- **`complete_expired_campaigns()`:** the RPC exists in the live migration (`supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql:526`), granted to `authenticated` and `service_role`. **No scheduler, cron, trigger, or code caller for it exists anywhere in the repo** (grep across `supabase/`, `src/`, `.github/`). The submit gate (insert into a completed/expired campaign → 400) is the only live protection, re-verified by the enterprise audit (FR-9.4). B-BE-02's automatic completion is therefore still **unproven and unscheduled**. This workstream did NOT invoke the RPC (per task — it is unscoped and would have completed other audits' campaigns).
- **Scraper watchdog / restart:** no watchdog, health-check loop, or restart mechanism for the views-scraper exists in the repo (grep for `watchdog` finds only unrelated matches). The local scraper (`127.0.0.1:8080`) was down for the whole audit with no alert visible anywhere; all fetches succeeded only because the public scraper (zrok) was healthy. If the public scraper goes down the same way, the fetch ladder fails closed after ~28s per call (measured) with clean `scrape_failed` errors — but nothing pages anyone and nothing restarts it. See UNI-D-05.
- **Edge-function timeout behavior:** the Deno functions have no documented global timeout surfaced to callers; the observed behavior is that a slow fetch returns within the ladder budget (≤ ~28s worst case measured) and a client that aborts early sees only its own timeout — the server-side call is not cancelled by the client abort (the D10.3 aborted fetch's server work continued harmlessly; the D10.4 retry was unaffected). No orphaned server-side writes were observed from aborted calls.
- **Background job delays / service restarts:** no background job system exists in the product (no queue, no pg_cron, no scheduled worker). The only "background" mechanism is the realtime subscription + client refetch in the admin UI. A service restart therefore has nothing in-flight to lose except a single in-flight edge-function call, which fails closed for that caller only (see D10.3). Queue recovery is N/A — there is no queue; that is itself the scaling limitation (see G-PERFORMANCE.md §7).

### 1.8 Partial financial transactions (reconciliation)

Wallet reconciliation for C1 across this whole workstream (test money only):

| Step | Pending | Locked | Paid | Check |
|---|---|---|---|---|
| Baseline (enterprise audit end-state) | $114.00 | $10.00 | $10.00 | — |
| + D5 two clip approves ($5 ×2) | $124.00 | $10.00 | $10.00 | ✓ |
| + D7 budget-race winner ($2, loser $0) | $126.00 | $10.00 | $10.00 | ✓ |
| + D8 edit-race approve ($5) | $131.00 | $10.00 | $10.00 | ✓ |
| + D9 approve ($5) | $136.00 | $10.00 | $10.00 | ✓ |
| + refresh-views on D9 clip ($5 → $100, delta +$95, capped against remaining budget) | **$231.00** | $10.00 | $10.00 | ✓ exact |
| NOTIF campaign spent after refresh | $100.00 / $100.00 budget, `completed` | — | — | ✓ (refresh capped the delta at the $95 remaining budget, auto-completing the campaign) |

No half-credit, no over-spend, no unexplained delta anywhere. The refresh cap behavior (delta capped against remaining budget, not the absolute value) is correct and was verified by the numbers, not assumed. The D1 orphan row's $100.00 pending estimate (107.9M views in a $100-budget campaign) is a pending estimate, not wallet money — correctly excluded from the wallet.

## 2. Recovery, retry, idempotency, durability — assessment

| Property | Verdict | Evidence |
|---|---|---|
| Idempotency (money) | **Strong** | Prior audits + D5/D7/D9 controls here: every duplicate/concurrent money op resolves to exactly one winner, no double-credit. |
| Idempotency (non-money) | **Strong (new)** | D5 final-review 1×200+1×409; D6 completion idempotent; D9 no duplicate notification. |
| Atomicity / rollback | **Strong for tested paths** | Budget race (D7) caps exactly with loser auto-rejected; payout interrupt path proven by the enterprise audit (FR-6); bad-input sweep (D2) leaves the wallet byte-identical. No partial transaction was observed in any probe. |
| Retry logic | **Client-side only, now bounded** | UI submit retries max 2 attempts × 60s deadline (code + live bundle); edge functions do not retry internally; the fetch ladder races parallel providers with a 40s budget (IG) instead of retrying sequentially. No server-side retry of a stalled row exists. |
| Data durability | **Good** | Every created row survived its probe (rows are in Postgres; no in-memory state holds money). The in-memory rate limiter is the only durability gap and it holds no money state. |
| Failure isolation | **Good** | D10.2: core reads unaffected by a 25s slow fetch. A failing scraper degrades only scraper-backed calls (clean `scrape_failed`), not the app. |
| Error visibility | **Good** | D2 sweep: specific messages, no raw Postgres leakage, no 500s. Two known leaks remain elsewhere: B-MED-01 (submit duplicate constraint name) and FR-NEW-5 (duplicate-final constraint name) — both still open per prior audits, not re-tested here. |
| Session revocation | **Open hole** | D1: PostgREST ignores revocation for up to 1h (read + write). Refresh grants are revoked correctly. |
| Observability / alerting | **Weak** | No watchdog, no scraper health alerting, no scheduler monitoring (there is nothing scheduled to monitor). Admin logs exist for money actions (A2, verified by the first audit). |

## 3. Availability / RTO / RPO recommendations

No uptime SLA can be claimed — there is no uptime measurement, no status page, no error-budget data, and no staging environment in which to measure it. The recommendations below are **targets to adopt and measure**, not claims about current availability:

| Objective | Recommended target | Reasoning / what must exist first |
|---|---|---|
| Availability (read paths: landing, dashboard, lists) | 99.5% monthly (~3.6h downtime/mo) as an initial target; 99.9% only after staging + monitoring exist | Reads are ~1s and survive a slow scraper (D10.2), but 10-way concurrency already costs 4–5× latency (G-PERFORMANCE.md) — headroom is thin. Do not promise 99.9% on free-tier pooler/compute without measuring a burst first. |
| Availability (scraper-backed writes: submit, refresh, verify) | 99.0% monthly initially, measured per-function | Each call is 3.5–28s and depends on a single external scraper with no failover monitoring. The ladder's parallel providers give partial redundancy; the scraper itself is a single point of failure. |
| RTO (scraper outage) | < 1h to restore fetches (manual restart + health check) | Requires: a runbook, a health endpoint that is actually watched, and a second scraper route or a documented manual fallback. Today there is no watchdog and the local instance sat down unnoticed. |
| RTO (database / Supabase outage) | Supabase's own SLA; app-side RTO is "wait for the platform" | No read replica, no backup-restore runbook in the repo. Confirm PITR/backups are enabled on the project before claiming any RTO. |
| RPO | < 5 min for money rows (Postgres is the system of record; every write is transactional) | Money state lives only in Postgres — no async queue to lose. RPO is effectively the last committed transaction, provided backups/PITR are on. Verify PITR is enabled; do not assert RPO without that check. |
| Recovery drill | Quarterly: kill the public scraper route in staging, confirm clean `scrape_failed` + no stuck money state; restore and confirm Reprocess recovery | Cannot be drilled in production. Requires staging first. |

## 4. New bugs found (this workstream)

| ID | Severity | Title | Reproduction | Evidence |
|---|---|---|---|---|
| **UNI-D-01** | **Medium** | **Verify rate limit (the V2 fix) does not bind under a concurrent burst — 12 simultaneous `verify-tiktok-bio` calls all passed the 10/min/user cap, 0× 429** | As C1 (verified TikTok `@zachking`): fire 12 concurrent `verify-tiktok-bio` with `{"account_id": "f7a15eee-60c8-4c0f-a215-d60baec349ca"}` (already-verified → fast 400 after the limit check, no scraper burn). Expected: 10 pass, 2 → 429 `Rate limit exceeded`. Actual: 12×400, 0×429, 4.87–5.66s each. | D4 log, 06:34:29 UTC. Root cause in code: `_shared/rate-limit.ts` is an in-memory per-instance bucket, self-described as not a hard guarantee; a burst spreads across instances. Extends V-SEC-3 (fetch cap) to the new verify cap. Fix: DB-backed counter for verify (and fetch) if scraper quota has a dollar cost; at minimum, document the cap as best-effort. |
| **UNI-D-02** | **Medium — re-confirmation, still open** | **Signed-out token can still WRITE via PostgREST (FR-NEW-2)** | Sign in qa-creator, `logout` → 204, then `POST /rest/v1/submissions` with the dead token → **201**, row `0043bd40-e63e-4e95-a4cf-061bf56509cf` created (pending, 0/0). Edge functions correctly 401 the same token. The fix batch did not address this. | D1.2 log, 06:33:22 UTC. New nuance (D1.4): the refresh grant IS revoked on logout (400 `refresh_token_not_found`), so the hole is specifically the stateless JWT + PostgREST not checking revocation, for up to the 1h JWT lifetime. |
| **UNI-D-03** | **Low** | **`calculate-earnings` returns 409 (not 404) for a nonexistent submission** | `calculate-earnings` as admin with `{"submission_id": "00000000-0000-0000-0000-000000000000", "verified_views": 5000}` → **409** `Submission not found`. Message is correct; status family is wrong (contrast `process-submission` → 404 for the same bogus id). | D2 log, 06:33:39 UTC. One-line status fix. |
| **UNI-D-04** | **Low** | **Concurrency degradation also hits fast-fail/validation paths, not just reads** | The 12-way verify burst (D4): calls that take ~1s sequentially took 4.87–5.66s each under concurrency. Same shared-bottleneck signature as G-PERFORMANCE.md B-P4 (10-way reads 3.5–4× slower). No errors, just latency. Extends B-P4: under a burst even a rejected call costs ~5s of server time. | D4 log. Reasoned as the same bottleneck (free-tier pooler/compute contention), not separately proven. |
| **UNI-D-05** | **Low** | **No watchdog, health alert, or restart path for the views-scraper dependency; local instance down unnoticed** | `http://127.0.0.1:8080/health` → connection refused for the whole audit (same as the enterprise audit); public scraper healthy. No watchdog/health-check/restart code exists in the repo; no runbook found. Fetches fail closed with clean errors, so user impact is bounded — but an outage of the public scraper would be discovered by users, not by monitoring. | D1.7 + scraper health checks, 06:28–06:38 UTC. |

## 5. Confirmed vs suspected vs blocked

**Confirmed (executed live):** FR-NEW-2 still open (D1.2); E4 read form still open (D1.1); FR-NEW-3 cross-session kill re-confirmed (D1.5); B-BE-04 fixed — `update-all-views` refuses unscoped runs (D3); duplicate final-review / duplicate completion / duplicate notification all resolve to exactly one effect (D5/D6/D9); two-clip budget race exact (D7); admin-edit-during-approve consistent (D8); bad inputs fail clean with no partial writes (D2); failure isolation holds during a slow fetch (D10.2); client-abort + Reprocess recovery works end-to-end (D10.3/D10.4); refresh grant revoked on logout (D1.4); verify cap does not bind under a 12-way burst (D4); wallet reconciles exactly across the whole workstream ($114 → $231 pending, every dollar traced).

**Suspected (not proven):** FR-NEW-3's mechanism (GoTrue revocation-window effect — needs `jti`/`iat` tracking); D4's instance-spread explanation (inferred from the code's per-instance design + 0×429, not directly observed — instance IDs are not visible to callers); UNI-D-04 sharing B-P4's bottleneck (same signature, not separately proven).

**Blocked / not run (and why):** genuinely-expired-token test (no JWT secret to mint one — same block as FR-1.8); stopping/restarting the scraper (shared service — simulated only via nonexistent videos and client aborts, never disrupted); `complete_expired_campaigns()` global invocation (unscoped — would complete other audits' campaigns); `update-all-views` scoped run against a campaign with live submissions (the zero-submission run proves the gate; per-row refresh is covered by `refresh-views`); full-scale load/chaos testing (no staging; live site is production; max concurrency used was 12); live-browser re-verification of the B-CRIT-01 UI timeout fix (subagents cannot drive a browser — the fix is present in the live bundle but its on-screen behavior is unverified); last-admin guard live test (would require attempting to delete/ban an admin); pg_stat_activity re-check via Management API (the CLI/surrogate token path returns `Invalid access token format` / `JWT could not be decoded` from this shell — the enterprise audit's connection counts stand as the prior measurement).

## 6. Test data inventory (do NOT delete until authorized cleanup)

**Campaigns (9, all `UNI-D *`):** BUDGET-RACE `b1765cbc-bacc-4b87-be37-aa42cac7e69d` ($2, completed, spent $2.00); DUP-FINAL `45c7b2eb-e867-4e25-8567-a2c2e7e48b27` ($100, active, spent $10.00); DUP-COMPLETE `3bad28cd-1fee-4b74-990f-adc11d7dd756` ($100, completed, spent $0.00); EDIT-RACE `841e660b-c856-4429-ba1c-e7bc0d315d1a` ($100, active, spent $5.00); ISOLATION `6566d349-8286-4ae0-883a-cff807fdeebc` ($100, Instagram, active, spent $0.00); NOTIF `17dfd633-f3cc-4dd4-b905-6c3756dde0b3` ($100, completed, spent $100.00); EMPTY `4f32cae6-f0d9-441c-834a-6cb3e119475e` ($100, active); PAYOUT-RACE `80c7fd38-8073-42f6-80af-0b72d8cdfa4e` ($100, active, unused); PROBE `01979d74-048f-40c6-9f66-a844f0d66e50` ($100, active, unused).

**Submissions (8, all C1 except the orphan):** `0043bd40-e63e-4e95-a4cf-061bf56509cf` (qa-creator, ISOLATION, IG reel DgLBIFYxY4O, pending, 107,964,708 views, $100.00 estimate — the FR-NEW-2 row, later reprocessed); `b697a3a5-cf1a-41e4-9e64-c875dba89ec5` + `4da1b834-a955-400c-853c-9e41bd55413d` (DUP-FINAL, approved $5.00 each); `c9f29e61-2b32-4a42-865f-aa9babb0c9c0` (BUDGET-RACE, rejected/auto, $0.00); `5f6b8399-d26a-47cf-9ee2-ccaba8bdb991` (BUDGET-RACE, approved $2.00); `cad91dd1-f29b-4333-9361-410ada532be5` (EDIT-RACE, approved $5.00); `d67c8863-dc71-4601-b7bd-171cd895c328` (NOTIF, approved, refreshed to 67,900,000 views / $100.00).

**Final submissions (1):** `86de0da6-de0a-4cf6-8e0d-4015bd9715e2` (DUP-FINAL, approved, baseline $10 / earnings $10.00).

**Other rows:** C1 notifications +5 net after the D5 checkpoint (D7: +1 `submission_approved` + 1 `submission_rejected` for the auto-rejected loser; D8: +1 approved; D9: +1 approved; final review: +1 `final_submission_approved`); admin_logs for the qa-admin and ent-fail admin actions above. C1 wallet end-state: pending $231.00 / locked $10.00 / paid $10.00 (reconciles exactly — see §1.8). No test payout was requested, approved, or paid in this workstream.
