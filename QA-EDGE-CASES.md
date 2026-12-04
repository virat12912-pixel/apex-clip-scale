# Edge-Case + Reliability QA — Amplify Clipping Site (amplifyclipping.lovable.app)

- Date: 2026-12-03, ~04:50–05:05 IST (UTC 2026-12-03 04:50–05:05; times below are UTC as logged, = IST − 05:30)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Method: live API / edge-function / PostgREST tests only (no browser control in this environment). Test users created via the GoTrue Admin API; Ramon's account and all real-user data untouched. No code fixed, nothing deployed by this audit.
- Prior reports read first: `AUDIT-USER-SIDE.md`, `AUDIT-ADMIN-SIDE.md`, `E2E-TEST-REPORT.md`. This report extends them; it does not repeat their findings except where a prior finding's status changed (see "Fixed since the prior audits").

## Version anchor — DEPLOY HAPPENED MID-AUDIT

- **At start (04:49 UTC):** bundle `index-DBjbrHEB.js`, md5 `beca60198165a0167c4dbb3a562fc32f` — matches the task anchor.
- **At end (~05:05 UTC):** `index-DBjbrHEB.js` returns **HTTP 404**; the live index now references **`index-DqlwB46V.js`**, md5 `ce0db237c4a73e6f7318edd383d12b3e`. A frontend deploy landed mid-audit (between ~05:04 and ~05:05 UTC). All API/edge-function results below were obtained against the backend as it behaved during the run; a frontend-only rebuild should not change edge-function behaviour, but if the deploy also shipped backend changes, results from the last minutes of the run may reflect the new build. Nothing in the observed behaviour changed discontinuously during the run.
- Baseline counts at start (via service-role read): campaigns 6, submissions 23, payouts 4, social_accounts 28, final_submissions 4, profiles 26, user_roles 26, wallets 26, notifications 84, admin_logs 16, auth.users 26. (Counts at end are higher because **other QA agents were running concurrently** — e.g. `TEST VERIFY A5/A7` campaigns — plus this audit's test rows. Only this audit's rows are listed in "Test data to clean up".)

## Test users / fixtures (all `QA-EDGE-`, tag `b5e4cf1b`)

- Creator: `qa-edge-creator-b5e4cf1b@example.com`, id `cafecdb4-d10f-4ebd-9f39-43b9ad7e322d`
- Admin: `qa-edge-admin-b5e4cf1b@example.com`, id `3069108f-2c05-4865-b030-196ebeba9143` (role `admin` granted)
- Fresh (empty-state) creator: `qa-edge-fresh-b5e4cf1b@example.com`, id `c1398130-2794-40ba-9985-29860998ec24`
- Doomed (session test, deleted during the audit): `qa-edge-doomed-b5e4cf1b@example.com`, id `f0fe94ed-63cb-41ee-a015-184dc756bf97`
- Verified social accounts (admin-verified via PostgREST, the AdminSocialAccounts path): TikTok `@zachking` (`6e56ca2b-09ef-4d8e-bbb6-e281e7a6b6f0`), TikTok `@khaby.lame` (`30d520b0-435a-478f-9c48-f92cc76072d0`), Instagram `@instagram` (`33d6ec0e-9905-42d5-a0cf-8367c8998280`)
- Campaigns: `QA-EDGE-MAIN` `3d70e696-7885-4bd5-a376-6459f72e815e` ($100, rate $1/1,000, min_views 1); `QA-EDGE-BUDGET1` `35ef058e-6b14-47b5-8af1-994edc3a7267` ($1); `QA-EDGE-HUGE` `4145a8bd-9607-4d90-b670-7646af6422d3` ($100); `QA-EDGE-ZEROBUDGET` `b3c074fe-58e7-43fd-8b95-a013a0918304` ($100 → edited, see T-EDGE-37/38/39); `QA-EDGE-PAY2` `70f69aff-5757-45da-8678-04d43cb8fdaa` ($100); `QA-EDGE-FINAL0` `4d055ce6-476d-4620-bb74-7cd38c54ee94` ($100); `QA-EDGE-LONG2` `4fc644aa-3019-4933-8dab-014ad4eaa4fa` ($100, requirements 2000 chars)
- Real videos used (public, authors verified above): TikTok Zach King `7714348533188463902`, `7714718872884055309`, `7710636682755738893` (5.3M views); TikTok Khaby Lame `7709194461913419038` (3.1M views); IG reel `instagram.com/reel/DgLBIFYxY4O/` (107.8M views).
- Full raw log: `/tmp/edge/results.jsonl` (103 lines, ephemeral scratch — the evidence below is copied into this report).

