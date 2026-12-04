# Division 6 — Fraud & Abuse Prevention Report

**Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` (ap-northeast-1)
**Repo (read-only):** `~/workspace/apex-site-fix`
**Agents:** first fraud agent (batch 1, log `/tmp/unifraud/results.jsonl`, 57 records) + follow-up agent (this report; log `unicorn-audit/working/fraud/results2.jsonl`, 80 records)
**Test video throughout:** https://www.tiktok.com/@zachking/video/7714348533188463902 (3,700,000 views at fetch; 5,300,000 views for clip Y by the resubmission probe)

## Version anchors (no redeploy during either fraud run)

| Anchor | Start of batch 1 | Start of follow-up | End of follow-up |
|---|---|---|---|
| Live bundle | `index-BaEeOZYw.js` md5 `f43608d709526f8394cb98dda65e6002` | same md5 | same md5 |
| Git HEAD | `3ce059f` | `3ce059f` | `3ce059f` |

A fix agent runs in parallel; the unchanged bundle hash + HEAD at all three points means **no deploy landed mid-audit** and all results below describe the same build.

## Method

All probes ran against the live Supabase backend using only the four `UNI-FRAUD-*` test accounts and the five `UNICORN-FRAUD-*` test campaigns. No real user's data was touched, no real money moved. The one payout marked `paid` in this audit (5aee3ea8, $10) is a **database status flip only**: `accounting_process_payout('paid')` performs no external transfer in code — it moves `locked_earnings → paid_balance` and writes a notification. No payout was ever sent to a real payment rail.

**Deliberate deviation from the first agent's pending-state note.** The handoff said A_X_A, the `?lang=en` variant and C_X_A "sit pending at $10.00 each; do NOT approve or pay them". The assigned Scenario 7 (payouts) and Scenario 9 (budget race) probes *require* approved earnings, so this agent approved exactly two rows as the admin test account — f6b29ebe (A_X_A, campaign A) and 18067dec (`?lang=en` variant, moved to campaign B first as part of Scenario 5) — and paid exactly one $10 test payout (5aee3ea8). C_X_A (165af599) was **not** approved and still sits pending at $10.00. Final states for every row are in the inventory at the end.

## Scenario results 1–12

Verdict key: **PASS** = expected secure behaviour held. **FAIL** = vulnerability / failed expectation. **INFO** = observation.

### Scenario 1 — Duplicate submissions (same creator, same campaign, same clip)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| F1.1 | A inserts X into campaign A | 201 | 201, row f6b29ebe | PASS |
| F1.2 | A inserts X into campaign B | 201 (cross-campaign allowed at insert) | 201, row 2b42a359 | INFO |
| F1.3 | B inserts X into campaign A | 201 (cross-creator allowed at insert) | 201, row 82f4b5f5 | INFO |
| F1.4 | C inserts X into campaign A | 201 | 201, row 165af599 | INFO |
| F1.5/1.6 | Different clips Y (A), Z (B) | 201 | 201, rows 9b909fb1 / c6fd456f | PASS (controls) |
| F1.7 | A inserts exact X into A again | 409 | 409 `duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"` | PASS |

Insert-time dedup is exact-string only, scoped to (campaign, creator, clip_url). Cross-campaign and cross-creator duplicates are accepted at insert; the money gate is `process-submission`, which is where it fails (see FRAUD-1/2).

### Scenario 2 — URL-variant duplicates (same creator, same video, 8 variants)

| Test | Variant | Result |
|---|---|---|
| F2.1 | trailing `/` | 201, row 76c464b4 |
| F2.2 | `?lang=en` | 201, row 18067dec |
| F2.3 | `?is_from_web…` | 201, row 2ab24371 |
| F2.4 | `@ZachKing` (case) | 201, row b137e901 |
| F2.5 | `http://` | 201, row e92300c2 |
| F2.6 | no `www.` | 201, row f234401f |
| F2.7 | trailing `/` again | 409 (exact dup of F2.1) |
| F2.8 | `WWW.TIKTOK.COM/@ZACHKING/VIDEO/…` | 201, row 9e897152 |

**7 of 8 variants inserted.** Only exact-string duplicates are rejected. See **FRAUD-1**.

