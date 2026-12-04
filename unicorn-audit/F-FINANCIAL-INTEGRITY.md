# Division 4 Extension — Financial Re-verification (F-FINANCIAL-INTEGRITY)

- **Workstream:** B — Business Simulation, Division 4 extension. Audit only: no code changed, nothing deployed, no real users touched, no real payouts triggered (mark-paid only flips DB status; no external transfer is triggered by `process-payout`).
- **Date:** 2026-12-03, run ~06:30–06:46 UTC (12:00–12:16 IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- **Prior work re-verified (not redone):** `enterprise-qa/E-FINANCIAL-INTEGRITY.md` (run 2026-12-03 ~05:37–06:05 UTC; verdict: ledger reconciles exactly, $6,823.50, $0.00 drift; E1/FIN-01/B-BE-06/B-BE-07 fixed mid-audit; FIN-02 still open), plus `VERIFY-FIXES-REPORT.md` and `E2E-TEST-REPORT.md`.
- **Method:** live API/function/DB tests on isolated `uni-sim-*` test accounts + read-only SQL reconciliation of the whole database, same invariant definitions as E-FIN. Full step log: `sim-log.jsonl` in this directory; reconciliation snapshots: `baseline-users.json`, `baseline-campaigns.json`, `final-users.json`, `final-campaigns.json`.

## 0. Version anchors

| Anchor | Audit start (~06:30 UTC) | Audit end (~06:46 UTC) |
|---|---|---|
| Live bundle | `index-BaEeOZYw.js`, md5 `f43608d709526f8394cb98dda65e6002` | identical |
| Git HEAD | `3ce059f` | `3ce059f` |
| Live `accounting_request_payout` | E1 fix present (`amount := round(p_amount,2)`), FIN-01 fix present (`sum(pay.amount)`, `QA-SQL FIX` comment) | unchanged |
| Live `accounting_review_final` / `accounting_clip` | FIN-02 guard clause present in both (`(campaign_id=… OR campaign_id IS NULL)`) | unchanged |

## 1. Verdict

**The ledger still reconciles exactly after the fix batch's data corrections: 89 users, accepted earnings $7,367.35 = wallet total $7,367.35, total drift $0.00. All 109 campaigns: stored `spent_budget` = accepted spend (drift $0.00 on every campaign). Payout-vs-wallet cross-check: 0 mismatches.**

**All assigned re-verifications hold:** E1 (payout honors requested amount), B-BE-01 (screenshots enforced server-side), B-BE-06 (harvishreddy4 $500.00), B-BE-07 (spent drift $0.00), FIN-01 (global payouts work). **FIN-02 is still open** — re-proven live on a fresh user.

**One NEW HIGH bug (UNI-BIZ-01): a partial campaign payout strands the remainder permanently** — the paid-payout existence check and the global-eligibility exclusion together leave the leftover balance with no withdrawal path. Proven live: $90.00 stranded. See §7. This is the financial headline of this audit: the ledger is exact, but the *payout* side now has a reachable state in which owed money cannot be paid out through any product flow.

## 2. Full ledger reconciliation (read-only, whole DB)

Invariant (same as E-FIN / `campaign_accepted_spend`): per (user, campaign), accepted = `final_earnings` if the final is `approved`/`paid`, else 0 if the final is `rejected`, else the sum of `approved`/`paid` clip earnings. Wallet must equal pending + locked + paid.

| Snapshot | Users | Total accepted | Total wallet | Total drift | Drifting users |
|---|---|---|---|---|---|
| Baseline (~06:30 UTC) | 70 | $6,823.50 | $6,823.50 | **$0.00** | 0 |
| Final (~06:46 UTC) | 89 | $7,367.35 | $7,367.35 | **$0.00** | 0 |

- The $543.85 growth between snapshots is other parallel QA agents' test earnings (counts moved: profiles 70→89, campaigns 89→109, submissions 145→191, payouts 24→33). All findings are row-anchored, not count-anchored.
- **Per-campaign:** 109 campaigns, stored drift $0.00 on every campaign. The two real campaigns remain over budget on true accepted spend (historical, display accurate): cs2 $1,416.67 vs $500 budget (+$916.67), Hh $2,620.73 vs $1,000 (+$1,620.73).
- **Payout-vs-wallet cross-check: 0 mismatches** — for every user, open (pending/approved) payouts sum to `locked_earnings` and paid payouts sum to `paid_balance`.
- **Sim users (individually $0.00 drift):**

| User | Accepted | Pending | Locked | Paid | Wallet total | Drift |
|---|---|---|---|---|---|---|
| uni-sim-high | $151.85 | $90.00 | $0.00 | $61.85 | $151.85 | $0.00 |
| uni-sim-low | $14.00 | $4.00 | $0.00 | $10.00 | $14.00 | $0.00 |
| uni-sim-min | $36.00 | $26.00 | $0.00 | $10.00 | $36.00 | $0.00 |
| uni-sim-fin02 | $80.00 | $70.00 | $0.00 | $10.00 | $80.00 | $0.00 |
| uni-sim-rej | $0.00 | $0.00 | $0.00 | $0.00 | $0.00 | $0.00 |
| uni-sim-admin / uni-sim-finops | $0.00 | $0.00 | $0.00 | $0.00 | $0.00 | $0.00 |

- **Sim campaigns (stored = accepted, drift $0.00):** HIGH $100.00/$1,000 active; LOW $50.00/$50 completed; ROUND $51.85/$100 active; END $0.00/$100 completed; FIN02 $20.00/$100 active; FIN02B $60.00/$100 completed (latched — see §7, UNI-BIZ-03).

## 3. Re-verification of assigned prior findings

### 3.1 E1 — payout honors requested amount — HOLDS FIXED

| Test | Expected | Actual |
|---|---|---|
| Request $10 of $100 final (high/HIGH, payout `66975c95…`) | 200, payout $10.00 | **200, $10.00**; wallet pending −$10 / locked +$10 |
| Request $51.85 of $51.85 final (high/ROUND, `7f650b0d…`) | 200, payout $51.85 | **200, $51.85** |
| Request $30 with $26 available (min/LOW) | 409 "Insufficient available balance" | 409 — but message is "A payout already exists…" (existence check fires first; see §7) |
| Request $0.01 / $5 (below minimum) | 409 "Minimum payout is $10" | **409, exact message** (low/LOW $5 probe) |
| Request $10 with $0 eligible globally (high, after both campaign payouts paid) | 409 Insufficient (global) | **409 "Insufficient approved analytics earnings for global payout"** |
| Walk $10 payout approve → paid → paid again | paid once, 2nd `already_processed` | approve 200; 2nd approve 409; paid 200; 2nd paid 200 `already_processed:true`; wallet/final unchanged |

### 3.2 B-BE-01 — demographics screenshots enforced server-side — HOLDS FIXED

| Test | Expected | Actual |
|---|---|---|
| Insert final **without** screenshots (high/HIGH) | rejected | **HTTP 400** `"Final submission requires both a demographics screenshot and an account analytics screenshot"` (trigger `trg_final_screenshots_required`, fires on INSERT) |
| Insert final **with** both screenshots | 201 | **201** (all 7 sim finals) |
| Review-final approve path | also enforces (defense in depth) | live code contains the check (`f.demographics_screenshot IS NULL OR f.account_analytics_screenshot IS NULL` → raise); unreachable via normal paths because the insert trigger already blocks — noted, not a gap |

### 3.3 B-BE-06 — harvishreddy4 wallet — HOLDS FIXED

- Baseline and final: `harvishreddy4@gmail.com` pending **$500.00**, locked $0.00, paid $0.00; accepted $500.00; drift **$0.00**. The $1,006.07 over-credit from the enterprise audit has not returned.

### 3.4 B-BE-07 — stored `spent_budget` — HOLDS FIXED

- Stored drift $0.00 on **all 109 campaigns** at both snapshots (baseline 89, final 109). `trg_sync_campaign_spent` / `trg_sync_campaign_spent_final` live and enabled. Hh $2,620.73 and cs2 $1,416.67 unchanged (true accepted spend, still over budget — historical state, display accurate).

### 3.5 FIN-01 — global payouts work — HOLDS FIXED

- fin02 creator: approved final $20.00 (FIN02 campaign) → global request $10 → **200, payout `9ef18911…` $10.00** → approve 200 → paid 200. Wallet: pending $20 → $10 locked → paid $10.00, pending $10.00. Global $9,999-equivalent covered by the $0-eligible probe (§3.1): 409 with the correct specific message.

### 3.6 FIN-02 — paid global payout blocks future finals and reversals — STILL OPEN (re-proven on a fresh user)

Reproduction (live, test user `uni-sim-fin02@example.com` `8ce361ce…`):
1. Paid global payout `9ef18911…`, $10, `campaign_id IS NULL`, status `paid`.
2. Second campaign FIN02B: clip `340d7b90…` approved $20; final `f48f0f73…` submitted ($20 baseline) → admin `review-final-submission` approve → **409 "Cannot reconcile analytics while payout is processing or paid"**. Final stays `submitted` forever.
3. Admin `reject-submission` on the approved FIN02B clip → **409 "Cannot reverse clips with a processing or paid payout"**. Clip stays approved, earnings unreversible.
4. Campaign payout request on FIN02 → **409 "Previous global payout needs campaign reconciliation before requesting a campaign payout"**.
5. **No reconciliation mechanism exists:** repo-wide search for "reconcil" finds the string only in error messages (`accounting-handler.ts` SAFE_RPC_MESSAGES) — no function, no UI, no admin flow can clear the state. The fin02 test user is now bricked across all future campaigns ($70.00 pending: $10 FIN02 remainder + $60 FIN02B clips, final unreviewable) — left as evidence.
6. Live code (both old and new): `accounting_review_final` and the `accounting_clip` reject path both guard with `status IN ('pending','approved','paid') AND (campaign_id=<this campaign> OR campaign_id IS NULL)` — a paid global payout matches every campaign.

## 4. Rate application (sim campaigns)

| Campaign | Rate | Clip | Views | Expected | Actual |
|---|---|---|---|---|---|
| HIGH ($5/1k, cap $50) | $5.00 | H1 | 3,700,000 (real fetch) | $50.00 (cap) | $50.00 |
| HIGH | $5.00 | H2 | 20,000 | $50.00 (cap) | $50.00 |
| LOW ($2/1k, cap $10) | $2.00 | L1 | 5,000 | $10.00 (cap) | $10.00 |
| LOW | $2.00 | L2 | 2,000 | $4.00 | $4.00 |
| LOW | $2.00 | M1 | 500 (< min) | $0.00 | $0.00 |
| LOW | $2.00 | M2/M3/M4 | 25,000 | $10.00 each | $10.00 each |
| LOW | $2.00 | M5 | 25,000 | $6.00 (budget remainder) | $6.00 |
| ROUND ($1.50/1k) | $1.50 | R1 | 1,234 | $1.85 (1.851 rounded) | **$1.85** |
| ROUND | $1.50 | R2 | 1,000 → refresh 5,300,000 | $1.50 → $50.00 (cap) | $1.50 → **$50.00** |
| FIN02 ($2/1k, cap $20) | $2.00 | fin02 clip | 10,000 | $20.00 | $20.00 |
| FIN02B ($2/1k → $4/1k edited) | $4.00 | fin02b clip 2 | 10,000 | $40.00 (new rate) | **$40.00** |
| FIN02B | $4.00 | rej clip | 10,000 | $40.00 | $40.00 |

Final-review baseline cap verified 4×: HIGH baseline $100 → earnings $100 capped; MIN $36 → $36 capped; ROUND $51.85 → $51.85 capped; LOW $14 → $14 not capped. All exact.

## 5. Payout state transitions, idempotency, reversal

### 5.1 Payout walks (5 paid in sim: `66975c95…` $10, `7f650b0d…` $51.85, `abd90701…` $10, `98dc9c8b…` $10, `9ef18911…` $10 global)

Each walk verified wallet + final + payout rows at every step; amounts moved pending→locked→paid exactly once:
- Request → pending −amount, locked +amount, payout `pending`, `reserved_amount` = amount. ✓ (×6 incl. rejected)
- Approve → 200 `approved`, wallet unchanged. Second approve → 409, unchanged. ✓
- Paid → 200 `paid`, locked −amount, paid +amount, final → `paid`, `processed_at` set. Second paid → 200 `already_processed:true`, wallet/final/payout unchanged, no duplicate notification or admin log. ✓
- Second request while one is pending → 409. ✓
- Re-request after paid → 409 (correct for same money; **wrong for remainder** — see §7).

### 5.2 Reject path (rej creator, FIN02B $10 of $40, payout `c9c05a74…`)

- Reject → 200 `rejected`; locked −$10; pending −$30 (unrequested remainder forfeited by design); approved clip → `rejected` $0; final → `rejected` $0; campaign spent $100 → $60; `campaign_disqualifications` row created. Second reject → 200 `already_processed:true`, wallet unchanged. Re-request → 409 "You are disqualified from this campaign". ✓
- Notification `payout_rejected` written (B-BE-10 holds); admin log `process_payout_reject` written (A2 holds).

### 5.3 Reject & reverse (approved clip R3, $3.00)

- Reject approved clip → wallet pending −$3.00 exactly, clip `rejected` $0, campaign spent recomputed. ✓

### 5.4 Idempotency + atomicity

| Repeated call | Result | Double-credit? |
|---|---|---|
| `calculate-earnings` approve H2 (×2) | 2nd 409 "Only pending clips can be approved", wallet unchanged | No |
| `process-payout` approve (×2) | 2nd 409 already-processed | No |
| `process-payout` paid (×2, five payouts) | 2nd 200 `already_processed:true` | No |
| `process-payout` reject (×2) | 2nd 200 `already_processed:true` | No |
| `request-payout` concurrent ×3, clean campaign (rej/FIN02B) | **exactly 1 payout row**, 2× 409 | No |
| `request-payout` concurrent ×3 after paid payout (high/HIGH) | 3× 409 (confounded by paid-block; clean test above is the valid one) | No |
| `refresh-views` on approved R2 | earnings $1.50 → $50.00 once, no further movement on re-read | No |
| Duplicate clip insert (same creator+campaign+URL) | 409, no second row | No |

### 5.5 Failed-payout recovery + no payment method

- Mark-paid twice: safe no-op (§5.1). ✓
- Payout request with invalid destination: covered by prior audits (400 Zod / 409 "Invalid payout destination"); not re-run here — the edge-layer validation is unchanged by this fix batch. Note the UI falls back to `profile.email` when no payout email is set (by design per E-FIN).

## 6. Earnings manipulation — negative tests (spot re-checks)

| # | Attempt | Expected | Actual |
|---|---|---|---|
| M1 | Banned creator payout request | 403 | **403 "This account is banned"** ✓ |
| M2 | Banned creator clip insert | blocked | **201 — NOT blocked (UNI-BIZ-02)** ✗ |
| M3 | Cross-user wallet read (low reads high) | `[]` | **200 `[]`** ✓ |
| M4 | Creator approves own clip | 403 | covered by prior audits (not re-run; RPC is service-role-only + `accounting_reviewer` check, unchanged) |
| M5 | Over-balance request masked by existence check | 409 Insufficient | 409, wrong message (see §7) |

## 7. New bugs found (financial)

### UNI-BIZ-01 — HIGH — Partial campaign payout strands the remainder permanently

- **Reproduction:** (1) final `fbd7879d…` approved $100.00 (high/HIGH). (2) Campaign payout $10 → paid (`66975c95…`). (3) Campaign payout $90 → **409 "A payout already exists for this campaign or overlaps an active global request"**. (4) Global payout $10 → **409 "Insufficient approved analytics earnings for global payout"**. Wallet high: pending **$90.00**, locked $0.00, paid $61.85 — the $90 is owed, recorded, and unpayable.
- **Root cause:** `accounting_request_payout` existence check blocks any further campaign payout once one is `paid` for that campaign; the global branch's eligibility query excludes every campaign with a payout in pending/approved/paid. E1 (partial amounts allowed) and B-BE-11 (paid blocks second payout) contradict each other, and no code path reconciles them.
- **Impact:** any partial campaign payout strands the remainder; MIN creator is in the same state ($26.00 of a $36 final after a $10 payout). In production this is creator money the business owes but cannot disburse. The enterprise audit's "Re-request after paid → 409 ✓" verdict needs correcting: it is correct only for re-requesting the same money.
- **Fix direction:** allow additional campaign payouts while `sum(paid/pending campaign payouts) < final_earnings`, or include the un-withdrawn remainder in global eligibility. Either change must keep the double-payment guards (the existence check's legitimate job).
- **Second-order effect:** the over-balance check is unreachable after a paid payout — a $30 request against $26 remaining returns the existence error instead of "Insufficient available balance", which will confuse finance operators.

### UNI-BIZ-03 — LOW — Campaign completion latches on transient spend

- **Reproduction:** FIN02B spent hit exactly $100.00 (budget) on the rej creator's $40 approval → status `completed`. The payout was then rejected, reversing $40 → spent $60.00, but status **stayed `completed`** (code: `ELSE status` keeps the flip one-way).
- **Impact:** a campaign that transiently hits budget can never reopen even when a reversal frees budget; remaining approved earnings in it ($60.00 for fin02) sit behind a completed campaign. Low on its own; interacts with FIN-02 in this sim (fin02's FIN02B earnings are doubly stuck).
- **Evidence:** campaign `a5eb7dc3…` status completed, spent $60.00, budget $100.00.

### FIN-02 — HIGH (pre-existing, re-confirmed) — see §3.6

- No reconciliation mechanism exists anywhere in the repo or product (grep: only error strings). Every creator who takes a global payout is permanently bricked for future finals/reversals/campaign payouts.

## 8. Audit trails (A2 re-verified)

- `admin_logs` for the two test admins: **36 rows** — `approve_submission` ×16, `reject_submission` ×3, `review_final_approve` ×6, `process_payout_approve` ×5, `process_payout_paid` ×5, `process_payout_reject` ×1. Money actions performed: 19 clip reviews + 6 final reviews + 6 payout processes = 31 distinct actions producing 36 rows (each payout process writes approve+paid, i.e. 2 rows per paid payout) — **every money action logged exactly once per step; zero unlogged money actions; zero duplicate logs on idempotent repeats.**
- Notifications: `submission_approved` ×16, `submission_rejected` ×5, `final_submission_approved` ×5, `payout_requested` ×6, `payout_approve` ×5, `payout_paid` ×5, `payout_rejected` ×1 (B-BE-05 holds; B-BE-10 holds).
- Refresh and threshold actions are not logged (by design, system actions).

## 9. Confirmed vs suspected vs blocked

- **Confirmed:** ledger $0.00 drift (89 users / 109 campaigns); E1, B-BE-01, B-BE-06, B-BE-07, FIN-01 hold fixed; FIN-02 still open (fresh-user repro); UNI-BIZ-01 (stranded $90.00); rounding $1.851→$1.85; budget cap + auto-complete exact; refresh delta exact; idempotency under concurrency (clean 1/3); reject path exact incl. forfeit-by-design; audit trail complete.
- **Suspected:** none — every financial claim above is row-anchored.
- **Blocked / not attempted:** `complete_expired_campaigns()` (no invoker; deliberately not run globally — B-BE-02 still open); global `update-all-views` (deliberately not run); direct RPC manipulation probes M4 (covered by prior audits, code unchanged); payout-destination validation re-run (unchanged code path); live browser payout flows (no browser control in this subagent; API-level flows verified instead).

## 10. Test-data inventory (LEFT IN PLACE — do not delete without authorization)

- **Users (7):** uni-sim-admin `2f0a1718…`, uni-sim-finops `ba978419…`, uni-sim-high `53265ffb…`, uni-sim-low `66be1647…`, uni-sim-min `33038a74…`, uni-sim-fin02 `8ce361ce…`, uni-sim-rej `5f8305e4…`.
- **Campaigns (6):** UNICORN-SIM-HIGH `d3d0d3b2…`, LOW `6bf62852…`, ROUND `4bc580d6…`, END `4a725f5e…`, FIN02 `7a7c5fd3…`, FIN02B `a5eb7dc3…`.
- **Submissions (19), finals (7), payouts (6):** full IDs in `D-BUSINESS-WORKFLOW.md` §10 and `sim-inventory.json`.
- **Payouts:** `66975c95…` $10 paid (high/HIGH); `7f650b0d…` $51.85 paid (high/ROUND); `abd90701…` $10 paid (low/LOW); `98dc9c8b…` $10 paid (min/LOW); `9ef18911…` $10 paid (fin02 global — FIN-02 evidence); `c9c05a74…` $10 rejected (rej/FIN02B).
- **Known stranded/bricked test state (evidence):** high $90.00 stranded (UNI-BIZ-01); min $26.00 same-cause; fin02 $70.00 pending with final `f48f0f73…` stuck `submitted` (FIN-02).
- No test payout was ever sent to a real payment rail. No real user's data was modified.
