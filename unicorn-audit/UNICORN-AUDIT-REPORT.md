# Unicorn-Level Autonomous Engineering Audit — Apex Clip Scale (Master Index)

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1)
- Repo: ~/workspace/apex-site-fix
- Builds on: first QA audit (QA-AUDIT-REPORT.md — 221 tests, 1 Critical / 6 High / 11 Medium / 14 Low) and the enterprise audit (enterprise-qa/ENTERPRISE-QA-REPORT.md — ~335 new tests, score 4.6/10). This audit does not re-run their 556 tests; it covers what they did not and re-verifies only what the fix batch changed.
- Method: 7 workstreams (code inspection + live API/DB tests with isolated test accounts + timed performance probing). No mocks. Nothing marked passed without executing a meaningful test. Audit only — nothing fixed, deployed, or deleted by this audit (a parallel fix agent deployed mid-audit; every finding is anchored to the version live when tested). Test data is left in place with full ID inventories in the workstream reports; do NOT delete until Ramon authorizes cleanup.
- Version anchors: git HEAD `3ce059f` (working tree dirty — 54 changed paths, uncommitted fix batch; the local `dist` build is byte-identical to the live bundle, so the uncommitted fix batch IS live). Live bundle `index-BaEeOZYw.js` (1,428,138 bytes, md5 `f43608d7…`) at start and end. Edge functions redeployed mid-audit 2026-12-03 06:13:48–06:14:20 UTC (most v2→v3; `fetch-tiktok-views` v6, `process-submission` v4, `review-final-submission` v4). Scraper public URL healthy throughout; local instance down (connection refused on :8080) unnoticed. `FIX-REPORT-QA.md` (named in the briefs) does not exist — fix claims were derived from the working-tree diff.
- Note: `~/MEMORY.md` edits about WRIZZ testing/music landed mid-task from another chat; unrelated to this audit.

## Verdict

**NOT READY for production as a large-scale operation. Overall score 4.5/10** (enterprise: 4.6/10 — effectively unchanged).

The business loop works and the money is exactly right (ledger $7,367.35 = $7,367.35, $0.00 drift; every concurrent/duplicate money race resolves to one winner; forged/replayed metrics all blocked). But: the same video can be paid for twice and by two creators (FRAUD-1/2); partial payouts strand money and global payouts brick users (UNI-BIZ-01, FIN-02); and there is no operating platform underneath the app — no scheduler, no backups/PITR, no alerting, no queue/worker, no reconciliation job, and the live site cannot be reproduced from source control. Ship when the P0 items in K-REMEDIATION-ROADMAP.md are fixed and re-verified live — and only after a staging environment exists so the next audit can load-test without touching production.

## Deliverables (A–L + fraud report)