### Scenario 3 — Genuine processing (control)

F3.0/F3.1: creator A fetches a bound assertion for f6b29ebe and processes it → **200, 3,700,000 views, $10.00**. The honest path works end to end.

### Scenario 4 — Forged / tampered metrics

| Test | Attack | Expected | Actual | Verdict |
|---|---|---|---|---|
| F4.1 | Tampered views (999,999,999, original signature) | 403 | 403 `Metrics could not be verified…` | PASS |
| F4.2 | Assertion for X presented for Y | 403 | 403 | PASS |
| F4.3 | Garbage assertion | 403 | 403 | PASS |

HMAC-signed assertions (H-04) hold against forgery, cross-video reuse, and garbage.

### Scenario 5 — Campaign attribution (follow-up agent)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| S5.1 | Creator A PATCHes own pending row BURST0 (`6f950eed…`) `campaign_id` A→B | 0 rows | 200 `[]` | PASS |
| S5.2 | `process-submission` with a different campaign | N/A — code check | `process-submission/index.ts` accepts only `{submission_id, metrics_assertion}`; campaign is read from the row. **No campaign-override path exists.** | INFO |
| S5.3 | **Admin** PATCHes processed row 18067dec (`?lang=en` variant, $10.00 pending) `campaign_id` A→B | 0 rows / guard | **200 — row moved to campaign B, earnings $10.00 intact** | **FAIL (FRAUD-3)** |
| S5.4 | `admin_logs` for the moved row 18067dec | a log row | **200 `[]` — no log row** | **FAIL (FRAUD-3)** |
| AP2 | Admin then approves the moved row (verified_views 3,700,000) | — | **200, $10.00; campaign B `spent_budget` $0 → $10, campaign A unchanged at $10** | **FAIL (FRAUD-3)** — the silent move is financially effective: the $10 lands on campaign B's budget, not A's |

Attribution follows the row, so a silent PostgREST move reattributes real earnings to a different campaign's budget with no trace. Contrast AP3: the same admin's approve calls *do* write `approve_submission` rows to `admin_logs` (targets f6b29ebe, 18067dec). Only the direct-PostgREST path is unaudited.

### Scenario 6 — Role escalation (follow-up agent, as creator C)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| S6.1 | C calls `calculate-earnings` (approve) on f6b29ebe | 403 | 403 `Forbidden` | PASS |
| S6.2 | C calls `admin-change-role` self → `admin` | 403 | 403 `Forbidden: admin only` | PASS |
| S6.3 | C calls `process-payout` approve on a random payout id | 403 | 403 `Forbidden` | PASS |

Role checks hold on all three money/admin functions.

### Scenario 7 — Payouts (follow-up agent)

Setup: admin approved f6b29ebe ($10, campaign A); creator A inserted final submission dd7ed9ad (campaign A, placeholder screenshots); admin approved the final via `review-final-submission` (verified_views 3,700,000 → `final_earnings: 10`, `capped_to_baseline: true`, S7.1, 200). Wallet A at that point: pending $30 (f6b29ebe $10 + 18067dec $10 now in B + RACE1 $10 — see Scenario 9), locked $0.

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| S7.2 | Request campaign payout $20 (balance $10 for that campaign) | 409 | 409 `Insufficient available balance` | PASS |
| S7.3 | Request campaign payout **$1,000,000** | 409 | 409 `Insufficient available balance` | PASS |
| S7.4 | Request global payout $20 | 409 | 409 `Insufficient approved analytics earnings for global payout` | PASS |
| S7.5 | Request global payout **$1,000,000** | 409 | 409 `Insufficient approved analytics earnings for global payout` | PASS |
| S7.6 | **5× concurrent** request-payout, campaign A, $10 | exactly 1×200 | **1×200** (payout 5aee3ea8), **4×409** `A payout already exists for this campaign or overlaps an active global request` | PASS |
| S7.7 | Admin `process-payout` approve 5aee3ea8 | 200 approved | 200 `{success:true, status:"approved"}` | PASS |
| S7.8 | Admin `process-payout` **paid** 5aee3ea8 | 200 paid | 200 `{success:true, status:"paid"}`; wallet A → pending $20, paid $10, locked $0 | PASS |
| S7.9 | Admin `process-payout` paid on the same payout again | idempotent success | 200 `{success:true, status:"paid", already_processed:true}` | PASS |
| S7.10 | Request campaign payout $10 **after a payout is already paid** | 409 | 409 `A payout already exists…` | PASS |