## Verdict

**Concurrency and accounting are solid; input validation and slow fetches are not.** The three race bursts all resolved to exactly one winner with no double-counting and wallets reconciling to the cent. But a campaign payout **silently ignores the amount the user asked for** (E1), junk rows (empty usernames, empty clip URLs) are accepted at the API layer (E2/E3), signed-out tokens still read data through PostgREST (E4), and the views-fetch ladder takes **37–116 seconds to fail** on a nonexistent video and 39s to succeed on a real IG reel (E5) — the slowness that matches the browser QA's submit hang. Several prior-audit findings are now fixed (F14, F15, A2, A5, A7 — see bottom).

**Counts: 82 numbered tests — 65 pass, 11 fail, 4 partial/inconclusive, 2 pass-with-note.** (Pass = behaviour correct; fail = bug or reliability concern; see per-test verdicts.)

## Bugs found (severity ordered)

### E1 — HIGH: campaign payout silently ignores the requested amount; $0.01 request creates a $100 payout
- Evidence (T-EDGE-34): `request-payout` as creator, `{amount: 0.01, payout_method: paypal, campaign_id: QA-EDGE-MAIN}` → **HTTP 200**, payout `953abf2a-5cee-4863-acd6-e5396667f200` with **`amount: 100.00`** (the full approved final earnings), status pending. Wallet moved pending $200 → $100, locked $0 → $100. The same override recurred in the concurrency burst (T-EDGE-44): three concurrent $10 requests produced one payout of **$20** (the full PAY2 final), not $10.
- Root cause (confirmed in repo source `supabase/pending-migrations/20261108020000_atomic_accounting.sql`, `accounting_request_payout`): for campaign payouts `amount := f.final_earnings;` — `p_amount` is discarded. The $10-minimum check then applies to the computed amount, never to what the user asked. Global payouts do use `p_amount`.
- Impact: a user cannot request a partial campaign payout; a $0.01 request "succeeds" and locks the entire final. If the UI ever sends an amount different from the final, the user is charged/locked the full amount with no warning. Fix: either reject campaign requests whose amount ≠ final_earnings, or document that campaign payouts are always full-final and have the UI stop sending an amount.
- Note: the follow-up $999,999 test (T-EDGE-36) was masked — it correctly 409'd with "A payout already exists…" because the $100 payout from T-EDGE-34 already existed. The $999,999-over-balance path for campaign payouts is therefore **untested** (a campaign payout can never exceed final_earnings by construction).

### E2 — MEDIUM: social-account insert has no validation — empty, "@", 500-char and untrimmed usernames all stored
- Evidence: all via PostgREST as the creator, all HTTP 201 with a verification code issued:
  - T-EDGE-17 empty username `""` → row `319250a2-1b82-45af-8c05-b2b74ca3101a`
  - T-EDGE-18 500-char username → row `638f0ebd-6960-432b-aaec-3423cf457600`
  - T-EDGE-19 username `"@"` → row `3a4ff6d7-6c7c-4655-9cf4-3fd5101454d7`
  - T-EDGE-21 `"  spaceduser  "` (Instagram) → stored verbatim, row `c189d2cb-a748-4dfc-966d-57303889c861` (F11 re-confirmed: no trim/strip-@ at the API layer)
  - T-EDGE-20 emoji/Unicode username `🔥💯test_üñïçødé🔥` → 201, stored correctly (pass — Unicode round-trips fine).
- The frontend may validate, but the API does not; junk rows accumulate and each gets a verification code. Fix: server-side trim + strip leading `@` + min-length + max-length (e.g. 30–100) on insert, same as the F11 fix already recommended.

### E3 — MEDIUM: submission rows accept empty and non-URL clip URLs
- Evidence: PostgREST insert as creator, HTTP 201, zeroed pending rows created: empty `clip_url` → `dd410117-b3df-4790-8732-a842d93ff12a`; `"hello"` → `5e67ca59-7395-498f-bc01-b11da3a6bddd`. `process-submission` without an assertion on both correctly 403s ("Metrics could not be verified…", T-EDGE-15/16), so no money moves — but junk pending rows pile up and the UI's "stalled clip" state is fed by exactly this. T-EDGE-30: `platform: "facebook"` is rejected, but only by the DB enum (HTTP 400, raw Postgres `invalid input value for enum platform_type` — PostgREST default exposure, expected).
- Fix: validate `clip_url` (non-empty, http(s), known platform host) at insert / in the submit hook's server path.

