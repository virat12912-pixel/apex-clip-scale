# Enterprise QA — Financial Integrity (E-FINANCIAL-INTEGRITY)

- **Workstream:** FINANCIAL INTEGRITY — deep reconciliation (audit only; no code fixed, nothing deployed, no production data modified, no real payouts triggered, no global `update-all-views` run)
- **Date:** 2026-12-03 IST (run ~11:07–11:35 IST / 05:37–06:05 UTC)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- **Repo:** ~/workspace/apex-site-fix
- **Prior work read first (not redone):** `QA-AUDIT-REPORT.md` §5/§8, `QA-BACKEND-DB.md`, `E2E-TEST-REPORT.md`, `QA-EDGE-CASES.md` (E1)
- **Method:** live API/DB tests with isolated test accounts + read-only SQL reconciliation of the whole database. All money writes are on test rows only. Ramon's account was not used.

## 0. Version anchors — a live DB migration landed mid-audit

This matters for every verdict below: **the backend changed underneath this audit**. The frontend did not move; the database functions did.

| Anchor | Audit start (~05:37 UTC) | Audit end (~06:05 UTC) |
|---|---|---|
| Live bundle | `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e` | same, md5 unchanged |
| Git HEAD (repo) | `3ce059f` | `3ce059f` (unchanged) |
| Live `accounting_request_payout` | OLD body: `amount := f.final_earnings`, `rejected` in the existence check, ambiguous `sum(amount)` | NEW body (migration `20261203110000_qa_backend_sql_fixes.sql`): `amount := round(p_amount,2)`, `rejected` removed from the check, `sum(pay.amount)` qualified, `payout_requested` notification |
| Live `accounting_process_payout` | OLD: notification type `payout_reject` | NEW: `payout_rejected` |
| Live triggers/functions | no `trg_sync_campaign_spent`, no `guard_final_screenshots_required`, no `complete_expired_campaigns` | all three present live (same migration) |

**Consequence — read the re-verifications as a timeline, not a single verdict:**

- **Phases 1–3 (05:37–05:57 UTC) ran against the OLD code.** E1 reproduced exactly as reported, and the global-payout path was found 100% broken (FIN-01).
- **The migration was applied live between ~05:57 and ~06:05 UTC** (after my last phase-3 call, before my re-read of the live function definitions). The repo file `supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql` is untracked in git (`??`) — it was written by the parallel fix agent and applied live from the Management API SQL endpoint.
- **Phase 4 (06:01–06:05 UTC) re-ran E1 / FIN-01 / B-BE-11 / B-BE-10 against the NEW code.** All pass now.
- The B-BE-06 wallet correction ($1,506.07 → $500.00) and the B-BE-07 `spent_budget` recompute also landed during the window (first reconciliation 05:37 UTC showed the old figures; final reconciliation ~06:05 UTC shows them corrected).

## 1. Verdict

**The ledger reconciles exactly at audit end: 59 users, accepted earnings $6,823.50 = wallet total $6,823.50, total drift $0.00. All 69 campaigns: stored `spent_budget` = accepted spend (drift $0.00 on every campaign). Payout rows vs wallet: 0 mismatches (open payouts = locked, paid payouts = paid balance, for every user).**

**All three assigned re-verifications end FIXED:** E1 (payout amount honored), B-BE-06 (harvishreddy4 wallet corrected), B-BE-07 (stored spent corrected on all campaigns). But E1 was still demonstrably open at 05:44 UTC — the fix arrived mid-audit, not before it.

**One NEW HIGH bug found live and still open: FIN-02 — a paid GLOBAL payout permanently blocks all future final reviews and clip reversals for that user.** The guard clause `status IN ('pending','approved','paid') AND (campaign_id = <this campaign> OR campaign_id IS NULL)` treats a paid global payout (`campaign_id IS NULL`) as blocking every campaign. This was latent while global payouts were broken (FIN-01); now that FIN-01 is fixed and global payouts work, the first real global payout will brick that user's future finals. Details in §7.

**Everything else tested holds:** rate math (exact to the cent, incl. caps and partial budget cap), payout walk (pending→locked→paid exactly once), payout reject + disqualification, reject-and-reverse incl. reverse-after-final, idempotency under sequential and concurrent repeats (no double-credit anywhere), and all six earnings-manipulation probes (all rejected).

## 2. Bug list