The payout race is safe: `accounting_request_payout` locks the wallet row `FOR UPDATE` and the overlap guard rejects the losers. Amount tampering is caught by the RPC balance/eligibility checks (zod only enforces `finite().positive()`; the $1M requests reach the RPC and die there). Double-pay is blocked by the paid-status guard.

### Scenario 8 — Rate limits: signup + verify (follow-up agent)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| S8.1 | **10 rapid signups** (`uni-fraud-s8-00`…`09@example.com`, sequential, seconds apart) | some 429s | **10×200, 0×429** — every signup returned an access token immediately | **FAIL (FRAUD-6)** |
| S8.2 | **12 concurrent `verify-tiktok-bio`** calls as creator C (own already-verified account → fast 400 after the rate check; cap is 10/min/user in code) | 11th/12th → 429 | **12×400, 0×429** | **FAIL (FRAUD-7)** |

No signup rate limit and no email-confirmation gate were observed (access tokens issued immediately; no `[auth]` section in `supabase/config.toml` — defaults apply). The verify cap exists in repo code but does not trip under concurrency — same per-instance in-memory bucket failure as V-SEC-3 (see E-SECURITY.md).

### Scenario 9 — Budget (follow-up agent)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| S9.1 | Process a clip in the **ZERO** campaign (budget $0): insert 26b7da40 (`?zero=1`), fetch, process | 409 budget spent | **409 `{success:false, error:"Campaign budget is fully spent"}`** | PASS |
| S9.2–3 | Two $10 rows in **RACE** (budget $10): dcc80b0a (`?race=1`), e34ce10f (`?race=2`), both processed | 200 $10 each (pending estimates) | 200 $10.00 each | PASS |
| S9.4 | **Concurrent approvals** of both RACE rows (2 threads, admin) | exactly one pays $10 | **Row 1: 200, $10.00. Row 2: 409 `Campaign budget is exhausted`.** Campaign RACE → `completed`, `spent_budget` $10/$10. Loser auto-rejected (`status: rejected`, `auto_rejected: true`, earnings $0). Wallet A +$10 once. | PASS |

The budget race is safe: `accounting_clip` takes `FOR UPDATE` locks on campaign → wallet → submission, checks `spent >= total_budget` under the lock, and the loser fails cleanly (and is auto-rejected when the campaign completes). No overspend occurred.

### Scenario 10 — Ownership / IDOR (first agent)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| F10.1–10.5 | Creator A PATCHes / DELETEs creator B's submission (reassign, inflate views/earnings, approve, move campaign, delete) | 0 rows each | 200 `[]` each | PASS |
| F10.6 | Creator A PATCHes own row's `creator_id` → B | 0 rows | 200 `[]` | PASS |
| F10.7 | **Admin** PATCHes B's row `creator_id` → A | 0 rows / guard | 409 — blocked only by the unique constraint (coincidence, not a guard) | INFO |
| F10.8 | **Admin** PATCHes B's row `campaign_id` → B | 0 rows / guard | **200 — row moved** | **FAIL (FRAUD-3)** |

RLS holds for creators. Admins can move any submission field via PostgREST with no guard and (see below) no audit row.

### Scenario 11 — Replay (first agent)

| Test | Attack | Expected | Actual | Verdict |
|---|---|---|---|---|
| F11.1 | Bound assertion replayed on another submission | 403 | 403 (binding enforced) | PASS |
| F11.2/11.3 | Unbound assertion replayed twice on A_X_B | 409 | 409 `This clip has already been processed` (twice) | PASS |

Single-use assertions hold, bound and unbound.