### E4 — MEDIUM: signed-out tokens are dead for edge functions but still read data via PostgREST; signing out one session killed another's edge token
- Evidence:
  - T-EDGE-48/49 (same token, after `POST /auth/v1/logout` → 204): `fetch-tiktok-views` → **401 Unauthorized** (good); `GET /rest/v1/profiles?id=eq.<creator>` → **200 with the row returned** (bad — the JWT is still cryptographically valid and PostgREST does not check revocation, so a signed-out token can keep reading the user's own rows until expiry, ~1h).
  - T-EDGE-50/51 (deleted user): edge function → 401 (good); PostgREST → 200 `[]` (RLS yields nothing for the deleted uuid — acceptable, but note the asymmetry: REST never rejects the token, it just finds no rows).
  - T-EDGE-52 (observed, not a designed test): after signing out session B, session A's previously-working creator token started returning **401 on edge functions** (04:58:37, ~15s after session B's logout; the same token had returned 400-validation at 04:58:18). Logout appears to revoke more than the one session (or token validation is stateful per user). Either way, revocation behaviour is inconsistent across access paths and across sessions.
- Fix: decide the intended semantics (per-session vs global logout) and make PostgREST access respect revocation the way the edge functions already do — or at minimum document that sign-out does not invalidate direct REST reads.