| ID | Severity | Title | Status at audit end |
|---|---|---|---|
| E1 | HIGH | Campaign payout ignores the requested amount (`amount := f.final_earnings`) | **FIXED mid-audit** (live migration; re-verified §3.1). Was still open at 05:44 UTC: $0.01 → $100.00 payout, $50 → $100.00 payout |
| FIN-01 (NEW) | HIGH | **Every global payout fails** — PL/pgSQL error 42702, ambiguous `sum(amount)` in `accounting_request_payout` (variable `amount` vs `payouts.amount`); surfaced as generic "Accounting operation failed" | **FIXED mid-audit** (live migration qualifies it as `sum(pay.amount)`; the live function even carries a `QA-SQL FIX` comment crediting this latent bug; re-verified §3.2). Was 100% broken 05:44–05:57 UTC across 6 attempts |
| FIN-02 (NEW) | HIGH | **A paid global payout permanently blocks all future final reviews and clip reversals for that user** — the `Cannot reconcile analytics…` / `Cannot reverse clips…` guards match any paid payout with `campaign_id IS NULL` regardless of campaign | **STILL OPEN** (§7). Pre-existing since the original `20261108020000_atomic_accounting.sql` migration; both the old and the new live code contain the clause |
| B-BE-06 | MEDIUM | harvishreddy4 wallet over-credited $1,006.07 | **FIXED mid-audit** (§3.3): pending $1,506.07 → $500.00, drift $0.00 |
| B-BE-07 | MEDIUM | Stored `spent_budget` stale on 3 of 6 real campaigns | **FIXED mid-audit** (§3.4): stored drift $0.00 on all 69 campaigns; `trg_sync_campaign_spent` now live |
| B-BE-11 | LOW/MEDIUM | Rejected payout can never be re-requested | **FIXED mid-audit** (§3.5): re-request after reject → 409 "You are disqualified from this campaign" (campaign) / 200 (global) |
| B-BE-10 | LOW | Notification type mismatch (`payout_reject` vs `payout_rejected`) | **FIXED mid-audit** (§3.5): reject now writes `payout_rejected` |
| FIN-03 (NEW) | LOW | One concurrent `refresh-views` call returned HTTP 502 (1 of 4 concurrent calls; no money impact) | Still open (transient; reliability note, §6) |
| — | Info | B-BE-11 mechanism correction: the live `payouts_one_campaign` index covers `pending/approved/paid` only — it never included `rejected`. The block was the RPC existence check alone (the migration header claims both included it; the index half of that claim is wrong) | Correction to the record (§3.5) |
| — | Info | E2E step 19 ("global $10 minimum enforced" via a $5 request → 409) was confounded: the 409 was the FIN-01 42702 error, not the minimum check — the minimum check was unreachable until the FIN-01 fix. Re-tested properly in phase 4: global $5 → 409 "Minimum payout is $10" (§3.2) | Resolved by re-test |
| — | Info (not a bug) | Real campaigns cs2 and Hh remain over budget on TRUE accepted spend: cs2 $1,416.67 vs $500 budget (+$916.67), Hh $2,620.73 vs $1,000 (+$1,620.73). Historical overspend; the display is now accurate, not stale | Known historical state |

## 3. Re-verification of assigned prior findings

### 3.1 E1 — payout amount ignored — FIXED (mid-audit; was still open at 05:44 UTC)

Live code at audit start still had `amount := f.final_earnings;` (read from `pg_get_functiondef`). Live reproduction on campaign ENT-FIN PAY1 (final $100.00):

| Test | Expected if fixed | Actual (OLD code, 05:44 UTC) |
|---|---|---|
| Request $0.01, campaign PAY1 | 409 "Minimum payout is $10" | **200 — payout `8b09fbf6…` amount $100.00**, wallet pending $260 → $160, locked $0 → $100 |
| Request $50, campaign RATE (final $100.00) | 200 payout $50.00 | **200 — payout `acb34df3…` amount $100.00** |

Re-test against the NEW live code (phase 4, campaign ENT-FIN E1B, final $50.00, 06:01 UTC):

| Test | Expected | Actual (NEW code) |
|---|---|---|
| Request $0.01 | 409 "Minimum payout is $10" | **409 "Minimum payout is $10"** ✓ |
| Request $60 (> final $50) | 409 "Insufficient available balance" | **409 "Insufficient available balance"** ✓ |
| Request $10 (partial) | 200 payout $10.00 | **200 — payout `5b569858…` amount $10** ✓, wallet pending −$10 / locked +$10 |
| Walk $10 payout approve → paid → paid again | paid once, 2nd `already_processed` | **200 approved, 200 paid, 2nd paid `already_processed:true`, wallet unchanged** ✓ |
| Re-request after paid | 409 | **409** ✓ |

**Status: FIXED live.** The pending migration's E1 fix (`amount := round(p_amount,2)`, capped by `final_earnings`) is applied and behaves exactly as written.

### 3.2 FIN-01 (new) — global payouts 100% broken — FIXED (mid-audit)

Found in phases 2–3 (OLD code). Six global requests, all 409 generic "Accounting operation failed": $10 (×2), $9,999, $10.01, $5 (below-minimum — the minimum message never appeared, proving the minimum check was unreachable). Direct SQL call to `accounting_request_payout(..., NULL)` surfaced the real error (test data only, no write — the call failed before any write):

> `ERROR: 42702: column reference "amount" is ambiguous — It could refer to either a PL/pgSQL variable or a table column. QUERY: SELECT coalesce(eligible,0)-coalesce(sum(amount),0) FROM public.payouts WHERE user_id=p_user AND campaign_id IS NULL AND status='paid'`