| # | Report | File | What it is |
|---|---|---|---|
| A | Executive Summary | [A-EXECUTIVE-SUMMARY.md](sandbox://workspace/apex-site-fix/unicorn-audit/A-EXECUTIVE-SUMMARY.md) | Overall condition, critical blockers, major risks, scalability limitations, production readiness |
| B | Architecture Assessment | [B-ARCHITECTURE-ASSESSMENT.md](sandbox://workspace/apex-site-fix/unicorn-audit/B-ARCHITECTURE-ASSESSMENT.md) | Dependency map, action→backend paths, strengths/weaknesses/bottlenecks, recommended evolution |
| C | Full Feature Coverage | [C-FEATURE-COVERAGE.md](sandbox://workspace/apex-site-fix/unicorn-audit/C-FEATURE-COVERAGE.md) | Fix re-verification table (16 claims: 7 FIXED / 7 PARTIAL / 2 NOT FIXED) + feature-status changes |
| D | Business Workflow Audit | [D-BUSINESS-WORKFLOW.md](sandbox://workspace/apex-site-fix/unicorn-audit/D-BUSINESS-WORKFLOW.md) | Business simulation: 7 users, 6 campaigns, 19 submissions, 7 finals, 6 payouts; role consistency |
| E | Security Assessment | [E-SECURITY.md](sandbox://workspace/apex-site-fix/unicorn-audit/E-SECURITY.md) | Div 5 extension: V-SEC-1/3, FR-NEW-2 re-verification, CSRF, file-upload |
| F | Financial Integrity Assessment | [F-FINANCIAL-INTEGRITY.md](sandbox://workspace/apex-site-fix/unicorn-audit/F-FINANCIAL-INTEGRITY.md) | Ledger reconciliation ($0.00 drift), E1/B-BE-01/B-BE-06/B-BE-07/FIN-01/FIN-02 re-verification, rounding, idempotency, audit trails |
| G | Performance Assessment | [G-PERFORMANCE.md](sandbox://workspace/apex-site-fix/unicorn-audit/G-PERFORMANCE.md) | Measured timings, P50/P95/P99, error rates, bottlenecks, breaking points (scaled-down; full load NOT run) |
| H | Reliability Assessment | [H-RELIABILITY.md](sandbox://workspace/apex-site-fix/unicorn-audit/H-RELIABILITY.md) | Failure scenarios, recovery results, data-loss risks |
| I | Database Assessment | [I-DATABASE.md](sandbox://workspace/apex-site-fix/unicorn-audit/I-DATABASE.md) | Schema, indexes, query patterns, RLS, triggers/RPCs, migration drift, growth estimates |
| J | Product Experience Assessment | [J-PRODUCT-EXPERIENCE.md](sandbox://workspace/apex-site-fix/unicorn-audit/J-PRODUCT-EXPERIENCE.md) | UX by page/journey, mobile static pass, accessibility, friction list |
| K | Remediation Roadmap | [K-REMEDIATION-ROADMAP.md](sandbox://workspace/apex-site-fix/unicorn-audit/K-REMEDIATION-ROADMAP.md) | P0 immediate blockers, P1 pre-launch, P2 growth, P3 long-term |
| L | Production Readiness Scorecard | [L-PRODUCTION-READINESS-SCORECARD.md](sandbox://workspace/apex-site-fix/unicorn-audit/L-PRODUCTION-READINESS-SCORECARD.md) | 11 dimensions scored from evidence (overall 4.5/10) + what moves each to 8+ |
| — | Fraud & Abuse Report | [FRAUD-ABUSE-REPORT.md](sandbox://workspace/apex-site-fix/unicorn-audit/FRAUD-ABUSE-REPORT.md) | Division 6 standalone: all 12 abuse scenarios, fraud-control + logging/flagging verdict |
| — | Background Processing | [BACKGROUND-PROCESSING.md](sandbox://workspace/apex-site-fix/unicorn-audit/BACKGROUND-PROCESSING.md) | Division 10: sync vs async, queues/workers, retry/DLQ, idempotent consumers |
| — | Observability | [OBSERVABILITY.md](sandbox://workspace/apex-site-fix/unicorn-audit/OBSERVABILITY.md) | Division 12: logs, monitoring, alerting, backups/DR, undetectable incident classes |
| — | Test Automation | [TEST-AUTOMATION.md](sandbox://workspace/apex-site-fix/unicorn-audit/TEST-AUTOMATION.md) | Division 13: 48/48 tests, typecheck 0 errors, lint FAIL, build pass, CI red at HEAD, coverage map |

Supporting evidence: `unicorn-audit/working/fraud/` (fraud raw logs `results.jsonl`, `results2.jsonl`, `state.json`, `state2.json` — passwords NOT stored there), `D-BUSINESS-WORKFLOW.md` companions (`sim-log.jsonl` 307 steps, `phase0.py`–`phase5.py`, `harness.py`, ledger JSONs, `sim-inventory.json`), `/tmp/uni-db/*.json` (DB raw outputs), `/tmp/unicorn-d/results.jsonl` (221 reliability records). Note: `/tmp` is ephemeral — the `working/` copies under `unicorn-audit/` are the durable ones.

## Test totals (this unicorn audit — new work only)

| Workstream | Tests | Pass | Fail (new bugs) | Blocked / note |
|---|---|---|---|---|
| Architecture (Div 1) | Dependency map: 35 routes, 36 pages, 82 components, 20 hooks, 20 functions, 19 tables + action→backend paths | — | 7 new (3 High) | GitHub Actions state undetermined |
| Background (Div 10) | Sync/async inventory of 8 workloads + outbox/retry/DLQ analysis | — | 6 new (2 High) | `update-all-views` deliberately not invoked |
| Observability (Div 12) | 18 incident classes + log/monitoring/backup checks | — | 8 new (2 High) | No live incident to observe |
| Business simulation (Div 3) | 7 users, 6 campaigns, 19 submissions, 7 finals, 6 payouts; full lifecycle + 15+ operational scenarios | Most pass | 5 new (1 High) | Browser click-through BLOCKED |
| Financial (Div 4 ext) | Ledger 89 users / 109 campaigns + re-verification of 6 prior fixes + rounding/idempotency/audit-trail checks | Reconciles $0.00 drift | 2 High (1 new, 1 re-confirmed) | — |
| Fraud & abuse (Div 6) | 12 scenarios, ~100+ probes | Crypto layer holds | 8 new (1 Crit/High, 1 High, 6 Medium) | V-SEC-1 live exploit not re-run (re-scoped) |
| Security ext (Div 5) | V-SEC-1/3, FR-NEW-2, CSRF re-verification | CSRF pass | 3 confirmed still open | FR-NEW-3 not re-tested |
| Reliability (Div 8) | Failure/chaos scenarios + duplicate/concurrent paths incl. 3 new non-money paths | All resolve to one winner | 6 new (0 High, 2 Medium) | Expired-token test; scraper restart; global invocations |
| Performance (Div 7) | Timed probes, max 12 concurrent | Reads ~1s | 2 Medium (shared with reliability) | Full-scale load testing NOT run (no staging) |
| Database (Div 9) | Schema/index/query/RLS/trigger/RPC/migration review, 28/28 function drift check, EXPLAIN plans | 28/28 match | 11 new (0 High, 5 Medium) | Write-needing probes BLOCKED (read-only) |
| UX / fix re-verification (Div 2/11) | 16 fix claims re-verified live; UX by page; mobile static pass; accessibility | 7 FIXED | 8 new (0 High, 2 Medium) | All live-browser verification BLOCKED |
| Test automation (Div 13) | 48 unit tests + typecheck + lint + build + CI | 48/48, 0 type errors, build pass | Lint FAIL (3 errors), CI red | No branches/tests added (not authorized) |
| **Unicorn total (new)** | **~400+ probes/checks + 2 ledgers + timings** | — | **11 High, 27 Medium, 22 Low (new)** | — |

## Consolidated new-bug register (this audit only)

### Critical / High (11)

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| FRAUD-1 | Critical/High | Same video paid twice to same creator via URL variant — dedup is exact-string only; 7/8 variants inserted; process paid $10.00 on the `?lang=en` variant for a video already processed for $10.00 | FRAUD-ABUSE-REPORT.md; rows `f6b29ebe…` ($10) + `18067dec…` ($10) |
| FRAUD-2 | High | Same video paid to multiple creators — verified handles not exclusive; creator C verified the same @zachking already verified by A and got $10.00 for the same video | FRAUD-ABUSE-REPORT.md; row `165af599…` |
| UNI-BIZ-01 | High | Partial campaign payout strands the remainder forever — after a $10 payout on a $100 final is paid, the $90 remainder has no withdrawal path (campaign 409 + global 409) | D-BUSINESS-WORKFLOW.md; $90 stranded live; I-DB-01 is the same bug from code |
| FIN-02 | High (re-confirmed) | Paid global payout permanently blocks all future final reviews and clip reversals for that user; the "campaign reconciliation" the error demands does not exist anywhere in the product | D-BUSINESS-WORKFLOW.md (fresh user bricked, $70 pending); C-FEATURE-COVERAGE.md (both arms, pending payout suffices) |
| A-ARCH-01 | High | Live bundle not reproducible from HEAD — deployed code includes uncommitted files (`campaignImage` rewrite in bundle, source only in dirty tree) | B-ARCHITECTURE-ASSESSMENT.md; bundle md5 `f43608d7…` vs `git archive HEAD` |
| A-ARCH-02 | High | Authoritative-environment conflict — `config.toml`, GH cron, deploy docs, README, Lovable integration still point at old project `htkcortbngtlkjkmgbca`; old project still serves production campaign images | B-ARCHITECTURE-ASSESSMENT.md |
| A-ARCH-03 | High | Scheduler state indeterminate; possibly no scheduler — only cron points at old project (file deleted in tree), no `pg_cron` in live DB, `complete_expired_campaigns()` has zero callers | B-ARCHITECTURE-ASSESSMENT.md; BACKGROUND-PROCESSING.md |
| A-BG-01 | High | Batch refresh has no persistence, no resume, reports partial success — `update-all-views` skips its tail on the 8-min guard and still returns success | BACKGROUND-PROCESSING.md |
| A-BG-02 | High | Notification delivery non-atomic and lossy, no retry — post-commit HTTP invoke; failure = processed clip, nobody told, no record; `create-notification` has no idempotency so a retry double-inserts | BACKGROUND-PROCESSING.md |
| A-OBS-01 | High | No point-in-time recovery and no backups listed on the live project (`pitr_enabled: false`, `backups: []`) | OBSERVABILITY.md; live Management API GET |
| A-OBS-02 | High | No alerting exists for any incident class — 18 incident classes undetectable except by user complaint | OBSERVABILITY.md |

### Medium (27 unique)

| ID | Finding |
|---|---|
| FRAUD-3 | Admin can silently move/reassign submissions via PostgREST; zero `admin_logs` rows; approving the moved row credited the other campaign's budget — financially effective |
| FRAUD-4 | No rate limit on submission inserts (20/20 in 18.5s, 0× 429) |
| FRAUD-5 | Rejected clips resubmit and fully re-earn with no flag, cooldown, or rejection history visible to the reviewing admin |
| FRAUD-6 | No signup rate limit (10 rapid signups → 10×200, access tokens issued immediately) |
| FRAUD-7 / UNI-D-01 | Verify rate cap doesn't trip under concurrency (12 concurrent `verify-tiktok-bio` → 12×400, 0×429; in-memory per-instance bucket) — same finding, two workstreams |
| FRAUD-8 | Metrics spikes not flagged/logged/reviewable (100× views jump 3.7M → 370M accepted silently; no log, no notification, no fraud action type) |
| UNI-BIZ-02 | Banned creator can still submit clips (201 while banned; payout correctly 403) — H-DB-03 still open |
| UNI-D-02 | FR-NEW-2 re-confirmed: signed-out token still WRITEs via PostgREST (201); refresh grant IS revoked — hole is stateless JWT + PostgREST |
| I-DB-01 | Same bug as UNI-BIZ-01 from code (three independent blocks strand the remainder) |
| I-DB-02 | `campaign_accepted_spend()` misses final-only creators (4 live approved finals, $0 impact today — latent) |
| I-DB-03 | Legacy over-budget spend live and payable: Hh 262% ($2,620.73/$1,000), cs2 283% ($1,416.67/$500) |
| I-DB-04 | Admin lists still unbounded; PostgREST silently truncates at 1,000 rows; spend recompute understates past 1,000 approved clips |
| I-DB-05 | `update-all-views` ~96 clips/run ceiling, O(n²) per-row full-campaign recompute |
| A-ARCH-04 | Leaderboard aggregation disagrees with the canonical rule (suspected, not live-proven) |
| A-ARCH-05 | "Paid" payout is a self-asserted flag — no payment-provider call anywhere; no transaction reference required |
| A-ARCH-06 | Dead surface ships live code paths with hardcoded production URLs (`AdminPayouts.tsx` raw fetch) |
| A-BG-03 | Overlapping refresh runs unguarded — double fetch spend + interleaved reversals |
| A-BG-04 | Stale fetches can move views backwards (no `fetched_at` monotonicity check) |
| A-BG-05 | No dead-letter handling — permanently failing clips fail silently forever |
| A-OBS-03 | Frontend errors invisible in production (`logError` is `console.error` only; no error tracking) |
| A-OBS-04 | Audit trail not tamper-evident, partly frontend-written (root: H-DB-02) |
| A-OBS-05 | No reconciliation runs anywhere — ledger correctness verified by hand, per audit |
| A-OBS-06 | CI red at HEAD and does not gate what is live (Lovable publishes outside CI) |
| F-NEW-01 | B-BE-04 scoping fix orphaned the admin "Refresh All Views" button — only UI caller passes no scope, every click now 400s |
| F-NEW-02 | B-CRIT-01 reproduction was confounded — the reel is by @rizzchronicle, not @instagram; ownership check 403s after a ~26s fetch |
| F-NEW-07 | No test covers the `update-all-views` caller contract, so F-NEW-01 shipped green |

### Low (22 new)

UNI-BIZ-03 (campaign completion latches; reversals don't reopen), UNI-BIZ-04 (final insert with <3 video links leaks raw Postgres 23502), UNI-BIZ-05 (repo `.env` key belongs to the old project), UNI-D-03 (`calculate-earnings` 409 not 404), UNI-D-04 (concurrency degradation hits fast-fail paths), UNI-D-05 (no scraper watchdog/health alert), UNI-D-06 (admin list degraded 0.92s → 3.48s under contention), I-DB-06 (review history fabricable by any admin), I-DB-07 (provisioning TOCTOU), I-DB-08 (money precision inconsistency), I-DB-09 (missing indexes incl. an FK with no index), I-DB-10 (dead tables), I-DB-11 (audit-log gaps), A-ARCH-07 (money RPCs live but migration file still called "pending"), A-BG-06 (two refresh triggers use different auth), A-OBS-07 (no scraper health signal despite 7 prior outages), A-OBS-08 (unaudited QA test data live with no cleanup owner), F-NEW-03 (cron deletion uncommitted; `config.toml` still old project), F-NEW-04 (repo `.env` anon key rejected live), F-NEW-05 (newly approved brand lands in empty workspace with no guidance), F-NEW-06 (image re-pointing futile — objects never copied to the live bucket), F-NEW-08 (CI red across two audits for the same lint errors).

## What was fixed live since the enterprise audit (re-verified by this audit)

E1 (payout honors amount), B-BE-03 (brand→client), B-ADMIN-01 (campaign edit UI), B-ADMIN-02 (payout controls), U-HIGH-02 (Suspense spinner), U-HIGH-04 (brand workspace), U-HIGH-05 (`onStage` wiring), B-BE-01 insert half, B-BE-02 submit gate, B-BE-04 scoping (with the F-NEW-01 regression), E5 fetch ladder bounded (worst fail 28.3s vs 116.1s; TikTok real 3.5s; refresh 4.5s), B-BE-06/B-BE-07 (wallet/spend drift $0.00), FIN-01 (global payouts work). Fix scorecard: 16 claims — 7 FIXED, 7 PARTIAL, 2 NOT FIXED (V2, FIN-02). One enterprise finding resolved: migration drift — 28/28 live functions identical to repo (the "differs" was `pg_get_functiondef` canonicalization noise).

## Known test-data state left live (evidence — do NOT hand-fix; cleanup needs authorization)

- Fraud workstream: `?lang=en` variant row `18067dec…` and A_X_A row `f6b29ebe…` approved as test admin (both $10); test payout `5aee3ea8` marked paid (DB flag only, no transfer); spike row `b44a38f0` shows 370,000,000 fabricated views; C_X_A `165af599…` pending $10.
- Business sim: high creator $90.00 stranded (UNI-BIZ-01); min creator $26.00 same cause; FIN02B final `f48f0f73…` stuck `submitted` + clips unreversible (FIN-02 test user bricked, $70 pending).
- Full ID inventories are in FRAUD-ABUSE-REPORT.md, D-BUSINESS-WORKFLOW.md, H-RELIABILITY.md §6, and C-FEATURE-COVERAGE.md Appendix A.

## Phases that could NOT be completed (and why)

| Phase / item | Status | Reason |
|---|---|---|
| Live mobile-viewport browser pass (~390px) | BLOCKED | Subagents cannot operate a live browser. Needs the parent agent's browser. Mobile findings are static-code risks only. |
| Live browser re-verification (real submit completing, duplicate toast, edit-form save, payout click, brand nav, U-HIGH-02 duration) | BLOCKED | Same reason. Five verdicts rest on bundle/server evidence only. |
| Full-scale load testing (1,000–100,000 creators, 100–2,000 concurrent users) | NOT RUN | No staging environment; the live site IS production. Scaled-down probing only (max 12 concurrent); breaking points are reasoned estimates. |
| `update-all-views` live invocation (global) | DELIBERATELY NOT RUN | Unscoped/global blast radius — would touch real earnings. Scoped behavior verified via empty-scope call (400) instead. |
| `complete_expired_campaigns()` live invocation | NOT RUN | Unscoped — would complete other workstreams' campaigns. Existence/scheduling judged from code. |
| Genuinely-expired-token test | BLOCKED | No JWT secret via Management API; natural expiry is 3600s. |
| Rate-limit bucket reset on redeploy | BLOCKED | Needs a redeploy; out of scope for audit-only. |
| V-SEC-1 live exploit re-run | BLOCKED | Re-scoped (no payload uploads); verdict rests on fresh live bucket config + code. |
| FR-NEW-3 (logout killing other sessions) | NOT RE-TESTED | Needs dedicated multi-session `jti`/`iat` tracking. |
| Last-admin guard, brand-approve live, duration expiry (30 days), YouTube positive submit, console errors | NOT RUN | Same reasons as the enterprise audit (documented in ENTERPRISE-QA-REPORT.md). |
| Write-needing DB probes (B-BE-11 live cycle, payout-reject flow, I-DB-01 end-to-end, `ensure_user_setup` concurrency) | BLOCKED | Read-only workstream scope; needs writes. |
| GitHub Actions state (does the old-project cron still run?) | UNDETERMINED | Cannot be determined from repo or Management API — needs a GitHub check. |
| PostgREST/Storage/Auth live reads via `sb_api.py` (workstream A) | BLOCKED | Registered API key rejected by this project (401); facts came from Management API instead. |
| A-ARCH-04 leaderboard divergence | SUSPECTED, not live-proven | Needs a live numeric comparison on real rows. |
| I-DB-01 end-to-end (partial→paid→re-request) | BLOCKED | Needs real payout writes; proven structurally in code + live via UNI-BIZ-01. |

## Coverage gaps (discoverable features not assessed)

- Client-side authorization: a client can address any campaign/user via URL and the RPC-side gate for client actors is not determinable statically (carried from the enterprise audit — highest-value remaining live probe is one `client_viewer` call on an unassigned campaign).
- The `required_links` fail-open behaviour (slow scraper read silently admits violations) is a design decision for Ramon, not a code bug.
- F18 leaderboard ranking (views vs expected payout) is still Ramon's decision — do not change it.
- F2 forgot-password email delivery still unconfirmed (needs SMTP); F4 Discord redirect URI still needs Ramon to add it.
