# Fix Report — Campaign Earning Caps

Date: 2026-12-04. Repo: `~/workspace/apex-site-fix` (GitHub `virat12912-pixel/apex-clip-scale`, branch `main`).
Live backend: Supabase `ycvgjzbfsatzymqxbdpr` (Tokyo). Live site: https://amplifyclipping.lovable.app.
Lovable project: `232a5a50-4930-4907-8d6d-1aad97fdd5e5`.

Ramon approved 2 new campaign rules (2026-12-04 ~11:31 IST) plus 4 refinements
(refresh no-op, partial accept, per-video max partial, dollars-first, submit-time
block). Caps are set at campaign setup and apply FROM THE START of the campaign
(to all clips, including already-accepted ones).

## The rules

1. **EARNING CAP (per creator, per campaign)** — new campaign field `earning_cap`.
   A creator's total earnings in that campaign can never exceed it. Once reached,
   more views add $0.
2. **MAX EARNING PER VIDEO** — the existing `max_earnings_per_post` column (same
   concept, no duplicate field created). One clip can never earn more than this.
3. **NO MORE SUBMITS ONCE CAPPED** — server-side (DB BEFORE INSERT trigger) AND
   UI (submit button blocked with a clear message).
4. **SETUP** — admin sets both fields on create/edit. Blank = no cap. Caps set on
   a live campaign recalculate existing accepted clips from the campaign's start.
5. **ENFORCEMENT** — in the earnings calculation itself (shared accepted-budget
   helper + `accounting_clip` RPC), so accepted clips, view refreshes, and the
   leaderboard all respect both caps.
6. **DISPLAY** — both caps on the campaign page rules; capped earnings wherever
   earnings are shown (they are capped at write time, so displays are automatic).
7. **CAPPED CLIPS MUST NOT BE REFRESHED** — manual single-clip refresh,
   "refresh all", and the cron all skip capped creators' clips (no-op; views and
   earnings frozen). Enforced in the refresh path itself, not just the UI.
8. **PARTIAL ACCEPTANCE (creator cap)** — on accept, the clip only counts its
   headroom: creator $450, cap $500, RPM $1, 100k-view clip → $50 on 50k counted
   views, creator lands at exactly $500. Once the creator hits the cap, ALL their
   pending clips in that campaign are blocked from review (approve raises).
9. **PARTIAL ACCEPTANCE (per-video max, same way)** — max $50/video, RPM $1,
   100k views ($100) → only 50k views count, $50 exactly. Further views add $0.
   Both caps together: earnings = min(full, per-video max, creator headroom).
10. **CAP MATH — dollars first, never views first.** Cap the dollars, then derive
    counted/paid views (counted = capped earnings / RPM). Stored `views` stay the
    raw verified views; counted views are a derived value returned by the RPC
    (`counted_views`) and shown in the admin approve toast.
11. **SUBMIT-TIME BLOCK** — if a single clip's earnings (current views × RPM) are
    already more than the whole earning cap, the submit is refused with a message
    naming the cap and NO clip row is saved. Enforced client-side (before insert)
    and in `process-submission` (deletes the row on a bypassed client). Distinct
    from partial accept, which applies at REVIEW time when a clip is UNDER the cap
    but would push the creator's TOTAL over it.

## What changed

### Database — migration `supabase/migrations/20261204120000_earning_caps.sql`
- `campaigns.earning_cap NUMERIC(12,2) NULL` (new column).
- `public_campaigns` view gains `earning_cap` (appended at the END — CREATE OR
  REPLACE VIEW cannot reorder columns; first attempt failed on this and was fixed).
- `creator_campaign_earnings(p_creator, p_campaign)` — approved|paid sum (cap basis).
- `creator_is_capped(p_creator, p_campaign)` — boolean.
- BEFORE INSERT trigger `trg_enforce_earning_cap_on_submit` on `submissions` —
  a capped creator cannot insert a new clip at all (server-side, cannot be bypassed).