Root cause: the function declares a variable named `amount` and the query uses unqualified `sum(amount)` on `payouts`. Present in the repo since the original migration `20261108020000_atomic_accounting.sql:231` — the global path had never been live-tested (the E2E test's only global attempt was the below-minimum $5, which died at the same line). The other three accounting functions use `sum(earnings)` with no variable named `earnings` — no ambiguity there (checked live).

Re-test against the NEW live code (the live function now qualifies it as `sum(pay.amount)` with a `QA-SQL FIX` comment): global $10 → **200, payout `b6c6aca1…` $10.00**, approve → paid works, PAY3 final stays `approved`. Global $9,999 → **409 "Insufficient approved analytics earnings for global payout"** (correct specific message). Global $5 → **409 "Minimum payout is $10"** (minimum check now reachable). **Status: FIXED live.**

### 3.3 B-BE-06 — harvishreddy4 over-credit $1,006.07 — FIXED (mid-audit)

- First reconciliation (05:37 UTC, read-only SQL, whole DB): `harvishreddy4@gmail.com` (`6c17f717…`) pending **$1,506.07** vs accepted **$500.00** — drift **+$1,006.07**, the only drifting user of 43. Total accepted $6,294.50 vs wallet $7,300.57.
- Final reconciliation (~06:05 UTC): pending **$500.00**, accepted $500.00, **drift $0.00**. Whole-DB drift $0.00 across 59 users. **Status: FIXED live** (corrected during the audit window by the parallel fix work; this audit made no writes to real users).

### 3.4 B-BE-07 — stored `spent_budget` stale on 3 of 6 real campaigns — FIXED (mid-audit)

- First reconciliation (05:37 UTC): She Viral stored $642.51 vs accepted $750.00 (−$107.49); cs2 $500.00 vs $1,416.67 (−$916.67); Clip Gen $701.91 vs $600.00 (+$101.91). Hh/Wrizz/Eclipse matched.
- Final reconciliation: **stored drift $0.00 on all 69 campaigns** — She Viral $750.00, cs2 $1,416.67, Clip Gen $600.00, Hh $2,620.73, Wrizz $500.00, Eclipse $111.10. `trg_sync_campaign_spent` / `trg_sync_campaign_spent_final` are now live. **Status: FIXED live.**

### 3.5 B-BE-11 + B-BE-10 — re-request after reject; notification type — FIXED (mid-audit)

- OLD code (phase 2): re-request after rejected campaign payout → 409 "A payout already exists…"; re-request after paid → 409; reject notification written as `payout_reject`.
- NEW code (phase 4, fresh clipper `ent-fin-creator2-…`, campaign ENT-FIN E1D, final $20): request $10 → reject → wallet pending $20 → $0 (entitlement $20, amount $10: locked −$10, pending −(20−10) = −$10), clips + final reversed to $0, spent $20 → $0, disqualification row created. **Re-request → 409 "You are disqualified from this campaign"** — the rejected payout itself no longer blocks; the by-design disqualification is now the (specific, correct) blocker. Reject notification now type **`payout_rejected`** (count 0 → 1; old `payout_reject` stays 0). **Status: both FIXED live.**
- Global half: rejected global payout is fully re-requestable — request $10 → reject (money returns: pending back) → re-request → **200** → reject again to restore. **FIXED live.**

## 4. Full ledger reconciliation (read-only, whole DB)

Invariant (same definition as `campaign_accepted_spend`): per (user, campaign), accepted = `final_earnings` if the final is `approved`/`paid`, else 0 if the final is `rejected`, else the sum of `approved`/`paid` clip earnings. Wallet must equal pending + locked + paid.

- **Final state (~06:05 UTC): 59 users, total accepted $6,823.50, total wallet $6,823.50, total drift $0.00. Zero users drift.** (First run at 05:37 UTC: 43 users, drift $1,006.07 — solely harvishreddy4, since fixed. User/campaign counts moved during the window because parallel QA agents created and cleaned up their own test data; drift was $0.00 at both the first and final measurements apart from the harvishreddy4 correction.)
- **Campaigns: 69, stored drift $0.00 on every campaign.** Two real campaigns remain over budget on true accepted spend (historical, display now accurate): cs2 $1,416.67 vs $500, Hh $2,620.73 vs $1,000.
- **Payout-vs-wallet cross-check: 0 mismatches** — for every user, open (pending/approved) payouts sum to `locked_earnings` and paid payouts sum to `paid_balance`.
- **Test clipper reconciliation:** `ent-fin-creator-…` accepted $340.00 = wallet $340.00 (pending $120.00 + locked $0.00 + paid $220.00); `ent-fin-creator2-…` $0.00 = $0.00.
- Edge case noted: `campaign_accepted_spend` only counts creators who have submissions in a campaign; three QA-BE finals with $0.00 and no submissions exist (no money impact).

## 5. Rate application (test campaign ENT-FIN RATE: $2.00/1,000 views, min_views 1,000, max $50/post, budget $100)

| Clip | Views | Expected earnings | Actual | Verdict |
|---|---|---|---|---|
| R1 | 10,000 | 10,000/1000 × $2 = $20.00 | $20.00 approved | ✓ |
| R2 | 30,000 | raw $60 → capped $50.00 | $50.00 approved | ✓ |
| R3 | 500 (< min_views) | $0.00 | $0.00 approved | ✓ |
| R4 | 25,000 | raw $50, remaining budget $30 → partial $30.00 | $30.00 approved | ✓ |
| Campaign after R4 | spent $100.00 = budget → auto-completed | status `completed`, `spent_budget` $100.00 | ✓ | |
| Final review (verified 65,500 → raw $131) | capped to baseline $100 | `baseline: 100, earnings: 100, capped_to_baseline: true` | ✓ | |
| Wallet after RATE approves | pending $100.00 | pending $100.00 | ✓ | |

Other campaigns: PAY1 2 × $50 = $100 final; PAY2 $20; PAY3 $20; REV 2 × $10; E1B $50; E1D $20. All exact.

## 6. Payout status transitions, idempotency, reversal, recovery

### 6.1 Payout walk (PAY1 $100 payout `8b09fbf6…`, created by the $0.01 E1 request; RATE $100 payout `acb34df3…`; E1B $10 payout `5b569858…`; global $10 payout `b6c6aca1…`)

Each walk verified the wallet + final + payout rows at every step; amounts moved pending→locked→paid exactly once:

- Request → wallet pending −amount, locked +amount, payout `pending`, `reserved_amount` = amount. ✓ (×4 payouts)
- Approve → 200 `approved`, wallet unchanged. Second approve → 409 "Payout has already been processed…", wallet unchanged. ✓
- Paid → 200 `paid`, locked −amount, paid +amount, pending unchanged, final → `paid`, `processed_at` set. Second paid → 200 `already_processed:true`, wallet/final/payout unchanged, no duplicate notification or admin log. ✓ (verified on all four payouts)
- Second request while one is pending → 409 (sequential and 3× concurrent: exactly one payout row, all others 409). ✓
- Re-request after paid → 409. ✓

### 6.2 Reject path (PAY2 $20 payout `78f8ac32…`, E1D $10 payout `0295747c…`)

- Reject → 200 `rejected`; locked −amount; pending −(entitlement − amount) (the unrequested remainder is forfeited by design); approved clips → `rejected` $0; final → `rejected` $0; campaign spent recomputed ($20 → $0); `campaign_disqualifications` row created. Second reject → 200 `already_processed:true`, wallet unchanged. Re-request → 409 (old code: "already exists"; new code: "You are disqualified…"). ✓

### 6.3 Reject & Reverse (REV campaign, clips V1/V2 $10 each)

- Reject approved clip V1 → wallet pending −$10.00 exactly, clip `rejected` $0, campaign spent $20 → $10. Second reject → 409 "Clip already reviewed", wallet unchanged. ✓
- Final approved on REV (baseline $10 from V2 only), then reject V2 → wallet pending −$10.00, final back to `under_review` $0, spent $10 → $0. Second reject → 409, unchanged. ✓ (H-16 re-base path works exactly.)
- Note: `accounting_clip` refuses to reverse a `paid` clip ("Paid clips cannot be reversed") — **there is no reversal path for a PAID payout** (by design; the money is out). If a paid payout ever needs clawing back, it is a manual/DB operation, not a product flow. Recorded as a gap per the task (design limitation, not a live bug).

### 6.4 Idempotency + atomicity (sequential + concurrent, 3× each where stated)

| Repeated call | 2nd/3rd-call response | Double-credit? |
|---|---|---|
| `calculate-earnings` approve R1 (×3) | 409 "Only pending clips can be approved", wallet unchanged | No |
| `review-final-submission` approve PAY1 final (paid) | 409 "Analytics already reviewed" | No |
| `reject-submission` V1, V2 (×2 each) | 409 "Clip already reviewed", wallet unchanged | No |
| `process-payout` approve (×2, three payouts) | 409 already-processed, wallet unchanged | No |
| `process-payout` paid (×2, four payouts) | 200 `already_processed:true`, wallet unchanged | No |
| `process-payout` reject (×2, two payouts) | 200 `already_processed:true`, wallet unchanged | No |
| `request-payout` concurrent ×3 while pending | 1 payout row, 2–3× 409 | No |
| `refresh-views` on approved clip P1a: sequential ×3 + concurrent ×2 (retry) | all 200, earnings stays $50.00, wallet unchanged; views updated to the real 13,200,000 on first refresh | No |

Refresh timings: 116.9s, 23.9s, 27.3s sequential. One concurrent attempt returned **HTTP 502** on one of two calls (the other 200; retry of the pair: both 200; no money impact) — FIN-03, LOW. No money function was found lacking an idempotency guard: every repeat resolves to a 409 or an `already_processed` no-op with zero wallet movement.

### 6.5 Failed-payout recovery + no payment method

- Mark-paid twice: covered in §6.1 — second call is a safe no-op, wallet paid exactly once. ✓
- Payout request with `payout_email` omitted → **400 "Invalid request fields"** (Zod, edge layer). Empty string → 400. Bad Solana address → **409 "Invalid payout destination"**. No payout is created that can never be paid. Note: the UI falls back to `profile.email` when no payout email is set, so a user with no payout email configured still gets a payout created against their login email — by design, not a hole.

## 7. NEW BUG — FIN-02 (HIGH, still open): paid global payout permanently blocks future finals and reversals

**Reproduction (live, test clipper 1):**
1. User has a paid global payout (`b6c6aca1…`, $10, `campaign_id IS NULL`, status `paid`).
2. Admin calls `review-final-submission` approve on a later final (E1C, `3746a868…`, submitted, $20 baseline) → **409 "Cannot reconcile analytics while payout is processing or paid"**. Final stays `submitted` forever — the user can never get another final approved.
3. Admin calls `reject-submission` on an approved clip (orphan E1B clip `7c297af7…`, $50) → **409 "Cannot reverse clips with a processing or paid payout"**. Clip stays approved, earnings unreversible.

**Root cause (live code, both old and new):** `accounting_review_final` and the `accounting_clip` reject path both guard with
`EXISTS(SELECT 1 FROM payouts WHERE user_id=… AND status IN ('pending','approved','paid') AND (campaign_id=<this campaign> OR campaign_id IS NULL))`.
A paid global payout matches `campaign_id IS NULL` for *every* campaign, so the guard never clears. The clause exists verbatim in the original migration `20261108020000_atomic_accounting.sql:129,365` and unchanged in the pending migration — the mid-audit fix did not touch it.

**Impact:** latent while global payouts were broken (FIN-01); now that they work, the first real global payout bricks that user's future finals and clip reversals. Every later campaign for that user becomes unpayable (no approved final → no campaign payout) and unreversible. **Fix direction:** scope both guards to the same campaign (drop the `OR campaign_id IS NULL` arm, or exclude `paid` global payouts from the match — the pending-payout protection is the legitimate part).

**Workaround for the test user:** none in-product. My test clipper 1 is now in this state (E1C final stuck `submitted`, orphan E1B clip unreversible) — left as-is as evidence; clipper 2 (no global payout) is unaffected.

## 8. Earnings manipulation — negative tests (as test clipper)

| # | Attempt | Expected | Actual | Verdict |
|---|---|---|---|---|
| M1 | Approve own pending clip via `calculate-earnings` | 403 | **403 "Forbidden"** | ✓ blocked |
| M2 | PATCH own submission `views: 999999999, earnings: 9999` | 0 rows, row unchanged | **200 `[]`, row still views 0 / earnings 0** | ✓ blocked (RLS) |
| M3 | PATCH own wallet `pending_balance: 999999` | 0 rows, wallet unchanged | **200 `[]`, wallet unchanged** | ✓ blocked (RLS) |
| M4 | PATCH own payout `amount: 9999` | blocked, amount unchanged | **200 `[]`, amount stays $100.00** | ✓ blocked (RLS) |
| M4b | PATCH own payout `status: paid` | blocked, status unchanged | **200 `[]`, status stays `pending`** | ✓ blocked (RLS) |
| M5 | Global request $9,999 > eligible | 409 "Insufficient approved analytics earnings" | **409 (old code: generic "Accounting operation failed" — FIN-01 masked it; new code: 409 "Insufficient approved analytics earnings for global payout")** | ✓ blocked (message now correct) |
| M5b | Campaign request $9,999 on paid campaign | 409 already-exists | **409** | ✓ blocked |
| M5c | Global $10.01 > remaining eligible $10 | 409 Insufficient | **409 "Insufficient approved analytics earnings for global payout"** (new code) | ✓ blocked |
| M6 | Direct PostgREST `rpc/accounting_clip` as clipper | 401/403/404 | **403 `permission denied for function accounting_clip`** | ✓ blocked |
| — | Campaign request $60 > final $50 | 409 "Insufficient available balance" | **409** (new code) | ✓ blocked |

**No manipulation succeeded. No critical finding here.**

## 9. What changed live during this audit (for the parent's version tracking)

The parallel fix agent applied `supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql` (untracked in git) live via the Management API SQL endpoint between ~05:57 and ~06:05 UTC. Verified live after application: E1 fix, B-BE-11 fix, B-BE-10 fix, `payout_requested` notification, `trg_sync_campaign_spent`, `guard_final_screenshots_required` (B-BE-01 — confirmed live: a final without both screenshots now 400s with "Final submission requires both a demographics screenshot and an account analytics screenshot"), `complete_expired_campaigns` (B-BE-02), `normalize_social_username` (B-BE-08). Harvishreddy4's wallet and all `spent_budget` values were also corrected in the window (data corrections, not in the migration file's function bodies). **Not yet fixed by that migration:** FIN-02 (both guard clauses carried over verbatim), and the pending migration's own `sum(amount)` line would have kept FIN-01 broken — the live function instead carries an additional `QA-SQL FIX` comment qualifying it as `sum(pay.amount)`, so the applied version differs from the repo file. Recommend diffing the live function against the repo file before the next deploy.

