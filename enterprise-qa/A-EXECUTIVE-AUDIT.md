# A. Executive Audit — Apex Clip Scale Enterprise QA

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Version anchors: git HEAD `3ce059f`, live bundle `index-DqlwB46V.js` (md5 `ce0db237…`) at audit start. A fix deploy (DB migration `20261203110000_qa_backend_sql_fixes.sql` + edge-function redeploys) landed mid-audit ~05:57–06:05 UTC; findings are anchored pre/post-fix.
- Builds on: first QA audit (QA-AUDIT-REPORT.md — 221 tests, 1 Critical / 6 High / 11 Medium / 14 Low, verdict NOT READY) + this enterprise audit's 8 workstreams (see the master index ENTERPRISE-QA-REPORT.md for the full report list).

## Overall product condition

Apex Clip Scale is a **working money machine with a broken storefront**. The financial core — the thing the business actually sells — is sound: the ledger reconciles exactly (59 users, $6,823.50 accepted = $6,823.50 in wallets, $0.00 drift; all 69 campaigns drift $0.00), rate math is exact to the cent, idempotency holds under every concurrent/duplicate probe (no double-credit anywhere), and the authorization posture held under direct attack (RLS, role checks, H-04 assertion replay/forgery, SQLi, PII exposure all blocked). A creator who gets through the API-driven flow is paid correctly, and the payout walk (pending → locked → paid) is exact.

But the product as a real user experiences it in the browser is not ready. The core creator journey — submit a clip — hangs in the browser (B-CRIT-01). The admin cannot edit a campaign from the UI (B-ADMIN-01) or pay a payout from the browser (B-ADMIN-02/U-HIGH-03). The brand/client side is disconnected (B-BE-03/U-HIGH-04). Campaigns never end on their end date (B-BE-02). All four real campaign images are dead (U-HIGH-01). Admin pages render as blank black screens for 5–20 seconds (U-HIGH-02). Of 49 mapped features, only 18 fully work; 20 are partial, 8 are dead, 3 are unproven.

## Critical blockers (must fix before any real creator is onboarded)

1. **B-CRIT-01 — browser submit hangs forever.** A valid Instagram reel submitted through the UI locks the form on "Checking clip 0 of 1…" with no success, error, toast, or timeout. The submission saves but stalls at 0 views / $0.00. The timeout fix is in code and the live bundle, but `CampaignDetail` never passes the hook's `onStage` callback, so the button still reads "Checking clip 0 of 1…" for the whole ~2-min wait (U-HIGH-05). Needs one live browser run to close.
2. **FIN-02 — a paid global payout bricks the user's future finals.** The `Cannot reconcile analytics…` / `Cannot reverse clips…` guards match any paid payout with `campaign_id IS NULL` regardless of campaign. Latent while global payouts were broken (FIN-01); now that they work, the first real global payout blocks that user's future final reviews and clip reversals.
3. **E1 — fixed mid-audit, verify it stays fixed.** The payout amount was silently replaced by final_earnings ($0.01 → $100.00). The live migration now honors the requested amount ($0.01 → 409 "Minimum payout is $10"; $10 partial → exactly $10.00). Re-verify on every deploy — the applied live function already differs from the repo migration file.
4. **B-BE-01 — fixed mid-audit.** Demographics/analytics screenshots are now enforced at final insert + review. Same re-verification caveat as E1.
5. **B-BE-02 — expired campaigns keep taking submissions that can never pay.** No trigger, no cron; `complete_expired_campaigns()` exists but nothing invokes it. The only completion code is inside `update-all-views`, whose scheduler points at the old project.

## Production readiness

**NOT READY for production as a large-scale operation.** Overall score **4.6/10** (see L-PRODUCTION-READINESS-SCORECARD.md). Strongest: Financial integrity (7/10), Security (6/10). Weakest: Scalability (3/10), Monitoring (3/10), Performance (4/10), Functionality (4/10), User experience (4/10).