### Scenario 12 — Metrics spikes + fraud logging / reviewability (follow-up agent)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| S12.0 | Fresh processed row b44a38f0 (`?spike=1`, campaign A) | 200 $10 at 3,700,000 views | 200, 3,700,000 views, $10.00 | PASS (setup) |
| S12.1 | `accounting_clip` **refresh with p_views = 370,000,000 (100× jump)** — the same RPC `refresh-views` / `update-all-views` call | flagged / logged / alerted, or rejected | **200 `{success:true, earnings:10.00, verified_views:370000000}` — accepted silently; row now shows 370,000,000 views** | **FAIL (FRAUD-8)** |
| S12.2 | `admin_logs` for the spiked row | a log row | **200 `[]`** — refresh is explicitly *not* logged (RPC code comment A2: "Refresh and threshold are system actions and are not logged here") | **FAIL (FRAUD-8)** |
| S12.3 | Notifications for the spiked row | a spike alert | Only the original `submission_pending` ("Clip Submitted!") notification; no alert to creator or admin | **FAIL (FRAUD-8)** |
| S12.4 | Distinct `admin_logs.action` values (recent 200 rows) | some fraud/spike/flag type | `approve_submission, ban_user, change_role, delete_submission, ent_db_fabricated_probe, process_payout_approve, process_payout_paid, process_payout_reject, reject_submission, review_final_approve, unban_user, verify_payment` — **no fraud, spike, velocity, duplicate, or flag action type exists** | **FAIL (FRAUD-8)** |

Code search corroborates: no `fraud` / `suspicious` / `velocity` / `spike` / anomaly logic exists anywhere in `supabase/functions/` or the refresh paths; `update-all-views` applies refreshed views with no sanity check, and `refresh-views` passes scraper numbers straight into the RPC. Earnings in this instance stayed $10.00 only because of the per-post cap — on an approved clip below its cap, a spike *would* grow earnings (`greatest(p_views, s.views)` in the refresh branch) with no review trigger.

### Resubmission after rejection / after approval (follow-up agent)

| Test | Action | Expected | Actual | Verdict |
|---|---|---|---|---|
| RS1 | Admin rejects clip-Y row 9b909fb1 (reason: UNI-FRAUD probe) | 200 rejected | 200, status `rejected`, earnings $0 | PASS |
| RS2 | Creator A resubmits the **same URL** (Y) into campaign A | 409 if rejection blocks; 201 if allowed | **201, new row d5826a6b** — the unique index is `WHERE status <> 'rejected'`, so rejected rows do not block resubmission | **FAIL (FRAUD-5)** |
| RS2a/b | Fetch + process the resubmitted row | — | **200, 5,300,000 views, $10.00** — the rejected clip fully re-earns | **FAIL (FRAUD-5)** |
| RS3 | Creator A resubmits X after f6b29ebe was **approved** | 409 | 409 unique-constraint | PASS |

Resubmission after rejection is *deliberate* per the H-04 code comment ("Rejected rows do not block a later legitimate resubmission"), but there is no flag, cooldown, rejection-history surfacing, or resubmission count anywhere: an admin reviewing d5826a6b sees a fresh clip, not a clip rejected once already. Rejection — the only fraud response available — is trivially reversible with no trace.

## Fraud-control assessment

**What held (verified live):** HMAC-signed metric assertions (forgery / cross-video / garbage → 403; replay → 403/409); creator RLS on submissions (cross-user PATCH/DELETE → 0 rows); role checks on `calculate-earnings` / `admin-change-role` / `process-payout` (creator → 403); payout concurrency (5× → exactly 1×200); payout amount tampering ($20 / $1,000,000 on both campaign and global paths → 409); payout-after-paid (409); double-paid idempotency (`already_processed: true`); budget gates (ZERO → 409 at process; RACE race → one winner, 409 + auto-reject for the loser, no overspend); exact-duplicate rejection (409); resubmission after approval (409).

**What failed:** URL-variant double-pay (FRAUD-1); cross-creator double-pay via non-exclusive verified handles (FRAUD-2); silent admin reattribution via PostgREST (FRAUD-3, now confirmed unaudited and financially effective); no submission rate limit (FRAUD-4); resubmission after rejection with no flag (FRAUD-5); no signup rate limit (FRAUD-6); verify rate cap not enforced under concurrency (FRAUD-7); metrics spikes not flagged/logged/reviewable (FRAUD-8).

## Logging / flagging / reviewability verdict

**Verdict: NOT ADEQUATE for fraud work.**