## 10. Test data inventory (LEFT IN PLACE — do not delete without authorization)

**Users:** admin `ent-fin-admin-entfin01@example.com` (`0edd9bb1-a686-4d7f-a6d7-c5c3b33f78d0`, roles creator+admin); clipper 1 `ent-fin-creator-entfin01@example.com` (`a2fd1e1b-f03f-4c8b-972a-5128a730523b`); clipper 2 `ent-fin-creator2-entfin01@example.com` (`1248364d-a0ad-4dda-bd0f-4ccfaf9203ad`). Passwords are throwaway test passwords, not recorded here.

**Campaigns (all `ENT-FIN *`, created_by the test admin):** RATE `4aa1294e…` (empty, first crashed run) + `1898a12f…` (completed, $100/$100); PAY1 `9426941c…` (empty) + `4b98ac2f…` ($100/$100); PAY2 `13e5a5c6…` (empty) + `3f0ec14d…` ($0); PAY3 `efb382cc…` (empty) + `5ef82380…` ($20); REV `4bc3bf4b…` (empty) + `cc100f59…` ($0); E1B `b875bbbe…` ($50, orphan approved clip, no final — FIN-02 evidence) + `44b2aa85…` ($50); E1C `027670b9…` ($20, final stuck `submitted` — FIN-02 evidence); E1D `9c0df38c…` ($0, disqualified).

