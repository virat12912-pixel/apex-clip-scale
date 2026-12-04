# Production Readiness Scorecard — Apex Clip Scale Enterprise QA

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Version anchors: git HEAD `3ce059f`, live bundle `index-DqlwB46V.js` (md5 `ce0db237…`). A DB migration landed mid-audit (~05:57–06:05 UTC) fixing E1, B-BE-01, B-BE-06, B-BE-07, FIN-01/FR-NEW-1 and others; scores reflect the state at audit end, with the pre-fix state noted where it matters.
- Scale: 0–10 per dimension, scored from measured evidence only (not assumptions). 8+ = ready, 6–7 = usable with known gaps, 4–5 = not ready, below 4 = blocking.

## Scores

| Dimension | Score | Evidence (why) |
|---|---|---|
| Functionality | 4/10 | Money core works via API (approve/reject/final/payout reconcile exactly), but the browser submit hangs (B-CRIT-01), campaign edit has no UI (B-ADMIN-01), payout controls have no UI (B-ADMIN-02/U-HIGH-03), brand flow dead-ends (B-BE-03/U-HIGH-04), end_date never completes a campaign (B-BE-02). Feature inventory: 18 working / 20 partial / 8 dead / 3 unproven of 49 features. |
| Security | 6/10 | RLS, role checks, IDOR, anti-manipulation, H-04 replay/forgery, SQLi, PII exposure all held under direct attack (first audit 104/107 pass). Open holes: SVG stored-XSS via avatars bucket (V-SEC-1), revoked tokens valid on PostgREST (V-SEC-2/FR-NEW-2), fetch/verify rate caps don't trip under concurrency (V-SEC-3/V2), service_role can mutate pending submissions (H-DB-01), admin_logs fabrication (H-DB-02), banned creators can still submit (H-DB-03). |
| Financial integrity | 7/10 | Ledger reconciles exactly at audit end: 59 users, accepted $6,823.50 = wallet $6,823.50, drift $0.00; all 69 campaigns drift $0.00; rate math exact to the cent; idempotency holds (no double-credit anywhere). Deductions: FIN-02 open (a paid global payout bricks future finals/reversals for that user); E1/FIN-01 were broken until a mid-audit fix; no reversal path for a PAID payout (by design, recorded as a gap); no server-side reversal safety net beyond the guards. |
| Reliability | 5/10 | Concurrency/idempotency hold (no double-credit); F16 auto-reject works; interrupted payouts lock correctly. Against: fetch ladder 35–116s with no fast-fail; submit hang (B-CRIT-01); stalled clips have no server-side recovery; scraper has needed 7 manual restores (VM replacements kill it; stale-share pattern); one 502 on concurrent refresh-views; one 546 WORKER_RESOURCE_LIMIT on fetch-tiktok-views. |
| Performance | 4/10 | Reads are fast (sign-in 1.33s, profile 1.25s, campaigns 1.08s, landing 0.77s). Scraper-backed calls are 35–50s each (verify-tiktok-bio 50.11s, fetch-instagram-views 35.86s, fetch-social-profile success 35.03s); 10-way concurrency degrades latency 4–5× (campaigns median 5.38s vs 1.27s sequential) with no 429s — the system slows rather than shedding load. |
| Scalability | 3/10 | No pagination anywhere (admin lists have no `.limit()`; PostgREST's default 1,000-row cap will silently truncate admin lists past 1,000 rows); `update-all-views` is global and sequential (~13 slow IG refreshes max per 8-min run); in-memory rate limits (per-instance, reset on redeploy, don't trip under concurrency); no queue for the 35–50s fetch ladder; no staging environment; single scraper instance with manual restore. |
| User experience | 4/10 | Browser submit hangs with no feedback (B-CRIT-01/U-HIGH-05); admin pages blank black 5–20s (U-HIGH-02); no campaign edit UI; no payout action UI; all 4 real campaign images dead (U-HIGH-01); campaign rules never shown anywhere; no notifications on approve/reject; duplicate errors leak raw DB constraint names; 8 pages with zero responsive classes; a11y gaps (11 icon-only buttons without aria-label, 116 low-contrast instances). |
| Maintainability | 5/10 | CI exists (test → typecheck → lint → build) but is RED at HEAD (lint fails on 3 committed `any` errors); unit tests 42/42 pass but cover helpers only (0 of 20 edge-function handlers, 0 components/pages/hooks, 0 DB/RPC/RLS, no E2E); `config.toml` points at the old project; no `supabase_migrations` history (DB built by direct application); live function differs from the repo migration file (extra `QA-SQL FIX` for FIN-01) — repo-vs-live drift; 8 dead features + 20 dead UI primitives + 2 orphaned pages. |
| Monitoring | 3/10 | No evidence of monitoring, alerting, or health dashboards in the repo or the product. Admin logs are write-only (no viewer UI — A2's trail exists but nobody can read it in-product). Errors surface as generic toasts ("Accounting operation failed", "Edge Function returned a non-2xx status code"). Scraper outages are discovered by failure, not by alert (7 manual restores). No audit-log viewer, no payout-failure alerting, no fetch-latency tracking. |
| Recovery | 5/10 | Idempotency/concurrency hold (no double-credit on any repeated/concurrent money call); F16 auto-reject resolves pending clips on completion; interrupted payouts lock correctly (pending→locked→paid exactly once); rejection fully reverses clips + final + disqualification. Against: stalled clips have no server-side recovery (Reprocess only works if the client waits out the ~27s fetch); no backup/restore evidence for the database; no runbook for scraper outages (manual restore each time); no reversal path for a PAID payout; `complete_expired_campaigns()` exists but nothing invokes it. |

## Overall

| | |
|---|---|
| **Overall score** | **4.6 / 10** (mean of the 10 dimensions) |
| **Verdict** | **NOT READY for production as a large-scale operation** |
| **Strongest dimensions** | Financial integrity (7/10), Security (6/10) — the money ledger reconciles exactly and the authz/RLS posture held under attack |
| **Weakest dimensions** | Scalability (3/10), Monitoring (3/10), Performance (4/10), Functionality (4/10), User experience (4/10) |

## What would move each score to 8+

- **Functionality:** fix B-CRIT-01/U-HIGH-05 (browser submit completes with progress + timeout), build campaign-edit UI (B-ADMIN-01), wire payout controls into /admin/payouts (B-ADMIN-02/U-HIGH-03), fix the brand/client role model (B-BE-03/U-HIGH-04), add end_date completion (B-BE-02).
- **Security:** server-side file-type allowlist on all 3 buckets + SVG sanitization (V-SEC-1), short-lived JWTs or a PostgREST session check (V-SEC-2/FR-NEW-2), shared/DB-backed rate limits on verify-* and fetch-* (V-SEC-3/V2), guard fixes for pending-row mutation (H-DB-01), admin_logs insert restriction (H-DB-02), ban checks in the submit path (H-DB-03).
- **Financial integrity:** fix FIN-02 (scope the paid-payout guards by campaign), add a paid-payout reversal path or an explicit policy for it, keep the ledger reconciliation as a recurring check.
- **Reliability:** fast-fail the fetch ladder (bounded per-provider deadlines), server-side recovery for stalled clips, scraper health monitoring + auto-restore, bounded UI timeouts everywhere.
- **Performance:** cache profile reads, parallelize the fetch ladder, add a queue for slow fetches, cap verify concurrency.
- **Scalability:** add `.limit()` + real pagination to all admin lists, scope `update-all-views` per campaign, move rate limits to a shared store, create a staging environment, load-test before claiming scale.
- **User experience:** fix the submit flow feedback, replace `Suspense fallback={null}` with skeletons, restore campaign images, render campaign rules, send approve/reject notifications, clean error messages.
- **Maintainability:** fix the 3 lint errors (CI green), add edge-function/RLS/E2E tests, point `config.toml` at the live project, establish a migration history (supabase_migrations), diff live vs repo before every deploy, remove dead code.
- **Monitoring:** add health checks + alerting (site, scraper, functions), an admin-log viewer, payout-failure alerts, fetch-latency tracking.
- **Recovery:** invoke `complete_expired_campaigns()` on a schedule, add DB backup/restore verification, document the scraper-restore runbook, add a stalled-clip auto-recovery job.