- `accounting_clip` redefined (base: the 20261204010000 unicorn version):
  - Approve: blocks approve when the creator is already at the cap (raises
    "Creator has reached the earning cap for this campaign"); dollar caps first
    (per-video max → creator headroom → remaining budget); counted views derived
    after (`floor(earned * rate_unit / rate_value)`); returns `counted_views`.
  - Refresh: capped creator → no-op returning success + `skipped: true`
    (views/earnings untouched); pending estimate capped at headroom; approved
    refresh delta capped at headroom.
- `recalculate_campaign_earnings(p_campaign)` — admin-only RPC. Per creator,
  oldest clip first: recomputes approved|paid clip earnings with the dollar caps.
  Wallet pending balance adjusted by (new − old), clamped at $0 (money already
  paid out cannot be clawed back). Creators with an approved final or an
  in-flight payout get clip earnings recomputed but the wallet untouched
  (reported as `creators_skipped_final` / `creators_skipped_payout`). Sets the
  `app.accounting_rpc` flag (same mechanism `accounting_clip` uses) so the money
  guards allow its writes — the first live run failed on this and was fixed.

### Shared helper — `supabase/functions/_shared/accepted-budget.ts`
- `calculateAcceptedBudgetChange` takes optional `earningCap` + `creatorSpent`;
  positive deltas are capped at the creator's remaining headroom; result gains
  `creatorCapped` + `creatorSpent`. Negative deltas (reversals) are not capped.

### Edge functions
- `process-submission`: pending estimate capped via the helper (earningCap +
  creatorSpent from the `creator_campaign_earnings` RPC); single-clip submit
  block — a clip worth more than the whole cap is refused (409, cap message)
  and the just-created pending row is deleted, so no clip is saved.
- `refresh-views`: `creator_is_capped` check BEFORE fetching fresh metrics
  (no paid fetch wasted); returns success + `skipped: true`.
- `update-all-views`: `earning_cap` added to the campaign select; per-row
  capped check with a per-run cache (`cappedCache`, one RPC per creator, not
  per row); capped clips counted as skipped, no fetch, no RPC refresh.
- `create-campaign`: zod schema + insert accept `earning_cap`.
- `_shared/accounting-handler.ts`: "Creator has reached the earning cap for this
  campaign" added to `SAFE_RPC_MESSAGES` so admins see the real reason.

### Frontend
- `src/integrations/supabase/types.ts`: `earning_cap` on campaigns Row/Insert/
  Update; the three new RPCs typed in `Functions`.
- `src/hooks/useCampaigns.ts`: `Campaign.earning_cap`; create/edit payloads;
  new `useRecalculateCampaignEarnings` hook.
- `src/lib/validation.ts`: `earning_cap` in the shared campaign schema.
- `src/pages/AdminCreateCampaign.tsx`: "Earning Cap (optional)" input.
- `src/pages/AdminEditCampaign.tsx`: "Earning Cap (per creator)" input (blank
  clears the cap); after saving changed caps it calls the recalc RPC and toasts
  the result (clips recalculated, skipped-final/payout counts).
- `src/pages/CampaignDetail.tsx`: both caps in the rules list and the stats
  block; submit button blocked for a capped creator ("Earning Cap Reached")
  with a message naming the cap and the creator's earnings.
- `src/hooks/useSubmissions.ts`: campaign gate selects `rate_value, rate_unit,
  earning_cap`; creator-capped fast-fail (RPC per campaign, before any fetch or
  insert); single-clip block after the min_views check (no row created).
- `src/lib/errorMapping.ts`: the three cap sentences pass through verbatim.
- `src/pages/AdminUserSubmissions.tsx`: capped pending clips show
  "Capped — cannot be approved" and the Approve button is disabled ("Capped");
  Reject stays available. The approve toast shows counted views when a cap
  binds ("50,000 of 100,000 views counted — cap reached").
- `src/lib/approveWithViews.ts`: result gains `countedViews` (from the RPC's
  `counted_views`, defaulting to verified views).