**Submissions (clipper 1 unless noted):** R1 `9ff2d5fe…` approved $20; R2 `e12f76cb…` approved $50; R3 `8e120392…` approved $0; R4 `1df8e7e2…` approved $30; P1a `9b9e838e…` approved $50 (views refreshed to 13,200,000); P1b `78d27b61…` approved $50; P2a `517b94d7…` rejected $0; P3a `60495811…` approved $20; V1 `14b77903…` rejected $0; V2 `6c06b191…` rejected $0; M1 `6c6ec326…` pending $0; orphan RATE `6075eeb2…` pending $0; E1B orphan clip `7c297af7…` approved $50 (FIN-02 evidence, unreversible); E1B#2 `fffab148…` approved $50; E1C `8974b844…` approved $20; clipper 2 E1D `d9fe9abc…` rejected $0.

**Final submissions:** PAY1 `0ac2dccf…` paid $100; PAY2 `0c4f08a7…` rejected $0; PAY3 `f2a5be3e…` approved $20; RATE `d3206be3…` paid $100; REV `923ae4b8…` under_review $0; E1B#2 `339354ad…` paid $50; E1C `3746a868…` submitted $0 (FIN-02 evidence); E1D (clipper 2) `375e15e9…` rejected $0.

**Payouts (clipper 1):** PAY1 `8b09fbf6…` $100 paid; PAY2 `78f8ac32…` $20 rejected; RATE `acb34df3…` $100 paid; E1B `5b569858…` $10 paid; global `b6c6aca1…` $10 paid; global `922618e2…` $10 rejected; global `210ca6d4…` $10 rejected. **Clipper 2:** E1D `0295747c…` $10 rejected.