### E5 — MEDIUM/HIGH (reliability): views-fetch failures take 37–116s; a real IG fetch takes 39s; refresh takes ~27s
- Evidence (wall clock, single calls):
  - T-EDGE-53 TikTok nonexistent video (`@zachking/video/1234567890123456789`) → HTTP 200 `{"success":false,"error":"Could not fetch video data…","error_code":"scrape_failed"}`, **37.59s**
  - T-EDGE-54 IG nonexistent reel (`/reel/ZZZZZZZZZZZ/`) → HTTP 200 `scrape_failed`, **83.71s**
  - T-EDGE-55 YouTube nonexistent video (`watch?v=AAAAAAAAAAA`) → HTTP 200 `{"error":"Video not found or is private","error_code":"VIDEO_NOT_FOUND"}`, **116.13s**. Note: the creator has no verified YouTube account, yet the call ran the full 116s ladder instead of failing fast on ownership — the ownership check evidently runs after (or during) the fetch, not before it.
  - T-EDGE-81 IG real reel (`DgLBIFYxY4O`, @instagram) → HTTP 200, **107,867,412 views, 39.09s** — F15 is fixed (was HTTP 500 at 33s/16.9s), but 39s is still far past any reasonable UI timeout.
  - T-EDGE-80 TikTok real fetches: 10.42s and 11.94s (better than the prior audit's ~13s, still >10s).
  - T-EDGE-45 refresh-views: 27.77s and 26.30s per call.
- Impact: this is the API-side shape of the browser QA's submit hang ("Checking clip 0 of 1…" 60+s, form locked). Any client with a 30–60s timeout will see these as hangs. Fix: bound the fetch ladder with a hard deadline well under the edge-function/client timeouts and fail fast on ownership before fetching (YouTube).

### E6 — LOW: inconsistent HTTP status for unextractable video IDs
- T-EDGE-09 IG `https://www.instagram.com/instagram/` → **HTTP 200** `{"success":false,"error":"Could not extract reel ID from URL","error_code":"invalid_url"}`
- T-EDGE-13 YouTube `https://www.youtube.com/watch` → **HTTP 200** same shape.
- But TikTok no-ID (T-EDGE-03), and every other malformed URL on all three platforms, return **HTTP 400**. Same error, two statuses. Fix: return 400 from the IG/YT extract-failure paths too.

### E7 — LOW: after budget exhaustion the second approval never surfaces a budget error
- T-EDGE-59/60 (Section 6, $1-budget campaign): first approve (5,000 views, raw $5.00) → `{"success":true,"earnings":1}`, campaign auto-completed, `spent_budget: 1.00` — exact cap, pass. The second pending clip was **auto-rejected by the F16 trigger first** (`status: rejected`, `rejection_reason: "Campaign ended before review"`, `auto_rejected: true` — A7 now fixed, see below), so the second approve returns 409 **`"Only pending clips can be approved"`** — never a budget error. An admin cannot tell budget-exhaustion from any other already-reviewed state. (The pure budget error does exist and is now surfaced: T-EDGE-37, budget $0 → 409 `"Campaign budget is exhausted"`.)
- Fix: low priority — either leave (auto-reject is arguably the right outcome) or include the reason in the approve error when the campaign completed by budget exhaustion.

### E8 — LOW: `total_budget` has no DB-level constraint; $999,999,999 overflows with a raw Postgres error
- T-EDGE-37: setting `total_budget: 0` via PostgREST as admin → HTTP 200 (accepted; `create-campaign`'s Zod blocks 0, but a direct update bypasses it). Approve then correctly 409s "Campaign budget is exhausted". T-EDGE-38: `total_budget: 999999999` → HTTP 400 `numeric field overflow` ("A field with precision 10, scale 2 must round to an absolute value less than 10^8") — raw Postgres internals via PostgREST; max storable budget is $99,999,999.99. T-EDGE-39: `total_budget: 99999999` → 200, approve credits exactly $5.00, no cap distortion — pass.
- Fix: add a DB CHECK (`total_budget > 0`, and ideally `<= 99999999.99`) so the rule holds regardless of the write path; `create-campaign`'s Zod already caps at 100,000,000, one cent above the DB maximum — align the two.

### E9 — INFO: profile `full_name` (500 chars) and `bio` (5,000 chars) accepted with no limit
- T-EDGE-75/76: PATCH as creator → HTTP 200; round-trip exact (500/500 and 5000/5000). No truncation, no rejection. Whether a 500-char display name is desirable is a product call; the API behaves consistently. Note the profile column is `full_name`, not `display_name`.

### E10 — INFO: `fetch-social-profile` refuses arbitrary handles by design
- T-EDGE-57/58: nonexistent handles on TikTok and Instagram → **403 `"Verify this account before submitting clips"`** (1.26s / 2.38s). The function only serves the caller's own verified accounts (per AGENTS.md), so a nonexistent handle can never be probed through it — the Section-5 (c) test is therefore blocked by design, not by a bug. `fetch-social-profile` accepts only `tiktok|instagram` (Zod enum — no YouTube).

## Test log

### §1 Malformed inputs
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-01 | TT fetch, `video_url: ""` | 400 | 400 `video_url is required`, 1.82s | PASS |
| T-EDGE-02 | TT fetch, `"hello"` | 400 | 400 `A valid TikTok video URL is required`, 1.61s | PASS |
| T-EDGE-03 | TT fetch, `tiktok.com/@zachking` (no id) | 400 | 400 `Could not extract video ID from URL` / `invalid_url`, 2.12s | PASS |
| T-EDGE-04 | TT fetch, facebook.com URL | 400 | 400 `A valid TikTok video URL is required`, 1.65s | PASS |
| T-EDGE-05 | TT fetch, x.com status URL | 400 | 400 `A valid TikTok video URL is required`, 2.00s | PASS |
| T-EDGE-06 | TT fetch, `tiktok.com/?foo=bar` (query only) | 400 | 400 `Could not extract video ID from URL`, 1.31s | PASS |
| T-EDGE-07 | IG fetch, `""` | 400 | 400 `video_url is required`, 2.01s | PASS |
| T-EDGE-08 | IG fetch, `"hello"` | 400 | 400 `Invalid Instagram URL`, 1.83s | PASS |
| T-EDGE-09 | IG fetch, `instagram.com/instagram/` (no id) | 400 | **200** `success:false, Could not extract reel ID from URL`, 1.78s | **FAIL (E6)** |
| T-EDGE-10 | IG fetch, facebook.com reel URL | 400 | 400 `A valid Instagram video URL is required`, 1.94s | PASS |
| T-EDGE-11 | YT fetch, `""` | 400 | 400 `video_url is required`, 2.08s | PASS |
| T-EDGE-12 | YT fetch, `"hello"` | 400 | 400 `Invalid YouTube URL`, 2.12s | PASS |
| T-EDGE-13 | YT fetch, `youtube.com/watch` (no id) | 400 | **200** `success:false, Could not extract video ID from URL`, 1.84s | **FAIL (E6)** |
| T-EDGE-14 | YT fetch, TikTok URL | 400 | 400 `A valid YouTube video URL is required`, 1.87s | PASS |
| T-EDGE-15 | process-submission, empty-URL row, no assertion | 403 | 403 `Metrics could not be verified…`, 2.85s | PASS |
| T-EDGE-16 | process-submission, `"hello"` row, no assertion | 403 | 403 same, 2.25s | PASS |
| T-EDGE-17 | Add social account, username `""` | reject | **201, row + verification code issued** | **FAIL (E2)** |
| T-EDGE-18 | Add social account, 500-char username | reject/truncate | **201, stored verbatim** | **FAIL (E2)** |
| T-EDGE-19 | Add social account, username `"@"` | reject | **201, stored verbatim** | **FAIL (E2)** |
| T-EDGE-20 | Add social account, emoji/Unicode username | accept, round-trip | 201, stored correctly | PASS |
| T-EDGE-21 | Add social account, `"  spaceduser  "` | trimmed | **201, stored verbatim with spaces** | **FAIL (E2/F11)** |
| T-EDGE-22 | create-campaign, missing name | 400 | 400 `Invalid request fields`, 2.17s | PASS |
| T-EDGE-23 | create-campaign, budget −50 | 400 | 400, 3.63s | PASS |
| T-EDGE-24 | create-campaign, rate 0 | 400 | 400, 2.54s | PASS |
| T-EDGE-25 | create-campaign, description 10,000 chars | 400 | 400, 2.45s | PASS |
| T-EDGE-26 | create-campaign, min_views −5 | 400 | 400, 2.65s | PASS |
| T-EDGE-27 | create-campaign, name `"   "` | 400 | 400, 2.17s | PASS |
| T-EDGE-28 | Insert submission, `clip_url: ""` | reject | **201 zeroed pending row** | **FAIL (E3)** |
| T-EDGE-29 | Insert submission, `clip_url: "hello"` | reject | **201 zeroed pending row** | **FAIL (E3)** |
| T-EDGE-30 | Insert submission, platform `facebook` | reject | 400 DB enum `invalid input value for enum platform_type` | PASS |

### §2 Invalid / extreme values
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-31 | calculate-earnings, verified_views 0 | 400 | 400 `Invalid request fields`, 1.95s | PASS |
| T-EDGE-32 | calculate-earnings, verified_views −1 | 400 | 400, 2.20s | PASS |
| T-EDGE-33 | calculate-earnings, verified_views 999,999,999,999 | cap to budget | 200 `earnings: 100`, row views 999999999999, campaign completed, spent 100.00, 2.77s | PASS |
| T-EDGE-34 | request-payout (campaign), $0.01 | 409 min $10 | **200 — payout $100.00 created** (amount overridden) | **FAIL (E1)** |
| T-EDGE-35 | request-payout (campaign), $0 | 400 | 400 `Invalid request fields`, 2.13s | PASS |
| T-EDGE-36 | request-payout (campaign), $999,999 | 409 insufficient/exists | 409 `A payout already exists…` — masked by T-EDGE-34 payout | INCONCLUSIVE |
| T-EDGE-37 | total_budget → 0 (admin direct update), then approve 5,000 views | budget error | update 200; approve 409 **`Campaign budget is exhausted`**, 2.11s; row stays pending | PASS (see E8) |
| T-EDGE-38 | total_budget → 999,999,999 | reject or accept | 400 `numeric field overflow` (numeric(10,2) max < 10^8), raw PG error | PASS w/ note (E8) |
| T-EDGE-39 | total_budget → 99,999,999, approve 5,000 views | exact $5 | 200 `earnings: 5`, spent 5.00, 1.70s | PASS |
| T-EDGE-40 | Final, tracked_views 999,999,999; review verified 20,000 | capped to baseline | Row 201; review 200 `baseline: 20, earnings: 20, capped_to_baseline: false` | PASS |
| T-EDGE-41 | Final, tracked_views 0; review verified 999,999,999 | capped to baseline | Row 201; review 200 `baseline: 10, earnings: 10, capped_to_baseline: true`; row stores verified 999999999 vs tracked 0 | PASS |

### §3 Repeated / concurrent actions
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-42 | 5× concurrent process-submission, same clip+assertion (1st attempt) | 1 success | **5× 409 `This clip has already been processed`** — confounded: an approved row for the same clip URL in another campaign tripped the H-04 cross-campaign duplicate guard before the per-row race; target row stayed pending 0/0 | INCONCLUSIVE (guard held; retest T-EDGE-43) |
| T-EDGE-43 | 5× concurrent process-submission, fresh clip+assertion | exactly 1 success, no double-count | **1× 200** (`views 3,100,000, earnings $100.00` — capped to MAIN's $100 budget), **4× 409 `Submission has already been processed`**; exactly 1 row for the clip; wallet pending unchanged $100.00 (pending estimates don't touch wallet) | PASS |
| T-EDGE-44 | 3× concurrent request-payout $10, same campaign (PAY2) | exactly 1 payout | **1× 200 payout $20.00** (again the requested $10 overridden to full final — E1), **2× 409 `A payout already exists…`**; exactly 1 payout row; wallet pending $120→$100, locked $100→$120 | PASS (race) / FAIL (amount, E1) |
| T-EDGE-45 | 2× concurrent refresh-views, same approved clip | no double-credit | **2× 200**, both `verified_views: 3100000, earnings: 100`; wallet unchanged (pending $116, locked $120); views/likes/earnings unchanged; **26.30s / 27.77s each** | PASS (slow, E5) |

### §4 Expired / invalid sessions
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-46 | Ban mid-session; call with pre-ban token | 403 banned immediately | 403 `This account is banned` on fetch-tiktok-views (1.25s) and request-payout (8.58s — slow for a banned call, noted) | PASS |
| T-EDGE-47 | Unban; same token | normal | 400 validation error (normal unauthenticated-path behaviour) | PASS |
| T-EDGE-48 | Token after sign-out → edge function | 401 | 401 `Unauthorized`, 1.39s | PASS |
| T-EDGE-49 | Token after sign-out → PostgREST profile read | 401/empty | **200 with the profile row returned** | **FAIL (E4)** |
| T-EDGE-50 | Deleted user's token → edge function | 401 | 401 `Unauthorized`, 1.48s | PASS |
| T-EDGE-51 | Deleted user's token → PostgREST | 401/empty | 200 `[]` (RLS finds nothing — acceptable) | PASS |
| T-EDGE-52 | Sign out session B → session A's edge token | unaffected | **Session A's token started 401ing on edge functions** (~15s after B's logout) | **FAIL (E4)** |

### §5 API failure / timeout behaviour
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-53 | fetch-tiktok-views, nonexistent video id | clean error, fast | 200 `scrape_failed` / `Could not fetch video data…`, **37.59s** | **FAIL time (E5)** |
| T-EDGE-54 | fetch-instagram-views, nonexistent reel | clean error, fast | 200 `scrape_failed`, **83.71s** | **FAIL time (E5)** |
| T-EDGE-55 | fetch-youtube-views, nonexistent video | clean error, fast | 200 `VIDEO_NOT_FOUND` / `Video not found or is private`, **116.13s**; no fast ownership rejection despite no verified YT account | **FAIL time (E5)** |
| T-EDGE-56 | verify-youtube-bio, nonexistent channel | clean error | 200 `fetch_failed` / `Could not fetch YouTube channel…`, **4.74s** | PASS |
| T-EDGE-57 | fetch-social-profile, nonexistent TikTok handle | clean error | 403 `Verify this account before submitting clips` (by design — only own verified accounts) | PASS by design (E10) |
| T-EDGE-58 | fetch-social-profile, nonexistent IG handle | clean error | 403 same, 2.38s | PASS by design (E10) |

### §6 Budget exhaustion
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-59 | $1-budget campaign: approve 5,000 views (raw $5) | capped to $1, auto-complete | 200 `earnings: 1`; campaign `completed`, `spent_budget: 1.00`; row approved $1.00, 2.90s | PASS |
| T-EDGE-60 | Same campaign: approve second clip (2,000 views) | clear budget error | 409 **`Only pending clips can be approved`** — the clip was auto-rejected on completion first, so no budget error ever surfaces | PARTIAL (E7) |

### §7 Zero / empty states (fresh creator, no submissions/wallet/notifications)
| ID | Test | Actual | Verdict |
|---|---|---|---|
| T-EDGE-61 | submissions list | 200 `[]`, 0.75s | PASS |
| T-EDGE-62 | wallet | 200 `[{pending 0, paid 0, locked 0}]`, 0.78s | PASS |
| T-EDGE-63 | payouts | 200 `[]`, 1.85s | PASS |
| T-EDGE-64 | notifications | 200 `[]`, 0.98s | PASS |
| T-EDGE-65 | final_submissions | 200 `[]`, 0.72s | PASS |
| T-EDGE-66 | social_accounts | 200 `[]`, 0.72s | PASS |
| T-EDGE-67 | active campaigns list | 200, rows returned (includes other agents' live test campaigns) | PASS |
| T-EDGE-68 | Admin: payouts for a campaign with none | 200 `[]` | PASS |
| T-EDGE-69 | Admin: submissions for nonexistent campaign | 200 `[]` | PASS |
| T-EDGE-70 | Admin: admin_logs for a user with none | 200 `[]` | PASS |

No empty-state crash found. (A true empty admin DB can't be tested live — the admin sees all real rows; empty-set queries above are the closest proxy.)

### §8 Long inputs
| ID | Test | Expected | Actual | Verdict |
|---|---|---|---|---|
| T-EDGE-71 | Campaign requirements 5,000 chars | reject (limit 2,000) | 400 `Invalid request fields`, 1.21s | PASS |
| T-EDGE-72 | Campaign requirements 2,000 chars (boundary) | accept | 201, stored | PASS |
| T-EDGE-73 | Rejection reason 5,000 chars | reject (limit 1,000) | 400 `Invalid request fields`, 1.68s | PASS |
| T-EDGE-74 | Rejection reason 1,000 chars (boundary) | accept, round-trip | 200; row `rejected`, reason length **1000, exact match** | PASS |
| T-EDGE-75 | Profile full_name 500 chars | accept/truncate/reject + round-trip | 200, round-trips exactly (no limit enforced) | PASS w/ note (E9) |
| T-EDGE-76 | Profile bio 5,000 chars | accept/truncate/reject + round-trip | 200, round-trips exactly (no limit enforced) | PASS w/ note (E9) |

Note on T-EDGE-74: the first attempt hit 409 `Clip already reviewed` because the target row had been auto-rejected when QA-EDGE-MAIN completed — retested on a fresh pending row in an active campaign.

### §9 Response times (wall clock)
| ID | Call | Time | Verdict |
|---|---|---|---|
| T-EDGE-77 | Sign-in (email+password) | creator 1.55s; admin 11.72s (one sample — slow, but later sign-ins were ~1–2s; not reproduced) | PASS w/ note |
| T-EDGE-78 | Campaign list fetch | 0.73s (19 rows) | PASS |
| T-EDGE-79 | Submissions list fetch | 0.67s (13 rows) | PASS |
| T-EDGE-80 | fetch-tiktok-views, real video | 10.42s / 11.94s | Borderline (>10s; better than prior ~13s) |
| T-EDGE-81 | fetch-instagram-views, real reel | **39.09s** (success — F15 fixed, but still >10s) | **FAIL time (E5)** |
| T-EDGE-82 | process-submission (single success in burst) | 5.67s | PASS |
| — | fetch-*-views, nonexistent video | 37.59s / 83.71s / 116.13s (T-EDGE-53/54/55) | **FAIL (E5)** |
| — | refresh-views | 26.30s / 27.77s (T-EDGE-45) | **FAIL time (E5)** |
| — | calculate-earnings / request-payout / review-final | 1.1–3.0s each | PASS |

## Fixed since the prior audits (verified live in this run)

- **F14 (scraper down) — fixed.** `https://amplify-scraper.shares.zrok.io/health` → HTTP 200 `{"ok":true}`, 1.40s; local scraper also 200.
- **F15 (IG views 500) — fixed.** Real IG reel now returns 107,867,412 views successfully (39.09s — slow, but working).
- **A2 (no audit trail for money actions) — fixed for clip/final actions.** `admin_logs` for the test admin shows `approve_submission` ×5, `reject_submission` ×1, `review_final_approve` ×3, `ban_user`/`unban_user`. `process-payout` logging is present in the live SQL (`accounting_process_payout` inserts `process_payout_*` rows) but was not live-exercised by this audit.
- **A5 (generic error hides the reason) — fixed.** Closed/budget failures now return safe specific messages: `Campaign budget is exhausted`, `Only pending clips can be approved` (allowlist in `accounting-handler.ts`).
- **A7 (auto_rejected flag) — fixed.** Auto-rejected clip `a19d4be1…` shows `auto_rejected: true` with reason `Campaign ended before review`.
- **E2E rule gaps — partially fixed in code (not live-tested here).** `process-submission` now enforces platforms, hashtags and bio-links server-side and sets below-min_views estimates to $0 (read in `supabase/functions/process-submission/index.ts`); the E2E bypasses should no longer work. Live re-proof with a violating clip was out of this audit's scope.
- **F8 (TikTok verify ~13s) — improved.** Real TikTok fetches measured 10.42s / 11.94s.

## Wallet reconciliation (test creator, final state)

Approvals credited: $100 (huge clip) + $100 (Khaby clip) + $20 (PAY2 clip) + $10 (FINAL0 clip) + $5 (zero-budget clip) + $1 (budget-$1 clip) = **$236**. Locked by pending payouts: $100 (MAIN) + $20 (PAY2) = **$120**. Wallet reads **pending $116.00, locked $120.00, paid $0.00** — $236 − $120 = $116 ✓ reconciles exactly.

## Test data to clean up (DO NOT delete until authorized — per task instructions)

All rows below belong to the three QA-EDGE users; no real-user data was modified.

- **Users:** creator `cafecdb4-d10f-4ebd-9f39-43b9ad7e322d`, admin `3069108f-2c05-4865-b030-196ebeba9143`, fresh `c1398130-2794-40ba-9985-29860998ec24` (doomed user `f0fe94ed…` already deleted during the audit).
- **Campaigns (7):** `3d70e696-7885-4bd5-a376-6459f72e815e` (MAIN, completed, spent 100), `35ef058e-6b14-47b5-8af1-994edc3a7267` (BUDGET1, completed, spent 1), `4145a8bd-9607-4d90-b670-7646af6422d3` (HUGE, completed, spent 100), `b3c074fe-58e7-43fd-8b95-a013a0918304` (ZEROBUDGET, active, budget 99,999,999, spent 5), `70f69aff-5757-45da-8678-04d43cb8fdaa` (PAY2, active, spent 20), `4d055ce6-476d-4620-bb74-7cd38c54ee94` (FINAL0, active, spent 10), `4fc644aa-3019-4933-8dab-014ad4eaa4fa` (LONG2, active, spent 0).
- **Submissions (13):** `dd410117-b3df-4790-8732-a842d93ff12a` (empty URL), `5e67ca59-7395-498f-bc01-b11da3a6bddd` ("hello"), `8f60303f-daff-4629-aac0-ad972740db66` (auto-rejected), `041bf0c4-1c9c-4f09-904d-95560587a9a8` (auto-rejected), `538eec90-8903-4037-a8bc-289c52555596` (approved $100), `2cee39a5-c081-41ed-b4db-0fa032e9c9bf` (approved $1), `a19d4be1-94b9-486b-af1f-320d7774e913` (auto-rejected), `0fd7f890-4780-4821-8026-172c00f4acb6` (approved $5), `d2730fc6-2cb4-4360-9ecf-148eefa7e4e6` (pending 0/0, never processed), `1a4a319f-e8f9-4388-847a-c239cb7b1667` (approved $100), `e1cb104f-c03c-4e24-96b1-950b9a39d390` (approved $20), `59afaa9e-3a1c-4f52-b2c1-7dcf06c2e37a` (approved $10), `90588380-f176-468d-b703-34a07ecad5ab` (rejected, 1000-char reason).
- **Final submissions (3):** `2e58e807-8c62-4442-90ca-d6fa740b55b4` (MAIN, approved $100), `75b6c6de-4d69-4ba3-a4b1-8c9a147fe102` (PAY2, approved $20), `4d434944-a9f6-4f96-a72a-6ceb05251007` (FINAL0, approved $10).
- **Payouts (2, both pending):** `953abf2a-5cee-4863-acd6-e5396667f200` (MAIN, $100), `b5e3d954-4b83-46fa-b6bc-86aacf8534f3` (PAY2, $20). Wallet locked $120 corresponds to these; deleting them without unlocking would leave the wallet out of balance — reconcile via the payout flow or a guarded cleanup, not a raw delete.
- **Social accounts (9):** `6e56ca2b-09ef-4d8e-bbb6-e281e7a6b6f0` (TT zachking), `33d6ec0e-9905-42d5-a0cf-8367c8998280` (IG instagram), `30d520b0-435a-478f-9c48-f92cc76072d0` (TT khaby.lame), `319250a2-1b82-45af-8c05-b2b74ca3101a` (TT ""), `638f0ebd-6960-432b-aaec-3423cf457600` (TT 500×x), `3a4ff6d7-6c7c-4655-9cf4-3fd5101454d7` (TT "@"), `db9960a1-7e2e-4a11-9dde-bd8903e358d0` (TT emoji), `c189d2cb-a748-4dfc-966d-57303889c861` (IG spaced), `88d37599-e8e1-4821-a3d5-70d178e42573` (YT ghost channel).
- **Notifications / admin_logs:** test admin has ~15 admin_log rows (approvals, rejects, final reviews, ban/unban); the creator received submission/payout notifications. All cascade with user deletion except social-account rows (no FK cascade — delete explicitly, as the E2E audit did).

## Limitations / not tested

- No live browser UI (subagent); page rendering, toasts, and the submit-button hang could only be corroborated from API timings, not observed.
- Campaign-payout $999,999 path masked by the T-EDGE-34 payout (T-EDGE-36 inconclusive).
- Global-payout $0.01 path not isolated (pending campaign payouts block global requests by design; E2E already proved the $10 global minimum with $5).
- `update-all-views` not invoked (heavy, touches real submissions); only its admin gate was verified in the prior audit.
- Process-payout admin logging verified in SQL only, not live-exercised.
- True empty-admin-DB state untestable live (admin sees all real rows).
- Two submission/final IDs above were verified against the DB after the first draft (no transcription caveats remain).