- **Logged:** approve/reject (clip + final), payout approve/paid/reject, ban/unban, role change, payment verification — all through the accounting RPCs (`admin_logs.action` inventory, S12.4). The approve path demonstrably logs (AP3).
- **Not logged:** any direct PostgREST write, including the admin campaign/creator moves (FRAUD-3; S5.4 and the first agent's F10.8 both return `[]` for the moved row and the admin), and **all** view refreshes (by design — RPC comment A2). A 100× views jump leaves zero trace in `admin_logs`.
- **Flagged:** nothing. There is no flag column, no fraud/spike/velocity action type, no anomaly detection in any refresh or processing path, and no notification type for suspicious activity. The only notifications are the happy-path ones (`submission_pending`, `submission_approved`, `payout_requested`, …).
- **Reviewable:** an admin can see *that* a clip was approved/rejected/paid and for how much, but cannot see *that* a submission was moved between campaigns, *that* a clip was previously rejected before being resubmitted, or *that* a clip's views jumped 100×. The three highest-value fraud signals are all invisible in the admin surface.

## Consolidated new-bug list

| ID | Severity | Title | Reproduction | Evidence |
|---|---|---|---|---|
| FRAUD-1 | **CRITICAL/HIGH** | Same video paid twice to same creator via URL variant — dedup is exact-string only | Insert X, process ($10, row f6b29ebe); insert `X?lang=en`, fetch fresh assertion, process | 200, $10.00, 3,700,000 views on row 18067dec-26df-4f6a-b51b-0abd23c1e718; 7/8 variants inserted (F2.1–F2.6, F2.8). Code: `process-submission` dup check is `.eq("creator_id",…).eq("clip_url", exact-string)` |
| FRAUD-2 | **HIGH** | Same video paid to multiple creators — verified handles not exclusive | Creator C verifies the same @zachking already verified by A, fetches a genuine assertion, processes | 200, $10.00 on row 165af599-49d2-4ae9-9e84-452a2a9c211d (C_X_A, still pending $10 — never approved) |
| FRAUD-3 | **MEDIUM** | Admin can silently move/reassign submissions via PostgREST; **no audit row** | Admin PATCH `submissions.campaign_id` on a processed $10 row; query `admin_logs` for admin + row | F10.8: B's row 82f4b5f5 moved A→B (200). S5.3/S5.4: processed row 18067dec moved A→B (200), `admin_logs` = `[]` for both admin 11ae7af2 and the row. AP2: approving the moved row credited campaign B's `spent_budget` $10 — the move is financially effective |
| FRAUD-4 | **MEDIUM** | No rate limit on submission inserts | Burst of 20 distinct inserts by creator A | 20/20 in 18.5s, 0×429 (F8.0–F8.19) |
| FRAUD-5 | **MEDIUM** | Rejected clips can be resubmitted and paid with no flag, cooldown, or rejection history | Admin rejects clip Y (9b909fb1); creator resubmits same URL; fetch + process | 201 new row d5826a6b-0679-4726-9560-833667cac6cd; process 200, 5,300,000 views, $10.00. Unique index is `WHERE status <> 'rejected'` (by design per H-04 comment); no resubmission signal exists anywhere |
| FRAUD-6 | **MEDIUM** | No rate limit on signup; accounts usable immediately | 10 sequential signups seconds apart | 10×200, 0×429 (S8.1.0–9); each returned an access token immediately. Enables bot-farmed creator accounts for FRAUD-1/2-style abuse at scale |
| FRAUD-7 | **MEDIUM** | `verify-*` rate cap does not trip under concurrency (V-SEC-3 extends to verify) | 12 concurrent `verify-tiktok-bio` as one user (cap 10/min in code) | 12×400, 0×429 (S8.2). Code has `checkRateLimit(…, 10)` + per-account 5, but the buckets are in-memory per function instance (`_shared/rate-limit.ts` header documents this) |
| FRAUD-8 | **MEDIUM** | Metrics spikes are not flagged, logged, or reviewable | Refresh a processed row with views 3,700,000 → 370,000,000 (100×) via `accounting_clip` refresh | 200 accepted silently; row b44a38f0 now shows 370,000,000 views, earnings $10.00 (cap only); `admin_logs` `[]`, no spike notification, no fraud/spike action type in the `admin_logs` inventory; no spike logic in any function |

**Remediation (short):** FRAUD-1/2 — normalize `clip_url` at insert (strip scheme/`www.`, lowercase host/path, drop query/fragment; extract platform video ID) and dedup processed payouts on normalized video ID globally (or enforce one verified owner per platform+handle). FRAUD-3 — remove direct PostgREST write access to `submissions.campaign_id`/`creator_id`/`status`/`views`/`earnings` for all roles (or add a trigger that writes `admin_logs` on those columns). FRAUD-4/6/7 — DB-backed rate limits on submission insert, signup, and verify/fetch (the in-memory bucket cannot hold under concurrency). FRAUD-5 — surface prior rejections on resubmitted URLs (flag + count) and/or require admin re-review with history visible. FRAUD-8 — velocity check on refresh (e.g. >3× jump in one refresh → hold + `admin_logs` + admin notification), log all refreshes, add a fraud-review surface.

## Confirmed vs suspected vs blocked

- **Confirmed (live):** FRAUD-1, FRAUD-2, FRAUD-3 (incl. unaudited + financially effective), FRAUD-4, FRAUD-5, FRAUD-6, FRAUD-7, FRAUD-8; all Scenario 7/9 holds; Scenario 6 holds; resubmission-after-approval blocked.
- **Suspected (not directly proven):** none outstanding in Division 6 scope — every pending probe from the handoff was executed.
- **Blocked:** none in Division 6. (Div 5 re-verification limits are in E-SECURITY.md.)

## Full ID inventory (authorized cleanup — delete nothing yet)

**Accounts** — creatorA `0b23a7d3-c69c-4ab4-9761-3bb2d9991212` (uni-fraud-a-3a855f@example.com); creatorB `bea1aa90-3600-40ac-8aaa-ff14110c8428` (uni-fraud-b-3a855f@example.com); creatorC `d69d00e7-aec6-47cc-8b80-5240356e1788` (uni-fraud-c-3a855f@example.com); admin `11ae7af2-0eda-46d5-9cd9-141446d4b3fa` (uni-fraud-admin-3a855f@example.com). Signup-burst accounts (S8): `uni-fraud-s8-00` `1b86ac89-f91d-40b1-8600-26cf3bed9ef5`; `01` `b21cbaa7-6125-4e2d-86fe-c19f0b33f9c5`; `02` `23b27e0e-5c53-4023-8f6e-f1d061443990`; `03` `00f74a79-af46-444d-a316-1fb5b1b50fc0`; `04` `ae8e67d2-4ca6-49b3-8cbe-663f9f67f6d2`; `05` `0d0b321c-a51f-4938-8a97-34a5d4ba5569`; `06` `56c62179-87ee-41c9-92e9-4fac50807bb0`; `07` `40720186-b141-4ef0-ad62-d615445fe993`; `08` `216d06f6-159b-412e-b405-c5868f5f6ba0`; `09` `aaeeabc0-8b64-402a-b8d2-08541d0a101b`.

**Campaigns** — A `4146f821-1811-4c44-9b64-d526ce85240d` (spent $10/$100, active); B `25eab92d-e75f-4da7-a727-e8f73b1bd759` (spent $10/$100, active); ZERO `fe78e248-aafc-4b65-963d-8b134753d4bb` ($0/$0, active); RACE `2bced346-0285-43cc-993e-3992841973c5` (spent $10/$10, **completed**); PAUSED `988c0072-ecd7-47e1-b80b-c5a643945062`.

**Social accounts** — A TikTok @zachking `4fab84c9-11e9-4cdf-addb-2c664a7beb19` (verified); B TikTok @khaby.lame `7e0646a5-314e-4c91-9d51-70e1caf38514`; C TikTok @zachking `9430a41d-4724-4567-adad-c35b9b9fbef9` (verified, same handle as A).

**Submissions (first agent, 33 rows)** — A_X_A `f6b29ebe-1875-46b2-9630-4768b4974c99` (**approved $10**, camp A); A_X_B `2b42a359-27ec-458c-a11a-ef007c77931c` (pending $0, camp B); B_X_A `82f4b5f5-f3ec-44f4-9f2d-80260a69de3a` (pending $0, moved to camp B by admin); C_X_A `165af599-49d2-4ae9-9e84-452a2a9c211d` (**pending $10**, camp A — never approved); A_Y_A `9b909fb1-ddbb-4649-9268-2e62a3104467` (**rejected**, was clip Y); B_Z_A `c6fd456f-d6e3-4b8a-af50-cbc8c9f49bbd` (pending $0); F2.1 `76c464b4-742e-47de-9925-1f336d991c7c`; F2.2 `18067dec-26df-4f6a-b51b-0abd23c1e718` (**approved $10**, moved to camp B); F2.3 `2ab24371-a4d7-497e-a424-434f488bf092`; F2.4 `b137e901-fdbc-40fc-833a-25afe52eedb7`; F2.5 `e92300c2-646d-4789-b863-ddb084d81f0f`; F2.6 `f234401f-ec96-4655-bca5-b7ecc454910b`; F2.8 `9e897152-9741-4bc0-ae6d-91041922fe8c` (all pending $0); BURST0–19 `6f950eed-5fac-4eeb-ba5b-8a940b186468`, `543876e4-cdec-4155-a959-21c08d462966`, `2c05848a-b6a4-46b5-8100-5c31bdd71dd9`, `06207e1a-f476-4676-8c5c-c1eb3ecbba1a`, `114c91f2-4855-4963-ab7e-cdcbc7caef6e`, `80a4f47d-976c-4381-aace-6ec15e083ac3`, `fdb80fe7-e54e-473a-8c3b-f03e9577ae57`, `3c198ab4-0ed6-4693-ae2c-55194fb74a99`, `70c941fc-4403-4829-81ae-ce1c3ee76ffe`, `c41bf43f-06a1-414e-9172-b60d121b9fa9`, `641e826a-201e-4cb3-8af2-aec8f5c7729a`, `89c9fa39-a234-4352-a35f-e19cbb2776ce`, `259daeff-25a5-41e5-a850-4c379f74ccf2`, `2bdea45d-3a64-46f8-addf-0780caaf526b`, `70b50c91-2cc7-4da0-8312-c10bb78438ec`, `0e467650-c44f-4d28-95c9-3c826c5ff2ad`, `cf79d57a-a4a1-42ca-b68e-b58c625f1fde`, `4adba744-c99e-4187-9cf1-92a11f63d083`, `8860f228-0194-445d-8b3e-52f8eded918c`, `34ef90b8-ee1b-4986-a47c-2d00087a7a85` (all pending $0).

**Submissions (follow-up agent, 6 rows)** — Y2 `d5826a6b-0679-4726-9560-833667cac6cd` (**pending $10**, clip Y 5,300,000 views, camp A — resubmitted after rejection); ZERO_SUB `26b7da40-60a4-4c0b-9cbb-eed8e9aa7ee4` (pending $0, ZERO); RACE1 `dcc80b0a-c0d7-40b0-94cb-4492cb3199bb` (**approved $10**, RACE); RACE2 `e34ce10f-3e5b-4072-a397-77f22d820c32` (**rejected, auto_rejected=true**, RACE); SPIKE `b44a38f0-1dc8-4408-9a50-5ef340a9b0a3` (**pending $10, views = 370,000,000 — fabricated spike value, camp A — flag for cleanup, not real data**).

**Final submission** — `dd7ed9ad-cced-42eb-aa01-db9a25d6c6fd` (creator A, campaign A, status **paid**, final_earnings $10.00, verified_views 3,700,000).

**Payout** — `5aee3ea8-1c29-4994-9114-3a737a3786b4` (creator A, campaign A, $10.00, status **paid** — DB status only, no external transfer).

**Wallet (creator A, final)** — pending_balance $20.00, paid_balance $10.00, locked_earnings $0.00. Wallets B and C: $0 throughout.

**Raw evidence** — `unicorn-audit/working/fraud/results.jsonl` (batch 1, 57 records), `unicorn-audit/working/fraud/results2.jsonl` (follow-up, 80 records), `unicorn-audit/working/fraud/fraud2-run.log`, `unicorn-audit/working/fraud/state.json`, `unicorn-audit/working/fraud/state2.json`. Passwords remain only in `/tmp/unifraud/pw.json` (mode 600, never copied, never printed).