**Disqualifications:** clipper 1 → PAY2 (`3f0ec14d…`, payout `78f8ac32…`); clipper 1 → E1C campaign pending (final never approved, no payout); clipper 2 → E1D (`9c0df38c…`, payout `0295747c…`).

**Wallet (clipper 1, final):** pending $120.00, locked $0.00, paid $220.00 (total $340.00 = accepted $340.00). Clipper 2: all $0.00. No test payout was ever sent to a real payment rail — `process-payout … paid` only flips the DB status (the "paid" step is an admin attestation, no external transfer is triggered by the function).

**Note on the first setup run:** it crashed after creating 5 empty campaigns and 1 pending submission (`6075eeb2…`); the rerun created a second set. Both sets are inventoried above.

## 11. Limitations

- `update-all-views` deliberately not invoked (unscoped global run; B-BE-04). Its per-submission refresh path was covered only via scoped `refresh-views` on one test clip.
- No live browser UI (subagent); all flows were exercised through the exact edge functions + PostgREST calls the UI uses.
- The Management API SQL endpoint returned transient 500s twice during the run (one killed a refresh loop mid-run; retried successfully). No data was lost.
- Concurrent-QA contamination: user/campaign counts moved during the window (43 → 59 users, 23 → 71 → 69 campaigns) as parallel agents created and cleaned up test data. All findings are row-anchored to named IDs, not global counts.
- The E1C final-review failure in phase 4 was initially misread as a script error; it was FIN-02 (a paid global payout blocking the review). The phase-4 "expected 270" reconciliation constant was also wrong (orphan E1B clip +$50 and E1C clip +$20 were uncounted); the true figures reconcile exactly ($340.00 = $340.00).
- No reversal path for a PAID payout exists in-product (by design — see §6.3); not tested beyond the `accounting_clip` "Paid clips cannot be reversed" guard.

