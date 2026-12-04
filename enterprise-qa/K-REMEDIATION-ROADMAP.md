# K. Remediation Roadmap — Apex Clip Scale Enterprise QA

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Full bug list: J-BUG-REGISTER.md. Scores: L-PRODUCTION-READINESS-SCORECARD.md. Executive summary: A-EXECUTIVE-AUDIT.md.

## Immediate blockers (fix + re-verify live before any real creator is onboarded)

| # | Item | Fix | Verify |
|---|---|---|---|
| 1 | B-CRIT-01 / U-HIGH-05 — browser submit hangs / still looks hung | Pass the hook's `onStage` callback in `CampaignDetail` so the button shows progress stages during the ~2-min wait; add a bounded timeout + clear error + retry on the submit flow; make Reprocess actually recover a stalled clip (or auto-retry server-side) | One live browser run with a real reel: submit completes end to end with visible progress and a success confirmation |
| 2 | FIN-02 — paid global payout bricks future finals/reversals | Scope the `Cannot reconcile analytics…` / `Cannot reverse clips…` guards by campaign (a paid global payout must not block other campaigns' finals/reversals) | Live: pay a global payout, then submit + approve a final and reverse a clip for the same user |
| 3 | B-BE-02 — end_date never completes a campaign | Invoke `complete_expired_campaigns()` on a schedule (fix the cron to point at the live project, or add a pg_cron) AND block new submissions to expired campaigns at the submit gate | Live: create a campaign with a past end_date, confirm it completes and rejects new submits |
| 4 | B-ADMIN-01 — no campaign editing in the UI | Build the campaign edit UI (route + form, reusing the create wizard) | Live browser: edit a test campaign's budget/rate and confirm it saves |
| 5 | B-ADMIN-02 / U-HIGH-03 — no payout controls in the browser | Route `/admin/payouts` to the component with Approve/Reject/Mark-paid (or wire those controls into `AdminCampaignPayouts`); remove or route `AdminPayouts.tsx` instead of leaving it dead | Live browser: approve + mark-paid a test payout from the site |
| 6 | E1 / B-BE-01 — stay fixed | Re-verify on every deploy (the applied live function already differs from the repo migration file). Diff live vs repo before the next deploy | Live: partial payout honors the amount; final without screenshots is rejected at insert + review |
| 7 | U-HIGH-01 — all 4 real campaign images dead | Re-copy campaign images to the live project's `campaign-images` bucket and update `image_url` rows; add an `onError` fallback to the gradient | Live: all campaign images return 200; a dead URL renders the gradient, not a broken block |
| 8 | U-HIGH-02 / B-ADMIN-04 — blank black admin pages | Replace `<Suspense fallback={null}>` with a skeleton loader on all 12 lazy admin routes | Live browser: admin pages show a skeleton, never a black screen |

## Short-term fixes (next pass, before or immediately after launch)

| # | Item | Fix |
|---|---|---|
| 9 | B-BE-03 / U-HIGH-04 — brand/client disconnected | Decide the role model (does `brand` get a workspace, or does approval grant a client role?), fix CLIENT_ROLES / the guard, and build or remove the brand post-approval experience |
| 10 | B-BE-04 — update-all-views unscoped, scheduler dead | Scope it per-campaign (add a campaign parameter); fix the cron to point at the live project (or remove the button until it is safe); never run it globally |
| 11 | E5 — fetch ladder too slow | Bound the ladder (fast-fail nonexistent videos, tighter per-provider deadlines); parallelize where possible; give the UI a timeout + progress state |
| 12 | V-SEC-1 — SVG stored-XSS | Server-side file-type allowlist on all 3 buckets (images only for avatars/campaign-images); sanitize or reject SVG |
| 13 | V-SEC-3 / V2 — rate limits don't trip | Move rate limits to a shared/DB-backed store; apply the same cap to verify-* functions as the fetch functions have |
| 14 | FR-NEW-2 / V-SEC-2 / E4 — revoked tokens valid on PostgREST | Shorten JWT lifetime and/or add a session check for PostgREST; ensure sign-out revokes everywhere promptly; investigate the cross-session logout kill (FR-NEW-3) |
| 15 | H-DB-01 — service_role can mutate pending submissions | Tighten the guard triggers so pending-row metric changes are also blocked (or require the RPC for all submission writes) |
| 16 | H-DB-02 — admin_logs fabrication | Restrict `admin_logs` INSERT to the service role / RPCs only (remove the open PostgREST insert for admins) |
| 17 | H-DB-03 — banned creators can still submit | Add an `is_banned` check to the submission INSERT policy and to `accounting_clip` |
| 18 | H-DB-04 — submits into paused/private campaigns | Fix `guard_submission_campaign_open()` to `SECURITY DEFINER` (or check campaign status in the INSERT policy); invoke `complete_expired_campaigns()` on a schedule |
| 19 | B-MED-01 / FR-NEW-5 — raw constraint names leaked | Map duplicate errors to clean user messages server-side (same pattern as F10) |
| 20 | E3 / E2 — input validation server-side | Validate clip URLs (must be a URL) and social usernames (trim, strip @, lowercase, reject empty/"@"/overlong) at insert; backfill the 16 legacy un-normalized social rows |
| 21 | B-BE-05 (remaining) — notifications | Send notifications on the remaining events (approve, reject, final review, campaign completion); confirm the `payout_rejected` fix holds |
| 22 | B-BE-06 / B-BE-07 — wallet/budget data | Already fixed live (drift $0.00); add a recurring reconciliation check so drift is caught, not discovered by audit |
| 23 | B-ADMIN-03 — silent 60–90s view refresh | Add a spinner/progress indicator and a bounded timeout to Refresh; consider making Approve fetch views itself instead of hard-gating |
| 24 | U-HIGH-04 / B-LOW-02 — campaign rules never shown | Render the campaign rules (platforms, min views, hashtags, links, min payout views, requirements) on the campaign detail page |
| 25 | Lint / CI red | Fix the 3 `no-explicit-any` errors in `supabase/functions/_shared/security.ts` so CI goes green |

## Architectural improvements

| # | Item |
|---|---|
| 26 | Create a staging environment (the live site IS production today). All testing, fixes, and deploys land on the live DB. Without staging there is no safe place to load-test, no rollback story, and no way to verify a deploy before it touches real users. |
| 27 | Establish a migration history (`supabase_migrations`) and a deploy discipline: every live change comes from a repo migration, and live vs repo is diffed before every deploy. The applied live function already differs from the repo file — close that gap now. |
| 28 | Point `config.toml` (and README / `set_secrets.py`) at the live project `ycvgjzbfsatzymqxbdpr`, not the old `htkcortbngtlkjkmgbca`. Remove the CLI-deploy footgun. |
| 29 | Add a queue for the slow fetch ladder (35–50s per call, 9 sequential rungs). A queue with bounded concurrency + caching of profile reads would cap the blast radius of a creator burst and give the UI a job to poll instead of a hanging request. |
| 30 | Add real pagination (`.limit()` + cursor/offset) to all admin lists (`useAllSubmissions`, `useAllPayouts`, `useAllFinalSubmissions`). PostgREST's default 1,000-row cap will silently truncate them past 1,000 rows. |
| 31 | Build the missing pieces or remove them: brand post-approval workspace, client funding/top-up loop, referrals, campaign-analytics, onboarding, account-deletion processing, admin-log viewer. Dead features that stay in the product confuse operators and auditors. |
| 32 | Add automated tests for the risk areas: edge-function HTTP tests (all 20 handlers), RLS tests, E2E/browser tests for the submit flow, and tests for E1, B-BE-01, B-BE-02, B-BE-03, B-BE-04, FIN-02. The current suite (42/42) covers helpers only. |

## Scaling improvements

| # | Item |
|---|---|
| 33 | Cache profile reads (the `fetch-social-profile` success path costs 35s via scraper → Apify) and parallelize the fetch ladder where the providers allow it. |
| 34 | Move rate limits to a shared store (Redis/DB) so they survive redeploys and trip under concurrency. |
| 35 | Scope `update-all-views` per campaign and run it on a working scheduler (fix the cron URL) instead of an admin button. |
| 36 | Add a scraper health check + auto-restore (7 manual restores so far; the stale-share pattern is fully predictable and automatable). |
| 37 | Run a real load test against staging (the scaled-down probe showed 10-way concurrency degrading latency 4–5×; the breaking point above 10 is unmeasured). Do not claim scale until it is measured. |

## Long-term operational improvements

| # | Item |
|---|---|
| 38 | Monitoring + alerting: site health, scraper health, function error rates, fetch latency, payout-failure alerts. Scraper outages are currently discovered by failure. |
| 39 | An admin-log viewer + audit-log retention policy (the A2 trail exists but nobody can read it in-product). |
| 40 | A recurring ledger reconciliation job (accepted earnings vs wallets vs campaign spend) with alerting on drift — the $0.00 drift at audit end should be verified continuously, not once. |
| 41 | DB backup/restore verification + a documented recovery runbook (scraper restore, DB restore, deploy rollback). |
| 42 | A stalled-clip auto-recovery job (server-side, not client Reprocess) so a slow fetch never leaves a clip stuck at 0 views. |
| 43 | Decide F18 (leaderboard ranks by views vs expected payout) — still Ramon's call; do not change it without him. |
| 44 | Decide the required_links fail-open vs fail-closed policy (a slow scraper read currently admits violations silently). |
| 45 | Decide F2 (forgot-password email delivery — needs a real SMTP provider) and F4 (Discord redirect URI — needs Ramon to add it). |
| 46 | Remove dead code (8 dead features, 20 dead UI primitives, 2 orphaned pages, dead hooks/tables) in a dedicated cleanup pass, with tests guarding the live paths. |