## Checks
- `npx tsc -b`: 0 TS2304, 6 pre-existing TS2345 (unchanged, left alone).
- vitest: **177/177** (146 before + 31 new: 6 helper cap tests, 1 partial-accept
  approve test, 24 earning-caps regression tests in `tests/earningCaps.test.ts`).
- `npm run build` clean. Local bundle `dist/assets/index-RsTh1OaO.js`,
  md5 `dbd99dd42d1b0a4c697014dddcef28d8`.

## Deploy
- GitHub commit `ef773069f09abd535f330780f637f428efa7baab` (21 files, main).
- Lovable deployment ID `752ec3dc-fb50-5b9b-bbfc-d6ba8aefbbe0` (project
  `232a5a50-4930-4907-8d6d-1aad97fdd5e5`, no credits). Project
  `latest_commit_sha` is the push commit; `is_published: true`.
- Live bundle `index-RsTh1OaO.js`, md5 `dbd99dd42d1b0a4c697014dddcef28d8`
  (matches the local build exactly). Live bundle contains "earning cap",
  "Earning Cap Reached", "creator_campaign_earnings",
  "recalculate_campaign_earnings", "This clip would earn more than",
  "counted_views".

## Live verification (RPC-level, Management API SQL, 2026-12-04)
Test campaign CAP-TEST-A (cap $500, RPM $1/1000, no per-video max), test creator
`qa-reset-test-20261204@example.com` (fresh, $0 wallet), admin `qa-admin-test-20261203@example.com`:
1. Approve 450k views → **$450, counted 450k**, wallet $450. PASS.
2. **Ramon's exact example** — approve 100k views at $450 → **$50, counted 50k**,
   creator total **$500.00**, `creator_is_capped` **true**, wallet $500. PASS.
3. Approve another pending clip at the cap → **"Creator has reached the earning
   cap for this campaign"**, clip stays pending $0. PASS.
4. Insert a new clip for the capped creator → trigger raises **"You have reached
   the earning cap of $500.00 for this campaign. You cannot submit more clips to
   it."**, row count stays 3 (no row saved). PASS.
5. Refresh the capped clip at 999,999 views → **skipped: true**, views stay
   450,000, earnings stay $450. PASS.
6. Campaign CAP-TEST-B (max $50, no earning cap): approve 100k views → **$50,
   counted 50k**. PASS.
7. Refresh that clip to 200k views → earnings stay **$50** (views grow to 200k,
   earnings frozen). PASS.
8. Campaign CAP-TEST-C (no cap, $600 accepted: $400 + $200): set cap $500, run
   `recalculate_campaign_earnings` → **clips_updated 1, total_wallet_delta −100**;
   clip 2 $200 → **$100**, creator total **$500**, wallet $1150 → **$1050**,
   campaign spent $500. PASS.
- Edge functions deployed: process-submission, refresh-views, update-all-views,
  create-campaign, calculate-earnings (all HTTP 201, fresh `updated_at`).
- Migration applied live (201); column, 5 functions, trigger, and view verified
  in `information_schema` / `pg_proc`.

## Test data — CLEANED UP (2026-12-04, after verification)
All test data created for the live verification was deleted after the checks
passed, using the accounting RPC `delete` action (which reverses earnings):
- The 6 test submissions were deleted (reversed $450 + $50 + $0 + $50 + $400 +
  $100 = $1,050).
- The 3 test campaigns (CAP-TEST-A/B/C) were deleted.
- Verified after cleanup: 0 submissions for the test creator, 0 CAP-TEST
  campaigns, test creator wallet pending balance back to **$0.00**. No real user
  data was touched.

## Still owed to a live browser pass (parent's job)
- Admin creates/edits a campaign with an earning cap; the edit triggers the
  recalc toast.
- Campaign page shows both caps in the rules; a capped creator sees the submit
  button blocked with the cap message.
- Submit a clip worth more than the cap → refused with the cap message, no row.
- Admin review shows a capped creator's pending clips as "Capped — cannot be
  approved" with Approve disabled.
- Refresh-all / manual refresh on a capped creator's clips changes nothing
  (RPC-level no-op verified above; the UI path still needs the browser).