## Appendix — ledger tables (final state, ~06:05 UTC)

### Per-user ledger (59 users, final state 2026-12-03 ~06:05 UTC / 11:35 IST)

| User | Accepted earnings | Pending | Locked | Paid | Wallet total | Drift |
|---|---|---|---|---|---|---|
| admin@infernosmm.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| apexclippingg@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| bhavishyabehal18@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| bhavyagupta294@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| bidavik605@netoiu.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| brandy.dante8153@carpkingdom.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| businessapexclipping@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| clipgen18@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| creativetechno240@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| danishbehal48@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-db-admin-7f31@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-db-creator-7f31@example.com | 20.00 | 10.00 | 0.00 | 10.00 | 20.00 | 0.00 |
| ent-db-creator2-7f31@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-fail-admin-20261203@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-fail-creator-20261203@example.com | 134.00 | 114.00 | 10.00 | 10.00 | 134.00 | 0.00 |
| ent-fail-creator2-20261203@example.com | 15.00 | 15.00 | 0 | 0.00 | 15.00 | 0.00 |
| ent-fail-creator3-20261203@example.com | 10.00 | 0.00 | 10.00 | 0.00 | 10.00 | 0.00 |
| ent-fail-creator4-20261203@example.com | 10.00 | 0.00 | 10.00 | 0.00 | 10.00 | 0.00 |
| ent-fin-admin-entfin01@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-fin-creator-entfin01@example.com | 340.00 | 120.00 | 0.00 | 220.00 | 340.00 | 0.00 |
| ent-fin-creator2-entfin01@example.com | 0 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| ent-perf-1@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-perf-2@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-sec-admin-0f97e6@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-sec-brand-0f97e6@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-sec-creator-0f97e6@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-sec-creator2-0f97e6@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ent-sec-dual-0f97e6@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| fyzengamerz@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| gamervishu94@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| harshith.ituc@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| harvishreddy4@gmail.com | 500.00 | 500.00 | 0 | 0.00 | 500.00 | 0.00 |
| heythorfin@gmail.com | 4037.40 | 0.00 | 2620.73 | 1416.67 | 4037.40 | 0.00 |
| hzshjwjw250@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| immortalmatrix0.0@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| johanforevermedia@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| johanlibert107@gmail.com | 750 | 0.00 | 0 | 750.00 | 750.00 | 0.00 |
| qa-admin-test-20261203@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-be-admin-be0312a@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-be-brand-be0312a@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-be-creator-be0312a@example.com | 10.00 | 0.00 | 0.00 | 10.00 | 10.00 | 0.00 |
| qa-be-creator2-be0312a@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-creator-test-20261203@example.com | 111.10 | 111.10 | 0 | 0.00 | 111.10 | 0.00 |
| qa-edge-admin-b5e4cf1b@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-edge-creator-b5e4cf1b@example.com | 236.00 | 116.00 | 120.00 | 0.00 | 236.00 | 0.00 |
| qa-edge-fresh-b5e4cf1b@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-fix-e4@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-fix-qafix1@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-fix-v4@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-sec-a-83b1d5@example.com | 50.00 | 0.00 | 0.00 | 50.00 | 50.00 | 0.00 |
| qa-sec-admin-83b1d5@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-sec-b-83b1d5@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| qa-sec-u-83b1d5@example.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ramanojha12145@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| ramonnn5788@gmail.com | 600 | 0.00 | 0 | 600.00 | 600.00 | 0.00 |
| random125@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| virat@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| virat12912@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |
| zakariyyazeb108@gmail.com | 0 | 0.00 | 0 | 0.00 | 0.00 | 0.00 |

### Per-campaign ledger (69 campaigns, final state)