The first audit's verdict (NOT READY) still stands. The mid-audit fix deploy closed 10 first-audit findings live (E1, B-BE-01, B-BE-05 mostly, B-BE-06, B-BE-07, B-BE-08/E2, B-BE-09, V1, V3, B1, B2, B3, E7, B-BE-10, B-BE-11 global half) — real progress. But this enterprise audit found 8 new High-severity items (7 still open) and 16 new Mediums, and the browser submit hang — the single most important finding — is still open.

## Biggest architectural risks

1. **The views-fetch ladder is the product's spine and its weakest link.** Every scraper-backed call costs 35–50s (verify-tiktok-bio 50.11s, fetch-instagram-views 35.86s, fetch-social-profile success 35.03s), with 9 sequential rungs and no fast-fail for nonexistent videos (up to 116s to fail). There is no queue, no cross-instance concurrency cap, and the verify functions have no rate limit at all. A handful of concurrent creators can saturate it; at 100 concurrent users it will queue for minutes. This is the API-side shape of the browser submit hang.
2. **No staging environment; the live site IS production.** All testing, all fixes, and all deploys land on the live database. The fix agent's mid-audit DB migration changed live financial functions while two QA efforts were running. There is no safe place to load-test (full-scale load testing was explicitly NOT run), no rollback story, and no `supabase_migrations` history (the DB was built by direct application).
3. **Repo-vs-live drift.** The applied live function differs from the repo migration file (extra `QA-SQL FIX` for FIN-01). `config.toml` still points at the old project `htkcortbngtlkjkmgbca`. The accounting RPCs live in `pending-migrations/` but are live in the DB; the drop-balances migration sits in `migrations/` but its header says not applied live. A future deploy from the repo could silently revert a live fix.
4. **The scheduler is dead.** Exactly one scheduler exists (`.github/workflows/update-views-cron.yml`) and it POSTs to the old project. No pg_cron, no Supabase schedule. `update-all-views` is unscoped/global with an 8-minute self-timeout (~13 slow IG refreshes max per run) and its only live trigger is an admin dashboard button. Campaign end-dates, view refreshes, and any future scheduled work have no working scheduler.
5. **Money functions are correct but the surrounding system is not.** The ledger reconciles, but the payout UI has no action controls, the campaign-edit UI does not exist, the brand flow dead-ends, and the notification system only has 2 server call sites (4 of 11 event types are UI-only). The business cannot be *operated* from the product as built — only driven through the API.
6. **Monitoring is absent.** No health checks, no alerting, no audit-log viewer, no payout-failure alerts, no fetch-latency tracking. Scraper outages are discovered by failure (7 manual restores). Errors surface as generic toasts. At scale, the first sign of trouble will be creators complaining.
7. **Scale ceilings are low and silent.** No pagination anywhere — PostgREST's default 1,000-row cap will silently truncate admin lists past 1,000 rows. In-memory rate limits reset on redeploy and don't trip under concurrency. 10-way concurrency already degrades latency 4–5×. These fail silently, not loudly.

## What changed during this audit (fix deploy, ~05:57–06:05 UTC)

The parallel fix agent applied DB migration `20261203110000_qa_backend_sql_fixes.sql` + edge-function redeploys directly to the live DB. Fixed live during this audit: E1, B-BE-01, B-BE-05 (mostly), B-BE-06, B-BE-07, B-BE-08/E2, B-BE-09, V1, V3, B1, B2, B3, E7, B-BE-10, B-BE-11 (global half), FIN-01/FR-NEW-1. The git HEAD (`3ce059f`) and live bundle (`index-DqlwB46V.js`) did not change — the deploy was DB-side only. Every finding in this audit is anchored pre/post-fix. Recommendation: diff live vs repo before the next deploy (the applied live function already differs from the repo file).

## Bottom line

Ship when: B-CRIT-01/U-HIGH-05 is fixed and proven in the browser with a real reel; FIN-02, B-BE-02, B-ADMIN-01, B-ADMIN-02/U-HIGH-03, and B-BE-03/U-HIGH-04 are fixed and re-verified live; E1/B-BE-01 stay fixed (re-verify on every deploy); and a staging environment exists so the next audit can load-test without touching production. See K-REMEDIATION-ROADMAP.md for the ordered plan.
