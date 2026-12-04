# Campaign Auto-Reopen Fix — Report

**Date:** 2026-12-04 (IST)
**Repo:** `virat12912-pixel/apex-clip-scale`, branch `main`
**Source dir:** `~/workspace/apex-site-fix` (NOT the old build `~/apex-clip-scale`)
**Live site:** https://amplifyclipping.lovable.app
**Live Supabase:** `ycvgjzbfsatzymqxbdpr` (Tokyo)

## Scope (Ramon-approved)

Ramon (2026-12-04 ~13:58 IST): rejecting a video reverses the budget — that
is correct and stays. But when the campaign had ended (status `completed`),
the rejection auto-reopened it to `active`. His rule: **an ended campaign
stays ended; only a manual admin reopen may bring it back.**

## Root cause (verified in code + live DB)

`public.refresh_campaign_budget_status()` — defined in
`supabase/migrations/20261204010000_unicorn_fraud_money.sql` (UNI-BIZ-03) —
is the single place that owns the campaign status flip. Its `CASE` had a
reopen branch:

```sql
WHEN v_status = 'completed' AND v_budget_completed
  AND (v_end IS NULL OR v_end > now())
  THEN 'active'::public.campaign_status
```

(and the matching branch clearing `budget_completed` to false). It is called
by `accounting_clip` (reject path), `accounting_review_final`,
`accounting_process_payout` reject, and `recalculate_campaign_earnings`, so
every budget reversal that dropped spend below budget on a budget-completed
campaign with a future end date flipped it back to active.

## Files changed

| File | Change |
|---|---|
| `supabase/migrations/20261204140000_no_auto_reopen_campaign.sql` | Redefines `refresh_campaign_budget_status()` without the reopen branch; adds the manual-reopen flag-clear trigger (see below) |
| `tests/noAutoReopen.test.ts` | 4 migration-content tests (no reopen branch, forward completion kept, service_role lockdown, manual-reopen trigger) |

## The new function logic (old vs new)

Old: status → `completed` when spend >= budget; → `active` when completed
+ budget-driven + end date future/null; else unchanged. `budget_completed`
set true on budget-hit, cleared false on reopen.

New: status → `completed` when spend >= budget; **otherwise unchanged — a
completed campaign never flips back to active from this function**.
`budget_completed` → true on budget-hit; **never cleared by this function**.

Everything else identical: `spent_budget` recompute via
`campaign_accepted_spend`, `SECURITY DEFINER`, `search_path=public`,
`REVOKE ALL … FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE … TO
service_role` only.

## Manual-reopen coherence (nice-to-have, implemented + verified)

New trigger `trg_clear_budget_completed_on_manual_reopen` (`BEFORE UPDATE`
on `campaigns`, function `clear_budget_completed_on_manual_reopen`): when
`OLD.status = 'completed'` and `NEW.status <> 'completed'`, sets
`NEW.budget_completed := false`. It runs after `accounting_campaign_guard`
(alphabetical trigger order), so the admin-only reopen check has already
passed, and it touches nothing `refresh_campaign_budget_status()` writes
(that function never produces a completed → active transition any more).
Manual admin reopen still works exactly as before.

## What did NOT change

- Budget reversal on reject (`accounting_clip` reject path) — untouched.
- Approve path, caps logic, payout logic, frontend code — untouched.
- The server-side reference requirement and all other accounting rules.

## Checks

- `npx vitest run`: **195/195 pass** (191 before + 4 new).
- `npx tsc -b`: **0 TS2304**; 6 pre-existing TS2345 (untouched, out of scope).
- No frontend code changed, so no `npm run build` / Lovable redeploy was
  needed — this fix is DB-only (migration applied live, see below).

## Deploy

- GitHub commit SHA: `400a7d160fed54942b99c332932ea2484f9073cf` (2 files,
  main). Sync record updated (12 entries).
- Migration applied LIVE to Tokyo via Management API SQL
  (`sb_mgmt.py POST /v1/projects/ycvgjzbfsatzymqxbdpr/database/query`).
  Live `pg_get_functiondef` confirms the new body: no
  `THEN 'active'::public.campaign_status`, no `THEN false`. Trigger
  `trg_clear_budget_completed_on_manual_reopen` confirmed present
  (`BEFORE UPDATE` on `campaigns`).

## Live verification (Management API SQL, test data only, 2026-12-04)

Test creator `qa-reset-test-20261204@example.com` (wallet $0.00 before),
admin `qa-admin-test-20261203@example.com`. RPM $1/1000 views everywhere.

**Test A — the bug (budget completion + reject): PASS.**
Campaign REOPEN-TEST-A, budget $100. Approve 100k views → **$100 earned**,
wallet $100, campaign **completed / budget_completed true / spent $100**
(forward flip works). Reject the clip → `reversed_earnings: 100`, wallet
$0, campaign **completed / budget_completed true / spent $0.00**.
Under the old code this flipped to active + budget_completed false.

**Test B — forward direction still works: PASS.**
Campaign REOPEN-TEST-B, budget $50. Approve 50k views → **$50**,
campaign **completed / budget_completed true / spent $50**.

**Test C — manual completion stays completed: PASS.**
Campaign REOPEN-TEST-C, budget $1000. Approve 100k views → **$100**,
campaign active. Manually set status `completed` (budget_completed
false). Reject the clip → `reversed_earnings: 100`, campaign
**completed / budget_completed false / spent $0.00**.

**Test D — manual admin reopen clears the flag: PASS.**
Campaign A (completed / budget_completed true / spent $0): admin status
update to `active` (via admin JWT-claims context for the guard) →
**active / budget_completed false / spent $0.00**. Manual reopen still
works, and the flag stays truthful.

## Test data — CLEANED UP (2026-12-04, after verification)

- All 3 test clips deleted via the `accounting_clip` delete RPC.
- All 3 test campaigns (REOPEN-TEST-A/B/C) deleted.
- Verified after cleanup: 0 REOPEN-TEST campaigns, 0 REOPEN-TEST
  submissions, test creator wallet back to **$0.00**.
- Real campaign G verified untouched (`completed`, spent $1000.00).
- No interaction with the parallel caps-bypass test agent's data (distinct
  campaign names + clip keys; shared test creator wallet only, net $0).

## Still owed to Ramon's eyeball (browser)

- Reject a clip in one of his own ended campaigns and confirm the campaign
  stays ended (status `completed`) while the budget still reverses.
- Optionally: manually reopen an ended campaign from the admin UI and
  confirm it comes back active.