| Campaign | Status | Budget | Stored spent_budget | Accepted spend | Stored drift | Over budget |
|---|---|---|---|---|---|---|
| She Viral (`f3f65fba`) | completed | 10000.00 | 750.00 | 750 | 0.00 | -9250.00 |
| cs2 (`814a807c`) | completed | 500.00 | 1416.67 | 1416.67 | 0.00 | 916.67 |
| Hh (`01953fd9`) | paused | 1000.00 | 2620.73 | 2620.73 | 0.00 | 1620.73 |
| Clip Gen (`ca6d0fed`) | completed | 1000.00 | 600.00 | 600 | 0.00 | -400.00 |
| Wrizz (`a0061f3e`) | paused | 1000.00 | 500.00 | 500.00 | 0.00 | -500.00 |
| Eclipse (`ce077408`) | active | 10000.00 | 111.10 | 111.10 | 0.00 | -9888.90 |
| QA-EDGE-MAIN (`3d70e696`) | completed | 100.00 | 100.00 | 100.00 | 0.00 | 0.00 |
| QA-EDGE-BUDGET1 (`35ef058e`) | completed | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 |
| QA-EDGE-HUGE (`4145a8bd`) | completed | 100.00 | 100.00 | 100.00 | 0.00 | 0.00 |
| QA-EDGE-ZEROBUDGET (`b3c074fe`) | active | 99999999.00 | 5.00 | 5.00 | 0.00 | -99999994.00 |
| QA-SEC-TEST-CAMPAIGN (`2fa9ae30`) | active | 100.00 | 50.00 | 50.00 | 0.00 | -50.00 |
| QA-SEC-TEST-CAMPAIGN-2 (`b85e861a`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-SEC-TEST-CAMPAIGN-2 (`59bf5403`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-BE IDEM (`4f3f0c95`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| QA-EDGE-PAY2 (`70f69aff`) | active | 100.00 | 20.00 | 20.00 | 0.00 | -80.00 |
| QA-BE DEMO-A (`8412b7f1`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-BE DEMO-B (`f973eca4`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-BE DEMO-C (`b09a529d`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-BE ENDDATE (`6f48f343`) | completed | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-EDGE-FINAL0 (`4d055ce6`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| QA-BE IDEM2 (`0f293663`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-EDGE-LONG2 (`4fc644aa`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA ADMIN TEST (`3549957c`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-FAIL MAIN (`9a1ea7b1`) | completed | 100.00 | 100.00 | 100.00 | 0.00 | 0.00 |
| ENT-FAIL BUDGET-OVER (`f19e6dc6`) | completed | 2.00 | 2.00 | 2.00 | 0.00 | 0.00 |
| ENT-FAIL BUDGET-EXACT (`cdd01764`) | completed | 2.00 | 2.00 | 2.00 | 0.00 | 0.00 |
| ENT-FAIL PAYOUT (`7cb26322`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| ENT-FIN RATE (`4aa1294e`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-FAIL REJ (`8c161ea3`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-FAIL FINAL (`8da74302`) | active | 100.00 | 20.00 | 20.00 | 0.00 | -80.00 |
| ENT-FIN PAY1 (`9426941c`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| ENT-FIN PAY2 (`13e5a5c6`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| ENT-FAIL COMPLETE (`395074b9`) | completed | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-FIN PAY3 (`efb382cc`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| ENT-FAIL C2-GLOBAL (`a1f67bf1`) | active | 100.00 | 15.00 | 15.00 | 0.00 | -85.00 |
| ENT-FIN REV (`4bc3bf4b`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| ENT-FIN RATE (`1898a12f`) | completed | 100.00 | 100.00 | 100.00 | 0.00 | 0.00 |
| ENT-FIN PAY1 (`4b98ac2f`) | active | 1000.00 | 100.00 | 100.00 | 0.00 | -900.00 |
| ENT-FIN PAY2 (`3f0ec14d`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| ENT-FIN PAY3 (`5ef82380`) | active | 1000.00 | 20.00 | 20.00 | 0.00 | -980.00 |
| ENT-FIN REV (`cc100f59`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| ENT-DB MAIN2 (`e875262a`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-DB RULES (`de6f0477`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-DB MAIN (`4bbd9ed1`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| ENT-DB IGONLY (`c072dfdb`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-DB PAUSED (`533ccb84`) | paused | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-DB MINPAY (`1d247480`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| ENT-SEC-CAMPAIGN-0f97e6 (`bd6926af`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| T3-SQL-PASTEND (`315bb405`) | completed | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| T3-SQL-MINVIEWSGT (`957bd711`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
| T3-SQL-EMPTYNAME (`f8b2bf65`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |
|  (`799f9b69`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-DB PRIVATE (`70ffae84`) | private | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-FAIL PROC (`8612bcc8`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-PLAT (`4358ce46`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-HASHTAG (`62a7efaf`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-LINKS (`4fa2f151`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-PAYOUT (`c4306863`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-SCOPE-A (`73e4284d`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-SCOPE-B (`0a17dcf3`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-E3 (`bfa4ad30`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| QA-FIX-MINVIEWS (`6b008b40`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-DB HIGHMIN (`994514ff`) | active | 100.00 | 0.00 | 0 | 0.00 | -100.00 |
| ENT-FAIL C3-GLOBAL (`b673c571`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| ENT-FIN E1B (`b875bbbe`) | active | 1000.00 | 50.00 | 50.00 | 0.00 | -950.00 |
| ENT-FIN E1B (`44b2aa85`) | active | 1000.00 | 50.00 | 50.00 | 0.00 | -950.00 |
| ENT-FIN E1C (`027670b9`) | active | 1000.00 | 20.00 | 20.00 | 0.00 | -980.00 |
| ENT-FAIL C4-GLOBAL (`8367a66c`) | active | 100.00 | 10.00 | 10.00 | 0.00 | -90.00 |
| ENT-FIN E1D (`9c0df38c`) | active | 1000.00 | 0.00 | 0 | 0.00 | -1000.00 |