# Division 3 — Business Simulation (D-BUSINESS-WORKFLOW)

- **Workstream:** B — Business Simulation. Audit only: no code changed, nothing deployed, no real users touched, no real payouts triggered (mark-paid only flips DB status; no external transfer is triggered by `process-payout`).
- **Date:** 2026-12-03, run ~06:30–06:46 UTC (12:00–12:16 IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- **Repo:** ~/workspace/apex-site-fix (READ-ONLY for this workstream)
- **Prior audits read first (not redone):** `QA-AUDIT-REPORT.md`, `E2E-TEST-REPORT.md`, `enterprise-qa/ENTERPRISE-QA-REPORT.md` (+ `E-FINANCIAL-INTEGRITY.md`, `C-CREATOR-WORKFLOW.md`, `D-ADMIN-WORKFLOW.md`, `FAILURE-RECOVERY.md`), `FIX-REPORT.md`, `FIX-REPORT-ADMIN-E2E.md`, `VERIFY-FIXES-REPORT.md`, `QA-BROWSER-FINDINGS.md`
- **Note on a named file that does not exist:** the task named `FIX-REPORT-QA.md` — no such file exists in the repo. The fix record consulted was `FIX-REPORT.md` + `FIX-REPORT-ADMIN-E2E.md` (+ `VERIFY-FIXES-REPORT.md`).
- **Method:** live API/function/DB tests with isolated test accounts, exactly the edge functions + PostgREST calls the UI uses. No global `update-all-views`, no global `complete_expired_campaigns()`. Every probe scoped to `UNICORN-SIM-*` campaigns / `uni-sim-*` users. Full step log: `sim-log.jsonl` in this directory; harness: `harness.py`, `phase0.py`–`phase5.py`.

## 0. Version anchors

| Anchor | Start (~06:30 UTC) | End (~06:46 UTC) |
|---|---|---|
| Live bundle | `index-BaEeOZYw.js`, md5 `f43608d709526f8394cb98dda65e6002`, 1,428,138 bytes | identical, md5 unchanged |
| Git HEAD (repo) | `3ce059f` | `3ce059f` (unchanged) |
| Working tree | 54 dirty files (parallel fix agent actively editing) | 54 dirty files |

No deploy landed mid-audit during this run (bundle hash identical start→end). The live bundle is **ahead of repo HEAD**: it already contains the fix agent's newer admin UI (see §7) while the repo tree still carries those files uncommitted (`src/pages/AdminEditCampaign.tsx` untracked, `src/App.tsx` modified).

## 1. Verdict

**The core business loop works end to end and the money is exactly right — but the business cannot operate freely yet.** Two HIGH defects block normal operation:

1. **UNI-BIZ-01 (NEW, HIGH): a partial campaign payout strands the remainder forever.** After one campaign payout is paid, no second campaign payout for that campaign is possible, and the global path excludes the campaign too — the leftover balance has **no withdrawal path at all**. Proven live: $90.00 stranded in a test creator's wallet.
2. **FIN-02 (pre-existing HIGH, re-confirmed still open): a paid global payout permanently bricks that creator's future finals and clip reversals** — and the "campaign reconciliation" the error message demands does not exist anywhere in the product.

Practical consequence: the platform is operable **only** under strict payout discipline — campaign payouts must always be for the **full** final amount, and global payouts must **never** be used until FIN-02 is fixed. Any creator who takes a partial payout or a global payout today ends up with stranded or bricked earnings. Banned creators can also still submit clips (UNI-BIZ-02, H-DB-03 confirmed still open).

Everything else in the simulated business passed: full lifecycle, budget exhaustion with exact auto-complete, refresh deltas, rounding, rejection/reversal, minimums, concurrent idempotency, reject path, role consistency, and the complete admin audit trail.

## 2. The simulated business

### 2.1 Accounts (all `uni-sim-*@example.com`, throwaway password, created via live sign-up; roles via SQL)

| Key | Email | User id | Roles |
|---|---|---|---|
| admin | uni-sim-admin@example.com | `2f0a1718-cb7f-475d-8f96-565aa8a73ae0` | admin + creator |
| finops | uni-sim-finops@example.com | `ba978419-8858-47ef-b3cc-48109055cccd` | admin (finance operator) |
| high | uni-sim-high@example.com | `53265ffb-3675-438d-8db7-2c0efbec9612` | creator (high performer) |
| low | uni-sim-low@example.com | `66be1647-74a1-4eeb-90cf-cfe4831b43a2` | creator (low performer) |
| min | uni-sim-min@example.com | `33038a74-e149-45d3-9e59-e98eb263e67d` | creator (below-min + volume) |
| fin02 | uni-sim-fin02@example.com | `8ce361ce-37b0-46c6-aa90-51a9fbd54db7` | creator (FIN-02 retest) |
| rej | uni-sim-rej@example.com | `5f8305e4-8806-4066-8ec7-4efbdd074aa3` | creator (reject-path test) |

Social accounts (admin-verified via SQL, real public accounts): each creator TikTok `@zachking`; high also TikTok `@khaby.lame`. The pre-existing QA accounts (`qa-creator-test-20261203@example.com` `f253a977…`, `qa-admin-test-20261203@example.com` `538b4a79…`) were **not** reused for sign-in — the creator password is not recorded in `QA-BROWSER-FINDINGS.md`, and fresh accounts kept the audit trail clean. They were not modified.

### 2.2 Campaigns (all created via `create-campaign` as admin, HTTP 201)

| Key | Name | Rate | Min views | Max/post | Budget | Min payout views | Final state |
|---|---|---|---|---|---|---|---|
| HIGH | UNICORN-SIM-HIGH `d3d0d3b2…` | $5.00/1k | 1,000 | $50 | $1,000 | 10,000 | active, spent $100.00 |
| LOW | UNICORN-SIM-LOW `6bf62852…` | $2.00/1k | 1,000 | $10 | $50 | 1,000 | **completed, spent $50.00** |
| ROUND | UNICORN-SIM-ROUND `4bc580d6…` | $1.50/1k | 1,000 | $50 | $100 | 1,000 | active, spent $51.85 |
| END | UNICORN-SIM-END `4a725f5e…` | $1.00/1k | 1,000 | $5 | $100 | 1,000 | completed, spent $0.00 |
| FIN02 | UNICORN-SIM-FIN02 `7a7c5fd3…` | $2.00/1k | 1,000 | $20 | $100 | 1,000 | active, spent $20.00 |
| FIN02B | UNICORN-SIM-FIN02B `a5eb7dc3…` | $2.00/1k → edited to $4.00/1k, max $100 (§6) | 1,000 | $20 → $100 | $100 | 1,000 | **completed (latched, §8), spent $60.00** |

### 2.3 Final wallet state (all reconcile — see F-FINANCIAL-INTEGRITY.md)

| Creator | Accepted | Pending | Locked | Paid | Note |
|---|---|---|---|---|---|
| high | $151.85 | **$90.00 stranded** | $0.00 | $61.85 | UNI-BIZ-01 |
| low | $14.00 | $4.00 | $0.00 | $10.00 | |
| min | $36.00 | $26.00 | $0.00 | $10.00 | $26 unwithdrawable: campaign payout blocked by paid payout (same rule as UNI-BIZ-01, remainder $26) |
| fin02 | $80.00 | $70.00 | $0.00 | $10.00 | FIN-02 bricked: $70 unreviewable/unpayable |
| rej | $0.00 | $0.00 | $0.00 | $0.00 | rejected payout forfeited $40 by design |
| admin / finops | $0.00 | $0.00 | $0.00 | $0.00 | |

## 3. Scenario results

### 3.1 S1 — Full lifecycle, high performer (HIGH campaign) — PASS

| Step | Expected | Actual |
|---|---|---|
| Real fetch path: `fetch-tiktok-views` Zach Heist `7714348533188463902` | views returned + signed assertion | 200, play_count **3,700,000**, assertion minted (~4 s) |
| `process-submission` H1 `c373fdb8…` | pending, earnings capped | 200, views 3,700,000, earnings **$50.00** (raw $18,500 → $50 cap) |
| Admin approve H1 @3,700,000 views | $50.00 | 200, earnings 50 |
| Admin approve H2 `4446f431…` @20,000 views | $50.00 (cap) | 200, earnings 50. Baseline $100 |
| Final `fbd7879d…` (tracked 3,720,000) review approve @3,720,000 | earnings $100, capped_to_baseline | 200, baseline 100, earnings 100, capped_to_baseline true |
| Payout $10 partial (of $100) | 200, pending −$10 / locked +$10 | 200, payout `66975c95…` $10; wallet pending 151.85→141.85, locked $10 |
| Second request while pending | 409 | 409 "A payout already exists for this campaign or overlaps an active global request" |
| Finance review: approve → paid (finops admin, **different admin** than approver) | paid once | approve 200; 2nd approve 409; paid 200; 2nd paid 200 `already_processed:true`; wallet paid $10, final → paid |
| Creator view vs admin view vs DB | identical | wallet + submissions identical across all three reads (§9) |

### 3.2 S2 — Low performer + below-minimum views — PASS

| Clip | Views | Expected | Actual |
|---|---|---|---|
| L1 `f51b8ae1…` (low) | 5,000 | $10.00 (cap) | $10.00 |
| L2 `08e759f9…` (low) | 2,000 | $4.00 | $4.00 |
| M1 `08610b09…` (min) | 500 (< min 1,000) | **$0.00** approved | $0.00 approved (F17 gate) |
| M2/M3/M4 (min) | 25,000 each | $10.00 each (cap) | $10.00 each |
| M5 `dd780c7e…` (min) | 25,000 | budget-capped (see §3.3) | **$6.00** (remaining budget 50−44) |
| LOW final (low) `a42a4d27…` | verified 7,000 | $14.00 | $14.00, capped_to_baseline false |
| MIN final (min) `c057945d…` | verified 100,500 | $36.00 capped | $36.00, capped_to_baseline true |

Rejected clip earnings stay $0: H3 `ac8e4ab5…` rejected pending → $0.00 with reason stored; approved R3 `abe695d2…` ($3.00) rejected → wallet high $106.35 → $103.35, `reversed_earnings: 3`, clip $0.00. **PASS.**

### 3.3 S3 — Low-budget campaign exhausts; auto-complete; approve-at-exhaustion — PASS (with a corrected expectation)

- LOW spent walked $0 → $10 → $14 → $24 → $34 → $44 → **$50.00**, status flipped `active → completed` exactly at budget. Stored spent = accepted spend, drift $0.
- My planned "approve after exhaustion → 409" did not occur as written: M5 was approved **while $6 remained** and was correctly **partial-capped to $6.00** (the budget cap, not an error). That is the correct approve-at-exhaustion behavior.
- A fresh insert into the completed campaign (M6 probe) was blocked by the DB trigger: HTTP 400 `"Campaign is closed or has ended; new submissions are not accepted"` — clean message, no row created. So no pending clip can exist in a completed campaign to approve; the A5 approve-in-closed-campaign path was already verified by prior audits and needs no re-proof here.

### 3.4 S4 — Clip submitted to a campaign that ends before review — PASS

- E1 `1a2b05ce…` pending in UNICORN-SIM-END. Admin completed the campaign via PostgREST PATCH (HTTP 204).
- E1 auto-rejected: status `rejected`, `auto_rejected=true`, `rejection_reason="Campaign ended before review"`, earnings $0.00. Creator notification `submission_rejected` / "Clip Auto-Rejected" written. F16/A7 confirmed live.

### 3.5 S5 — Views grow after approval (refresh delta) — PASS, both arms

| Case | Before | Refresh result | After |
|---|---|---|---|
| R2 `539aeced…` (ROUND, active) approved $1.50 @1,000 views | $1.50 | `refresh-views` 200, verified_views **5,300,000** (real), earnings 50 | **$50.00**, wallet high +$48.50 → $151.85 |
| L2 `08e759f9…` (LOW, completed) approved $4.00 @2,000 views | $4.00 | `refresh-views` 200, verified_views 5,300,000, earnings 4 | views updated to 5,300,000, **earnings stay $4.00**, wallet unchanged |

The refresh delta accrues exactly (capped, budget-aware) while the campaign is active, and correctly accrues nothing once the campaign is complete — views still update, money does not. **PASS.**

### 3.6 S6 — Rounding (fractional cents) — PASS

- R1 `807f3b4b…`: 1,234 views × $1.50/1k = $1.851 → stored **$1.85** (round-half-even/up to cent, exact).
- R2: 1,000 views → $1.50 exact. No fractional-cent drift anywhere in the sim.

### 3.7 S7 — Payout scenarios — PASS except UNI-BIZ-01

| # | Scenario | Expected | Actual |
|---|---|---|---|
| 1 | Below minimum ($5, low/LOW) | 409 "Minimum payout is $10" | **409, exact message** |
| 2 | At minimum ($10, low/LOW, campaign ended) | 200 → approve → paid | 200 payout `abd90701…`; paid; wallet low pending $4, paid $10; final → paid. Payout after campaign ends works. |
| 3 | Partial payout ($10 of $100, high/HIGH) | honored exactly | 200, exactly $10.00 (E1 fixed) |
| 4 | Second payout after first paid ($90, high/HIGH) | 200 for the $90 remainder | **409 "A payout already exists…" — UNI-BIZ-01** |
| 5 | Concurrent requests, clean campaign (rej/FIN02B, 3× $10 simultaneously) | exactly 1 succeeds | **1× 200, 2× 409** — true concurrency idempotency |
| 6 | Concurrent requests after a paid payout (high/HIGH, 3× $90) | — | 3× 409 (confounded by the paid-block, not a concurrency result; the clean test in #5 is the valid one) |
| 7 | Over-balance ($30 vs $26 left, min/LOW) | 409 "Insufficient available balance" | **409 "A payout already exists…"** — the existence check fires first and masks the balance check (same root as UNI-BIZ-01) |
| 8 | Payout reject path (rej/FIN02B $10 of $40) | reject reverses + disqualifies | 200 rejected; wallet $40 → **$0.00** (locked −$10, unrequested $30 forfeited by design); final → rejected $0; clip → rejected $0; disqualification row created; 2nd reject `already_processed:true`; re-request 409 "You are disqualified from this campaign" |
| 9 | Full payout (ROUND $51.85, high) | 200 → paid | 200 payout `7f650b0d…`; approve → paid; wallet paid $61.85 total |
| 10 | Global payout (fin02, $10) | 200 → paid (FIN-01) | 200 payout `9ef18911…`; approve → paid. FIN-01 fixed. |
| 11 | Global payout with $0 eligible (high, after both campaign payouts paid) | 409 Insufficient | **409 "Insufficient approved analytics earnings for global payout"** — confirms the $90 has no global path either |

### 3.8 S8 — Admin edits a campaign mid-flight — PASS (API proven; UI shipped live)

- API: PostgREST PATCH on UNICORN-SIM-FIN02B as admin → HTTP 204; `rate_value` 2.00 → **4.00**, `max_earnings_per_post` 20 → **100** stored.
- Effect: next approval at 10,000 views earned **$40.00** (new rate) instead of $20.00 — the edit takes effect on subsequent approvals.
- UI: **B-ADMIN-01 is FIXED in the live deploy.** The live entry bundle contains route `/admin/edit-campaign/:id` and an edit button (`/admin/edit-campaign/${s.id}`); the lazy chunk `assets/AdminEditCampaign-MWwZ71p3.js` (live, 10,941 bytes) edits `rate_value`, `min_views`, `total_budget`. The repo tree has the same page uncommitted (`src/pages/AdminEditCampaign.tsx`, untracked). **Not verified:** live browser click-through (this subagent has no browser control) — the page exists in the shipped JS and is routed; actual form submission in the browser still needs one live click-through by an agent with browser access.

### 3.9 S9 — Banned creator mid-lifecycle — MIXED (payout blocked ✓, submit NOT blocked ✗)

- Ban set via SQL (`profiles.is_banned=true`) on low creator **after** final approval, before payout.
- Payout request as banned creator → **403 "This account is banned"** ✓ (accounting-handler pre-check).
- Submission insert as banned creator into UNICORN-SIM-HIGH → **HTTP 201, row created** `491b8e24…` ✗ — **H-DB-03 confirmed still open** (UNI-BIZ-02). Row cleaned up via admin reject (reason "Sim: banned-creator probe cleanup"); creator unbanned afterwards.
- Note: the banned payout attempt was for LOW (already paid); the 403 came from the ban check before any payout logic — the block is at the right layer, it is the submit gate that lacks it.

### 3.10 S10 — Duplicate prevention + approve idempotency — PASS

- Re-insert of H1's URL for the same creator+campaign → **409** with the raw message `duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"` — no second row. The raw constraint name is still exposed at the PostgREST/API layer (B-MED-01 class; the browser toast mapping claimed in code was not verifiable without a browser).
- Re-approve of approved H2 → **409 "Only pending clips can be approved"**, wallet unchanged.
- Double approve / double paid on payouts → 409 / `already_processed:true`, no double credit (see §3.7).

## 4. Creator / admin / campaign / financial operations assessment

| Area | Assessment |
|---|---|
| Creator: discovery → submit | Works. Real-fetch submit path (TikTok) returns views in ~4 s and processes with the correct capped estimate. Discovery was single-listing only in prior audits; this sim ran 6 campaigns and all were visible/usable. |
| Creator: earnings & wallet | Exact to the cent at every step; pending/locked/paid transitions exact; refresh delta exact. |
| Creator: payout request | Works, minimum enforced, partial honored — **but see UNI-BIZ-01**: a partial request permanently strands the remainder. |
| Admin: campaign creation | Works via `create-campaign` (6/6, HTTP 201). |
| Admin: campaign editing | **Now works** — API proven, UI shipped live (§3.8). |
| Admin: submission review | Works; approve/reject exact; approve hard-gated on positive verified views (409 otherwise). |
| Admin: final review | Works; baseline cap exact; screenshot gate enforced (§5). |
| Admin: payout processing (finance) | Works via API with a **separate** finance admin (finops) — separation of duties is possible. UI: **now shipped live** — chunk `assets/AdminCampaignPayouts-DC5HSWCQ.js` (live) has Approve / Reject / Mark Paid buttons and `assets/useProcessPayout-D1Pcx10L.js` invokes `process-payout`. Browser click-through not verified by this workstream. |
| Admin: campaign completion | Manual completion works (API PATCH 204) and auto-rejects pending clips correctly. Budget-exhaustion auto-complete works exactly. **End-date auto-completion still has no invoker** (see §8). |
| Admin: bans | Ban blocks money ops but **not submits** (UNI-BIZ-02). |
| Financial ops: reconciliation | Exact, $0.00 drift (see F-FINANCIAL-INTEGRITY.md). |
| Notifications | Every lifecycle event notified the creator: `submission_approved` ×16 (15 at the phase-4 snapshot + 1 in phase 4b), `submission_rejected` ×5 (incl. the END auto-reject and the banned-probe cleanup), `final_submission_approved` ×5, `payout_requested` ×6 (5 at snapshot + 1 in phase 4b), `payout_approve` ×5, `payout_paid` ×5, plus `payout_rejected` ×1 (phase 4b). B-BE-05 confirmed fixed. |
| Audit trail | Every money action logged (see §5). |

## 5. Data consistency across roles

- Wallet (high): creator PostgREST read = admin PostgREST read = SQL: pending 90.00 / locked 0.00 / paid 61.85. **Identical.**
- Submissions (high/HIGH): creator read = admin read, all three rows with identical status/views/earnings. **Identical.**
- Cross-user isolation: low creator reading high creator's wallet → HTTP 200 `[]`. **Blocked.**
- Final vs wallet vs campaign spent: every final's `final_earnings` matches the wallet movement and the campaign `spent_budget` at each step; final ledger drift $0.00 across all 109 campaigns and all 89 users (§F).
- One inconsistency class remains: **error text** — the DB truth is consistent, but API error surfaces still leak raw Postgres internals for duplicate inserts (23505) and for a missing `video_link_3` on final insert (23502, see §8).

## 6. Admin audit trail (A2 re-verified)

`admin_logs` rows written by the two test admins during this sim: **36 total** — `approve_submission` ×16, `reject_submission` ×3, `review_final_approve` ×6, `process_payout_approve` ×5, `process_payout_paid` ×5, `process_payout_reject` ×1. Cross-checked against the money actions performed: 19 clip reviews (16 approve + 3 reject via `reject-submission`), 6 final approvals, 6 payouts processed (5 approve + 5 paid + 1 reject) — **every money action has exactly one log row; zero money actions unlogged.** (The rejected payout's clip+final reversal is covered by its `process_payout_reject` row; the second reject call wrote `already_processed` and no duplicate log.)

## 7. What the fix batch changed — re-verified here (not redone from prior audits)

| Prior finding | Status in this run |
|---|---|
| E1 payout amount ignored | **FIXED** — $10 partial honored exactly; $60 > $50 → 409 (new code read live: `amount := round(p_amount,2)`) |
| FIN-01 global payouts 100% broken | **FIXED** — global $10 → 200 → paid (live code: `sum(pay.amount)`) |
| B-BE-06 harvishreddy4 wallet | **FIXED, holds** — $500.00, drift $0.00 |
| B-BE-07 stored spent stale | **FIXED, holds** — $0.00 drift on all 109 campaigns |
| B-BE-01 screenshots server-side | **FIXED** — final insert without screenshots → 400 "Final submission requires both a demographics screenshot and an account analytics screenshot" (trigger `trg_final_screenshots_required`); review-final also enforces |
| B-BE-11 re-request after reject | **FIXED** — re-request after rejected campaign payout → 409 "You are disqualified from this campaign" (disqualification, not the payout row, is the blocker) |
| B-BE-10 notification type | **FIXED** — reject writes `payout_rejected` (observed in notifications) |
| B-BE-05 silent feedback loop | **FIXED** — approve/reject/final/payout/completion notifications all observed |
| F16/A7 auto-reject on complete | **FIXED** — auto_rejected=true + reason + notification |
| A5 closed-campaign approve error | **FIXED (prior)** — insert path now blocks earlier with a clean message; approve path verified by prior audits |
| B-ADMIN-01 no campaign edit UI | **FIXED in live deploy** — edit page + route in shipped JS (§3.8); API edit proven |
| B-ADMIN-02 no payout processing UI | **FIXED in live deploy** — payout page + Approve/Reject/Mark Paid in shipped JS (§4); browser click-through still unverified |
| B-BE-02 end_date auto-complete | **STILL OPEN** — `complete_expired_campaigns()` exists but nothing invokes it; the cron workflow file was deleted in the working tree (`.github/workflows/update-views-cron.yml` shows as `D`); no pg_cron/scheduler found |
| FIN-02 paid global payout bricks user | **STILL OPEN** — re-confirmed live (§8) |
| H-DB-03 banned creator can submit | **STILL OPEN** — re-confirmed live (§3.9) |
| B-MED-01 raw constraint in duplicate error | **STILL PRESENT at API layer** — 409 body still carries the raw constraint name |

## 8. New bugs found

### UNI-BIZ-01 — HIGH — Partial campaign payout strands the remainder permanently (no withdrawal path)

- **Reproduction:**
  1. Creator high, campaign UNICORN-SIM-HIGH, final `fbd7879d…` approved $100.00.
  2. Request campaign payout $10 → 200, payout `66975c95…`; approve → paid. Wallet: pending $90.00 (HIGH $90) + ROUND $51.85 → after ROUND payout, pending **$90.00**, paid $61.85.
  3. Request campaign payout $90 for HIGH → **409 "A payout already exists for this campaign or overlaps an active global request"**.
  4. Request global payout $10 → **409 "Insufficient approved analytics earnings for global payout"** (global eligibility excludes any campaign with a payout in pending/approved/paid).
- **Expected:** the $90 remainder withdrawable — either a second campaign payout up to `final_earnings − paid campaign payouts`, or inclusion in global eligibility.
- **Root cause:** `accounting_request_payout` existence check treats a `paid` campaign payout as blocking any further campaign payout for that campaign, while the global branch excludes campaigns with any paid payout. E1's partial-payout fix and B-BE-11's paid-blocks-second-payout rule contradict each other; the remainder is stranded by design collision. The enterprise audit recorded "Re-request after paid → 409 ✓" — that verdict is correct only for re-requesting the *same* money, not for withdrawing a *remainder*.
- **Impact:** any creator who takes a partial campaign payout can never withdraw the rest. MIN creator is in the same state with $26.00 (final $36, paid $10). In production this is creator money the business owes but cannot pay out through any product flow.
- **Evidence:** wallet high pending $90.00 / paid $61.85; both 409s above; final `fbd7879d…` status paid, `final_earnings` $100.00.

### UNI-BIZ-02 — MEDIUM — Banned creator can still submit clips (H-DB-03, still open)

- **Reproduction:** set `profiles.is_banned=true` on low creator (`66be1647…`); POST submission into UNICORN-SIM-HIGH as that creator → **HTTP 201**, row `491b8e24…` created. Payout request as the same banned creator → 403 "This account is banned" (correct).
- **Expected:** submit blocked for banned creators (same pre-check as money ops).
- **Evidence:** row `491b8e24…` (later admin-rejected as cleanup); ban/unban both via SQL, creator unbanned after the probe.

### UNI-BIZ-03 — LOW — Campaign completion latches on transient spend; reversals do not reopen

- **Reproduction:** UNICORN-SIM-FIN02B spent hit exactly $100.00 when the rej creator's $40 clip was approved → status `completed`. The payout was then rejected, reversing $40 → spent $60.00, but status **stayed `completed`** (spent $60 < budget $100).
- **Root cause (code):** `accounting_clip` sets `status='completed'` when `resulting>=total_budget` and otherwise keeps `ELSE status` — the flip is one-way.
- **Impact:** low in isolation (completion is plausibly terminal by design), but combined with a payout rejection it permanently closes a campaign that has freed budget and strands the remaining approved earnings behind a completed campaign. Flagged as a design question, not a crash.
- **Evidence:** campaign `a5eb7dc3…` status completed, spent $60.00, budget $100.00.

### UNI-BIZ-04 — LOW — Final insert with fewer than 3 video links leaks raw Postgres 23502

- **Reproduction:** POST `final_submissions` with only `video_link_1`/`video_link_2` → HTTP 400 `null value in column "video_link_3" of relation "final_submissions" violates not-null constraint`.
- **Expected:** a clean validation message (the UI always sends 3 links, but the API surface leaks DB internals — same class as B-MED-01).
- **Evidence:** three 400s in the phase-3a run (high/HIGH, low/LOW, high/ROUND); inserts with 3 links → 201.

### UNI-BIZ-05 — LOW (ops hygiene) — Repo `.env` publishable key belongs to the OLD project

- **Finding:** `~/workspace/apex-site-fix/.env` `VITE_SUPABASE_PUBLISHABLE_KEY` decodes to `ref: htkcortbngtlkjkmgbca` (the old project) and returns **401 "Invalid API key"** on `ycvgjzbfsatzymqxbdpr`; the registered connector credential fails the same way. The live site uses the new-style `sb_publishable_…` key embedded in its bundle. Any local tooling/script that reads `.env` for this project will silently authenticate against the wrong project (or fail). This initially blocked this audit's harness until the key was extracted from the public live bundle.
- **Evidence:** JWT payload `ref` + 401s; bundle `index-BaEeOZYw.js` carries the current key.

## 9. Confirmed vs suspected vs blocked

- **Confirmed (live, row-anchored):** full lifecycle; exact rate/budget/cap math; rounding; refresh delta + no-accrual-after-completion; auto-complete at exact budget; auto-reject on completion; partial payout honored; minimum enforced; concurrent idempotency (clean test 1/3); reject path + disqualification; role consistency; audit trail completeness; notification coverage; B-ADMIN-01/02 UI shipped live (JS chunks + routes); UNI-BIZ-01, FIN-02, UNI-BIZ-02, UNI-BIZ-03, UNI-BIZ-04.
- **Suspected (not proven):** B-MED-01's browser-toast fix — the raw constraint still surfaces at the API layer; whether the UI maps it cleanly could not be checked without a browser. The new admin payout/edit pages exist in shipped JS but their in-browser behavior (form submit, button wiring, error display) is unproven by this workstream.
- **Blocked / not attempted:** live browser click-through (no browser control in this subagent — needs a browser agent); `complete_expired_campaigns()` invocation (deliberately not run globally; no scoped variant exists); global `update-all-views` (deliberately not run); YouTube submit path (no verified YouTube account for test creators — same blocker as prior audits); last-admin guard (would require attempting to delete/ban an admin); `qa-creator` sign-in reuse (password not recorded).

## 10. Test-data inventory (LEFT IN PLACE — do not delete without authorization)

- **Users (7):** uni-sim-admin `2f0a1718…`, uni-sim-finops `ba978419…`, uni-sim-high `53265ffb…`, uni-sim-low `66be1647…`, uni-sim-min `33038a74…`, uni-sim-fin02 `8ce361ce…`, uni-sim-rej `5f8305e4…` (all `@example.com`).
- **Campaigns (6):** UNICORN-SIM-HIGH `d3d0d3b2…`, LOW `6bf62852…`, ROUND `4bc580d6…`, END `4a725f5e…`, FIN02 `7a7c5fd3…`, FIN02B `a5eb7dc3…`.
- **Submissions (19):** H1 `c373fdb8…`, H2 `4446f431…`, H3 `ac8e4ab5…`, L1 `f51b8ae1…`, L2 `08e759f9…`, M1 `08610b09…`, M2 `98c1cca9…`, M3 `f51ebd99…`, M4 `bf5c0a57…`, M5 `dd780c7e…`, R1 `807f3b4b…`, R2 `539aeced…`, R3 `abe695d2…`, E1 `1a2b05ce…`, fin02-FIN02 `830921ac…`, fin02-FIN02B `340d7b90…`, fin02-FIN02B-2 `f4b65d4a…`, rej `ef195df5…`, banned-probe `491b8e24…` (rejected as cleanup).
- **Finals (7):** HIGH `fbd7879d…` paid $100; LOW `a42a4d27…` paid $14; MIN `c057945d…` paid $36; ROUND `8aa28249…` paid $51.85; FIN02 `60280058…` approved $20; FIN02B `f48f0f73…` **submitted $0 (FIN-02 evidence, unreviewable)**; REJ `c763a6f4…` rejected $0.
- **Payouts (6):** high/HIGH $10 `66975c95…` paid; high/ROUND $51.85 `7f650b0d…` paid; low/LOW $10 `abd90701…` paid; min/LOW $10 `98dc9c8b…` paid; fin02 global $10 `9ef18911…` paid; rej/FIN02B $10 `c9c05a74…` rejected.
- **Disqualifications:** rej creator → FIN02B (payout `c9c05a74…`).
- **Known bricked/stranded test state (evidence, do not "fix" by hand):** high creator $90.00 stranded (UNI-BIZ-01); min creator $26.00 same-cause; fin02 creator FIN02B final `f48f0f73…` stuck `submitted` + clips unreversible (FIN-02).
- **No test payout was ever sent to a real payment rail.** No real user's data was modified. Baseline counts moved during the run (profiles 70→89, campaigns 89→109) from parallel QA agents; all findings are row-anchored to the IDs above, not global counts.
