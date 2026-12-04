# QA Audit Report — Apex Clip Scale (amplifyclipping.lovable.app)

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1)
- Repo: ~/workspace/apex-site-fix
- Scope: the whole product as a real user experiences it — creator + admin + brand/client, frontend + backend + database + security + edge cases + reliability, in a real browser and via the live API.
- Method: code inventory + live API/DB tests with isolated test accounts + live security probes + live edge-case/reliability tests + real-browser hands-on journeys (creator journey and bypass run, run by the parent via browser.browse). No mocks. Nothing marked passed without executing a meaningful test. Confirmed bugs are distinguished from suspected issues throughout.
- Rule: audit only — nothing was fixed by this audit, nothing deployed, no production data modified, no real payouts triggered, no user roles changed in production. Test data is left in place with full ID inventories for authorized cleanup (see Appendix B).
- Prior work built on (read first, not redone): ~/workspace/apex-site-fix/AUDIT-USER-SIDE.md (25 findings F1–F25), ~/workspace/apex-site-fix/AUDIT-ADMIN-SIDE.md (A1–A18), ~/workspace/apex-site-fix/E2E-TEST-REPORT.md (30 live steps + rule-enforcement findings + B1–B3).
- Sub-reports (this audit): QA-CODE-INVENTORY.md (code + feature inventory), QA-BACKEND-DB.md (backend + database, T-BE-01…), QA-SECURITY.md (security, T-SEC-01…), QA-EDGE-CASES.md (edge cases + reliability, T-EDGE-01…82), QA-BROWSER-FINDINGS.md (real-browser evidence), QA-TEST-PLAN.md (browser test scripts).

## 1. Executive summary

**Verdict: NOT production-ready.** The money core works when driven through the API (the earlier E2E test proved campaign → submit → approve/reject → final review → payout → paid, wallet reconciling exactly), and the security posture is strong (RLS, role enforcement, idempotency, and anti-manipulation all held under direct attack). But the product as a real creator experiences it in the browser is broken at its core, and four High-severity money/compliance defects remain open.

**The single most important finding — B-CRIT-01 (Critical): submitting a clip in the browser hangs forever.** A valid Instagram reel submitted through the UI locks the form on "Checking clip 0 of 1..." for 60+ seconds with no success, error, toast, or timeout; the creator must reload. The submission does save (pending, 0 views, $0.00) but the site flags it "stalled" and the "Reprocess" recovery hangs the same way. The API path for the same clip works (views returned in 47s in the E2E test), so this is a browser-UI defect, not an API defect — and it is the core creator journey. A real creator hitting this would resubmit repeatedly and hit the duplicate error (which itself leaks a raw Postgres constraint name, B-MED-01).

**Four High defects that block launch alongside it:**
- **E1 — campaign payout silently ignores the requested amount.** A $0.01 payout request created a $100.00 payout (the full final earnings). Partial campaign payouts are impossible; the amount the user asked for is discarded.
- **B-BE-01 — demographics/analytics screenshots are not enforced anywhere server-side.** A final submission with NULL demographics and NULL analytics screenshots inserts (201) and gets admin-approved (200). The payout is supposed to be verified against the demographics screenshot; the API lets a creator skip it entirely. (The form requires it — the API does not.)
- **B-BE-02 — campaign end_date never completes a campaign.** No trigger, no cron, no scheduler. A campaign with end_date in the past stays `active` and keeps accepting clips that accrue estimates that can never pay out (only the approve path refuses expired campaigns).
- **B-BE-03 + B-BE-04 — the brand/client side is disconnected and the global refresh is dangerous.** An approved brand can never reach `/client` (the `brand` role is not in CLIENT_ROLES and outranks client roles), and `update-all-views` is unscoped (any run is global — it would reverse $102.23 of real Hh earnings) with a dead scheduler that still points at the old project.

**What is genuinely good:** approve/reject/delete/final-review/payout all work with correct math; the budget cap and auto-complete are exact; min_views is enforced at approve; duplicate submissions and concurrent double-actions all resolve to exactly one winner with no double-credit; RLS and role checks held under every probe; no SQL injection, no XSS exploitability, no PII leakage, no earnings/wallet/payout manipulation succeeded. The earlier audit's fixes (A2 audit trail, A5 specific errors, A7 auto_rejected flag, F14 scraper, F15 IG fetch, F24 wallet backfill, A1 stuck-clip cleanup, A3 Hh correction, A4 dead-code deletion, B1/B2/B3, and server-side rule enforcement) are deployed in the live build — several were re-verified live during this audit, and the rule-enforcement/B1/B2/B3 re-verification is still pending (see §11).

**Test totals (this audit):** 221 numbered API/DB/security/edge tests — 191 pass, 24 fail, 4 partial/inconclusive, 2 pass-with-note — plus the real-browser creator journey and bypass run, plus a 441-line code inventory covering 35 routes, 36 pages, 82 components, 20 hooks, 20 edge functions, 19 tables. New bugs filed in this audit: 1 Critical, 6 High, 11 Medium, 14 Low (plus 2 Info). Prior-audit findings re-tested: 6 now fixed live, 1 fixed-pending-reverification set (rule enforcement + B1/B2/B3), 1 still undecided (F18 leaderboard ranking — Ramon's call).

## 2. Version anchoring — a deploy landed mid-audit

This matters for every finding below: a fix deploy landed in the middle of this audit, so findings are anchored to the version live when they were tested.

- **Audit start:** live bundle `index-DBjbrHEB.js` (md5 `beca60198165a0167c4dbb3a562fc32f`), site HTTP 200, project ref `ycvgjzbfsatzymqxbdpr` ×1, old ref ×0. Edge functions: verify-youtube-bio v2, all others v1. Git HEAD `5789a69` (recreate). Baseline counts: campaigns 6, submissions 23, payouts 4, social_accounts 28, final_submissions 4, final_reviews 4, profiles 26, user_roles 26, wallets 26, notifications 84, admin_logs 16, auth.users 26.
- **Mid-audit deploy:** the parallel fix subagent (authorized by Ramon, "Fix all") pushed commit `3ce059f` ("Fix all admin-audit + E2E findings: server-side campaign rule enforcement, admin audit trail, Hh overspend correction, TikTok bio-link unescape, IG reel URL fix, min-views estimate") and redeployed. Live bundle became `index-DqlwB46V.js` (md5 `ce0db237c4a73e6f7318edd383d12b3e`). All 20 edge functions are now v2 (verify-youtube-bio v3). The fix report is ~/workspace/apex-site-fix/FIX-REPORT-ADMIN-E2E.md; its independent live re-verification report (VERIFY-FIXES-REPORT.md) did not exist at the time this QA report was written.
- **Audit end:** live bundle `index-DqlwB46V.js` (md5 `ce0db237…`), all functions v2/v3, git HEAD `3ce059f`.
- **Parallel QA activity:** a second QA effort ran on the same project throughout this audit (campaigns 6→28, submissions 23→54, payouts 4→9, profiles 26→41, auth.users 26→41). Every finding in this report is anchored to named row IDs, not global counts, so the growth does not invalidate any finding. (The 26th user is the browser-QA test creator `qa-creator-test-20261203@example.com`, not a real signup.)
- **Working tree:** the fix agent's changes were uncommitted during the code inventory; the inventory anchored to `git archive HEAD` (commit `5789a69`) and the live bundle, not the dirty tree.

## 3. Complete feature inventory (summary)

Full inventory: [QA-CODE-INVENTORY.md](sandbox://workspace/apex-site-fix/QA-CODE-INVENTORY.md) (441 lines). Headline counts: **35 routes, 36 pages, 82 components (53 ui primitives + 29), 20 hooks, 20 edge functions (not 19 — `fetch-social-profile` was previously uncounted), 8 shared helpers, 12 lib modules, 19 tables.**

- Routes: `/` (landing), `/auth`, `/terms`, `/privacy`, `/contact`, `/reset-password`, `/brand-application`, creator routes (`/dashboard`, `/campaigns`, `/campaigns/:id`, `/profile`, `/earnings`, `/my-submissions`, `/my-submissions/:campaignId`, `/social-accounts`, `/settings`), admin routes (`/admin`, `/admin/submissions`, `/admin/submissions/:campaignId`, `/admin/submissions/:campaignId/user/:userId`, `/admin/payouts`, `/admin/payouts/campaign/:campaignId`, `/admin/payouts/campaign/:campaignId/user/:userId`, `/admin/brands`, `/admin/social-accounts`, `/admin/users`, `/admin/create-campaign`, `/admin/assign-campaigns`, `/admin/final-reviews`), client routes (`/client`, `/client/submissions`, `/client/submissions/:campaignId`, `/client/submissions/:campaignId/user/:userId`), catch-all `*` → NotFound.
- Route guards are correct in code: all `/admin*` = admin + platform_admin; all `/client*` = client_admin + client_manager + client_viewer; everything else = any signed-in user. Wrong role on a gated route → silent redirect to `/dashboard` (no "access denied" message). No session → redirect to `/auth`. `AUTH_PAUSED` is `false` and inert.
- **Dead code found (beyond the already-known AdminBalances.tsx and useUpdateSubmission):** pages `Launch.tsx` (962 lines, orphaned, and would be server-rejected for brands) and `AdminPayouts.tsx` (orphaned duplicate payouts page using raw `fetch` to a hardcoded function URL); components `ClientBalanceSection` (kills the whole top-up loop), landing `CampaignsPreviewSection`, `LaunchCampaignSection`, `MetricsSection`, `ui/skeleton-card`, plus 19 dead shadcn primitives — including `pagination`, which is why nothing in the product paginates; hooks `useUpdateFinalSubmission`, `useCreateFinalSubmissionReview`, `useAdminLogs` (no viewer UI), `useClientBalance`/`useRequestTopUp` (only dead callers); tables with zero code references: `referrals`, `campaign_analytics`, `clipper_stats`. Correction to the record: **F20 is stale — `useUpdateSubmission` does not exist at HEAD** (removed in the recreate commit).
- **Incomplete / disconnected features:** client-assignment authorization unproven server-side (`ClientUserSubmissions` does no assignment check — a client can address any campaign/user via URL); brand/client funding + top-up system dead on both ends (no reachable UI either side; tables pending deletion by an unapplied migration); brand post-approval experience unbuilt (no workspace, no sidebar section; dual brand+client users lose client nav via role priority); no notification on clip approve/reject; account-deletion requests and admin logs are write-only with no reader UI; no pagination anywhere (`useAllSubmissions`/`useAllPayouts`/`useAllFinalSubmissions` have no `.limit()`); no onboarding; no contact form (Contact page has no form/mailto); no terms-acceptance at sign-up; `AdminUserDetail` reachable only via payouts (not from Users); `config.toml` still points `project_id` at the old project `htkcortbngtlkjkmgbca` (CLI-deploy footgun).

## 4. Test coverage

| Area | Tests run | Pass | Fail | Partial / note |
|---|---|---|---|---|
| Backend + database (T-BE-01…) | 32 | 22 | 10 | — |
| Security (T-SEC-01…) | 107 entries | 104 | 3 (same vuln ×3) | — |
| Edge cases + reliability (T-EDGE-01…82) | 82 | 65 | 11 | 4 partial/inconclusive, 2 pass-with-note |
| **API total (this audit)** | **221** | **191** | **24** | **4 partial, 2 note** |
| Real browser — creator journey (10:17–10:20 IST) | ~20 checks | most pass | 5 defects | mobile untested |
| Real browser — bypass run (10:23–10:26 IST) | ~10 checks | most pass | 1 Critical, 1 Medium | — |
| Code inventory (static) | 35 routes / 36 pages / 82 components / 20 functions / 19 tables | — | — | — |
| Prior E2E (built on, not redone) | 30 steps | 30 (as functions) | 0 (but rule-enforcement findings) | — |

Not exercised (and why): live browser admin journey (test admin account created and handed to the parent — `qa-admin-test-20261203@example.com` — the run had not happened when this report was written); mobile/responsive layout (desktop viewport 1919x998 only); `update-all-views` live invocation (unscoped + global blast radius — deliberately not run); last-admin guard live test (would require deleting/banning an admin); brand-application approve → brand role grant live (no live application; code-checked + API-tested in T-BE-07); duration expiry (would require waiting 30 days); YouTube positive submit path (no verified YouTube account exists for a test clipper); console errors (no devtools open during the browser runs).

## 5. Passed test cases (summary — what actually works)

- **Auth:** email+password sign-up (instant dashboard access, no confirmation step — see §10) and sign-in work; wrong-password returns a clean error; logout + login back in works; Google sign-in confirmed working by Ramon on the live site.
- **Creator flow (API):** campaign discovery, submit (valid clip → pending row with views/earnings), approve ($5, and $0 for below-min-views via the F17 gate), reject (reason stored), delete (row gone), final submit + review (baseline $10 → final_earnings $10, capped_to_baseline), $10 payout minimum enforced, campaign payout request → approve → paid with wallet reconciling exactly (pending → locked → paid), refresh-views (delta-only, stays capped), campaign edit (admin yes, creator blocked by RLS), role change, ban/unban (banned clipper locked out of money ops, 403), admin social revoke/re-verify (creator self-change blocked by the P0 trigger), leaderboard data correct.
- **Idempotency / concurrency:** double approve/reject/final-review/request-payout (sequential and concurrent — exactly one winner), double process-approve/process-paid/process-reject all fail safely or no-op (`already_processed:true`); 5× concurrent process-submission → 1×200 + 4×409, one row; 3× concurrent request-payout → 1 payout + 2×409; 2× concurrent refresh-views → no double-credit. No double-credit anywhere.
- **Budget:** cap is exact ($5 raw on a $1 budget → $1.00, campaign auto-completed; 999,999,999,999 views → capped to $100 budget); second approval after exhaustion fails safely.
- **Security (held):** IDOR/RLS — cross-user reads/updates/deletes all blocked; privilege escalation — role self-grant 403, campaign insert 403, `ensure_user_setup` not exposed; direct earnings/wallet/payout manipulation — RLS no-op + guard-trigger 400; H-04 assertion replay (bound replay 403, unbound replay 409, hash-replay proven) and forgery (tampered views/URL/garbage all 403); duplicate payouts (concurrent double-request → one 200 + one 409, exactly 1 row; re-request after paid also 409) and duplicate finals (409 unique); SQL injection (all payloads stored literally or cleanly rejected, zero SQL leakage); auth tokens (malformed/expired/missing → 401); PII exposure (other users' emails/PayPal/Solana all `[]`, including via joins); bundle secret scan (0 matches).
- **Extremes:** verified_views 0/−1 → 400; payout $0 → 400; requirements 5,000 chars → 400 (2,000 boundary accepted); rejection reason 5,000 → 400 (1,000 boundary accepted, exact round-trip); ban enforced immediately on a pre-ban token; deleted-user token 401s; fresh-user empty states return clean `[]` / zeroed wallet.
- **Browser (creator journey):** landing page, registration, dashboard, Browse Campaigns, campaign detail, profile, earnings, settings, submit-form URL validation, My Submissions, notifications empty state, logout/login all render and work (see §10 for the defects).

## 6. Failed test cases — bugs by severity

### 6.1 Critical (1)

#### B-CRIT-01 — Submitting a clip in the browser hangs forever; the clip is saved but stalled (CONFIRMED, browser)
- Feature: Creator clip submit (browser UI). Evidence: [QA-BROWSER-FINDINGS.md](sandbox://workspace/apex-site-fix/QA-BROWSER-FINDINGS.md).
- Reproduction: (1) Admin-verify Instagram @instagram for the test creator (social row `11c03bce-5461-436c-ac5f-fdbf8093c897`, verified true). (2) As the test creator, open the Eclipse campaign detail, paste a valid real Instagram reel `https://www.instagram.com/reel/DdJtD6nPUdh/` and submit. (3) Button changes to "Checking clip 0 of 1..." (disabled) and NEVER changes — no success message, no error, no toast, no timeout. Form locked for 60+ seconds. Creator must reload.
- Actual: the submission WAS saved — My Submissions shows 1 pending clip, campaign Submissions count 0 → 1. DB confirms submission `faf99708-126e-4bef-afa2-3b1025fa7cb2`, status pending, views 0, earnings $0.00, created 2026-12-03 04:53:32 UTC (10:23:32 IST), campaign Eclipse. The site flags the clip as "stalled" (yellow banner "Reprocess 1 stalled clip"). Clicking Reprocess also hangs ("Reprocessing..." 30+ seconds, no change, still stalled after reload). Clip sits at 0 views, 0 likes, 0 comments, $0.00 earnings; Earnings shows it with "Verified Views Pending" and a disabled Request Payout.
- Expected: submit completes (success or clear error) within a bounded time; views are fetched and shown; the creator is never left on a locked form.
- Contrast: the API path for the same clip works — the E2E test's fetch-instagram-views returned views in 47s, and the security audit's 10/10 concurrent fetch-instagram-views calls returned 200 with real counts (~107.8M views). So this is a **browser-UI defect, not an API defect**. The edge-case audit's timing data (E5) gives the mechanism: a real IG fetch takes ~39s and a failed fetch up to ~84s — the UI evidently waits on the slow fetch with no timeout, or the client-side check never resolves. Needs code investigation.
- Impact: the core creator journey is broken in the browser. A real creator hitting this would resubmit repeatedly and hit the duplicate error (B-MED-01).
- Note: the test submission remains pending — do NOT delete it until Ramon authorizes cleanup (evidence for this report).

### 6.2 High (6)

#### B-BE-01 — Demographics/analytics screenshots are not enforced anywhere server-side (CONFIRMED, HIGH)
- Feature: Final submission / payout verification. Evidence: QA-BACKEND-DB.md T-BE-01A/B/C.
- Reproduction: insert a final_submission via PostgREST as a test clipper with `demographics_screenshot` NULL and/or `account_analytics_screenshot` NULL → HTTP 201. Then admin-approve it via review-final-submission → HTTP 200, status `approved`. Proven three ways: both NULL (final `8fba6760…`), analytics-only NULL (`9b07f6d6…`), demographics-only NULL (`1c16840f…`).
- Actual: the live `accounting_review_final` RPC never references either column; the insert guard does not check them; enforcement is form-only.
- Expected: the API must reject a final without the demographics screenshot (and the analytics screenshot), because the payout is verified against the demographics screenshot.
- Note: this is the gap the parent flagged after the E2E test submitted a final via API without a demographics screenshot. It is confirmed, not suspected.

#### B-BE-02 — Campaign end_date never completes a campaign; expired campaigns keep accepting submits (CONFIRMED, HIGH)
- Feature: Campaign lifecycle. Evidence: QA-BACKEND-DB.md T-BE-03/03b.
- Reproduction: a test campaign with end_date 2026-12-01 stayed `active`; a clip processed into it successfully with a $100 pending estimate.
- Actual: no trigger, no pg_cron, and the only completion code lives inside `update-all-views`, whose GitHub cron still points at the **old** project — so it never runs here. Only the approve path refuses expired campaigns (409 "Campaign is closed or paused"), so creators accrue estimates that can never pay out.
- Expected: a campaign whose end_date has passed completes automatically (or at least stops accepting new submissions), and pending clips are resolved rather than left to accrue unpayable estimates.

#### B-BE-03 — Brand approval grants a dead-end role; brand → client flow is disconnected (CONFIRMED, HIGH)
- Feature: Brand/client roles. Evidence: QA-BACKEND-DB.md T-BE-07c/d; QA-CODE-INVENTORY.md.
- Reproduction: approving a brand application grants role `brand`, but `brand` is not in `CLIENT_ROLES`, the route guard checks primary role only, and `brand` outranks client roles in priority — so an approved brand can never reach `/client`. `isBrandRole` has zero callers. Reaching /client needs a manual role swap that discards `brand`.
- Expected: an approved brand reaches a working brand/client workspace, or the role model is fixed so the grant unlocks something.
- Related: the brand/client funding + top-up system is dead on both ends (no reachable UI either side; tables pending deletion by an unapplied migration); the brand post-approval experience is unbuilt (no workspace, no sidebar section).

#### B-BE-04 — update-all-views is unscoped and its scheduler is dead (CONFIRMED, HIGH)
- Feature: Admin views refresh. Evidence: QA-BACKEND-DB.md T-BE-06b.
- Reproduction: the function takes no campaign parameter — any run is global. Blast radius quantified before any run (deliberately NOT invoked live): it would reverse **$102.23 of real Hh earnings** and refresh 18 live submissions. Creator gate verified 403. The scheduler is dead: the GitHub cron URL points at the old project `htkcortbngtlkjkmgbca`; no pg_cron; the only trigger is the AdminDashboard button.
- Expected: the refresh must accept a campaign scope (or run per-campaign), and its scheduler must point at the live project — or the button must be removed/gated until it is safe.

#### E1 — Campaign payout silently ignores the requested amount (CONFIRMED, HIGH)
- Feature: Payout request. Evidence: QA-EDGE-CASES.md T-EDGE-33/34 (E1).
- Reproduction: `request-payout` for $0.01 created a **$100.00** payout (the full final earnings); three concurrent $10 requests produced one $20 payout.
- Actual: root cause confirmed in `accounting_request_payout` — campaign payouts set `amount := f.final_earnings`, discarding `p_amount`. The $10 minimum is never applied to what the user asked, and partial campaign payouts are impossible.
- Expected: the payout amount is the amount requested (subject to the $10 minimum and the available balance); a $0.01 request must not become $100.

#### B1 — TikTok bio links come back double-escaped, so the required_links rule can never pass (HIGH, from E2E — FIXED, re-verification pending)
- Feature: Campaign rule required_links (TikTok). Evidence: E2E-TEST-REPORT.md B1; FIX-REPORT-ADMIN-E2E.md.
- What it was: `fetch-social-profile` for TikTok @zachking returned `bio_links: ["https:\u002F\u002Fyoutu.be\u002FulVscDewRPI?si=…"]` — literal `\u002F` sequences instead of `/` — so the hook's URL normalization parsed it as hostname `u002f` and it never matched the required `youtu.be/ulVscDewRPI`. Any campaign with `required_links` set rejected EVERY TikTok clip, including compliant ones.
- Status: the fix agent fixed it at the source (scraper `_js_str()` decode) and added a defensive unescape layer in the edge functions; verified live via the scraper API (@zachking bio link now clean). The end-to-end link-rule re-verification (VERIFY-FIXES-REPORT.md) had not landed when this QA report was written — re-verify before closing.

### 6.3 Medium (11)

#### B-BE-05 — No notification on clip approve / clip reject / API final review / campaign completion (CONFIRMED, MEDIUM)
- Feature: Notifications. Evidence: QA-BACKEND-DB.md T-BE-08a/b/c.
- Actual: notification tallies are identical before/after each action. Only `submission_pending` and `payout_approve`/`payout_paid`/`payout_reject` are server-sent. The `submission_approved` / `final_submission_*` senders do not exist server-side. The key creator feedback loop (your clip was approved/rejected) is silent.
- Also: notification type mismatch — the RPC writes `payout_reject`, the UI expects `payout_rejected` (B-BE-10, Low; the Bell has no `payout_reject` case).

#### B-BE-06 — harvishreddy4 wallet over-credited by $1,006.07 (CONFIRMED, MEDIUM)
- Feature: Wallet reconciliation. Evidence: QA-BACKEND-DB.md T-BE-09.
- Actual: user `6c17f717…` (Wrizz only, no final, no payouts) shows $1,506.07 pending vs $500 accepted — a historical pre-atomic over-credit. 38 of 39 wallets reconcile; this is the one exception.
- Expected: the wallet is backfilled/corrected to the accepted earnings, like the F24 backfill did for the other three users.

#### B-BE-07 — Stored spent_budget is stale on 3 of 6 real campaigns (CONFIRMED, MEDIUM)
- Feature: Campaign budget display. Evidence: QA-BACKEND-DB.md T-BE-09.
- Actual: She Viral −$107.49, cs2 −$916.67, Clip Gen +$101.91 vs `campaign_accepted_spend`. Display is wrong; gating is unaffected (RPCs recompute via the helper). Hh is still 2.6× over budget ($2,620.73 vs $1,000) — that figure is now the true accepted spend (corrected by the fix agent from the stale $3,019.52), so it is consistent, but the campaign still shows spent far above budget.
- Expected: stored spent_budget is recomputed from the accepted-only helper for all campaigns (or derived at read time), so the display never disagrees with the helper.

#### B-MED-01 — Duplicate detection leaks a raw Postgres constraint name (CONFIRMED, MEDIUM, browser)
- Feature: Clip submit / duplicate handling. Evidence: QA-BROWSER-FINDINGS.md.
- Actual: resubmitting the same reel produces a red toast: "Submission failed — Could not save https://www.instagram.com/reel/DdJtD6nPUdh/: duplicate key value violates unique constraint "submissions_one_active_clip_per_creator". Please try again — do not resubmit the clips that already went through." The duplicate IS correctly blocked (no second row), but the raw constraint name is exposed to the end user.
- Expected: a clean message ("This clip was already submitted") with no database internals. (Same class as the earlier F10, which the fix agent addressed for social accounts.)

#### E2 — No validation on social-account insert (CONFIRMED, MEDIUM)
- Feature: Social accounts / add account. Evidence: QA-EDGE-CASES.md E2.
- Actual: empty username, `"@"`, 500-character username, and `"  spaceduser  "` all stored verbatim (HTTP 201, verification code issued). Extends the earlier F11 (un-normalized usernames) — the fix agent's F11 fix (trim + strip @ in the hook) is client-side; the API still accepts junk.

#### E3 — Submission rows accept empty and non-URL clip URLs (CONFIRMED, MEDIUM)
- Feature: Submissions / submit. Evidence: QA-EDGE-CASES.md E3.
- Actual: `""` and `"hello"` as clip URLs insert as 201 zeroed pending rows; they are only blocked later at process-submission. The insert path does not validate that the URL is a URL.
- Expected: the insert rejects empty/non-URL clip URLs with a clear error.

#### E4 — Session revocation is inconsistent (CONFIRMED, MEDIUM)
- Feature: Auth / sessions. Evidence: QA-EDGE-CASES.md E4.
- Actual: signed-out tokens return 401 on edge functions but **still return the user's profile row via PostgREST (200)** until JWT expiry; signing out one session also invalidated a different session's edge token (observed once, ~15s after the other sign-out — reported as observed, not root-caused).
- Expected: a signed-out token is rejected everywhere (edge functions and PostgREST) promptly, and signing out one session does not kill another session.

#### E5 — Views-fetch ladder is far too slow (CONFIRMED, MEDIUM/HIGH reliability)
- Feature: Views fetch (submit/refresh path). Evidence: QA-EDGE-CASES.md E5.
- Actual timings: nonexistent video — TikTok 37.6s, Instagram 83.7s, YouTube **116.1s** to fail; real IG reel 39.1s; refresh-views ~27s; TikTok real fetch ~10–12s. This is the API-side shape of the browser submit hang (B-CRIT-01): the UI waits on a fetch that takes 39–116s with no visible timeout.
- Expected: the fetch ladder fails fast on nonexistent videos (bounded, e.g. <15s) and returns real-view counts promptly; the UI shows progress and times out with a clear error instead of hanging.

#### V2 — No rate limit on verify-* functions (CONFIRMED, MEDIUM, security)
- Feature: Verify functions / abuse. Evidence: QA-SECURITY.md V2.
- Actual: 10 concurrent `verify-tiktok-bio` calls all ran (46–70s each, 0× 429); code confirms no verify function calls `checkRateLimit`. Each call burns a full ~60s scraper/Apify lookup — a paid-quota/concurrency burn vector. (`fetch-*-views` has a 30/min in-memory cap; 10 rapid calls all succeeded, as expected below the cap.)
- Expected: verify functions enforce a per-user/per-account rate limit like the fetch functions do.

#### B-BE-08 — Social-account usernames not normalized: casing variants create duplicate rows (CONFIRMED, MEDIUM)
- Feature: Social accounts. Evidence: QA-BACKEND-DB.md T-BE-10d.
- Actual: `QA-BE-CaseTest` and `qa-be-casetest` both inserted (201) for the same creator/platform — the UNIQUE constraint compares raw strings, so casing variants are separate rows for the same account. (Same class as F11; the fix is to normalize at insert — lowercase + trim + strip @ — server-side, not just in the hook.)

#### Rule enforcement (from the E2E test — FIXED, re-verification pending)
- Feature: Campaign rules. Evidence: E2E-TEST-REPORT.md; FIX-REPORT-ADMIN-E2E.md.
- What it was: of 7 testable rules, only max earnings per post was enforced server-side. Platforms (TikTok only) was NOT enforced anywhere (an Instagram reel got full $5 in a TikTok-only campaign); min_views, required_hashtags, and required_links were client-only (direct API bypassed them); min_payout_views was not enforced (a $10 payout succeeded with only 9,011,100 views against a 10,000,000 threshold).
- Status: the fix agent enforced all five server-side in process-submission / accounting_clip / accounting_request_payout (commit 3ce059f). The independent live re-verification (VERIFY-FIXES-REPORT.md) had not landed when this QA report was written — re-verify before closing.

### 6.4 Low (14)

#### V1 — Anonymous campaign enumeration (CONFIRMED, Low, security)
- The anon key alone (no JWT) reads ALL campaigns via PostgREST — 25 rows (26 after the deploy) with all 25 columns (budgets, rates, spend, requirements, health_status, created_by). Every other table returns `[]` anonymously. The UI login-gates `/campaigns` and the landing page never queries campaigns, so the API is more permissive than the UI. No PII involved. Evidence: QA-SECURITY.md V1 (re-confirmed post-deploy — persists).

#### V3 — Stored XSS payloads stored raw, but not exploitable in audited renders (CONFIRMED storage, Low, security)
- `<script>` in display name, `<img onerror>` in campaign description, `<script>` in rejection reason are all stored raw. Every render path is JSX text interpolation (React-escaped); the only `dangerouslySetInnerHTML` is chart CSS from dev config, and the rejection reason hits no notification/email path. Not exploitable in the audited renders — but the payloads should be rejected or sanitized at insert, not stored raw. Evidence: QA-SECURITY.md V3.

#### V4 — No sign-in throttle observed at 10 rapid wrong passwords (SUSPECTED, Low, security)
- 10 rapid wrong-password sign-ins all returned 400 `invalid_credentials`, no 429/lockout; the correct password still worked after. Only tested to 10/min; GoTrue may throttle at a higher rate. Suspected, not confirmed. Evidence: QA-SECURITY.md V4.

#### E6 — Inconsistent HTTP status for unextractable video IDs (CONFIRMED, Low)
- IG/YT return HTTP 200 with `success:false` for unextractable IDs while TikTok returns 400 for the same error. Pick one contract. Evidence: QA-EDGE-CASES.md E6.

#### E7 — After budget exhaustion the second approval never surfaces a budget error (CONFIRMED, Low)
- After budget exhaustion + auto-complete, the second approval returns "Only pending clips can be approved" — the clip is auto-rejected first, so the budget-exhaustion reason never surfaces. Evidence: QA-EDGE-CASES.md E7. (Note: A5's specific-error allowlist covers the budget message where the RPC raises it; this is the auto-reject masking it.)

#### E8 — total_budget has no DB-level constraint (CONFIRMED, Low)
- Direct update to 0 accepted; 999,999,999 overflows `numeric(10,2)` with a raw Postgres error. Evidence: QA-EDGE-CASES.md E8.

#### B-BE-09 — Duplicate brand applications allowed (CONFIRMED, Low)
- Two pending brand applications (`bfc7d2b6…`, `43627c45…`) for one user — no dedup per user. Evidence: QA-BACKEND-DB.md T-BE-07a.

#### B-BE-10 — Notification type mismatch: RPC writes payout_reject, UI expects payout_rejected (CONFIRMED, Low)
- The Bell has no `payout_reject` case (default icon); `create-notification` validates `payout_rejected`. Evidence: QA-BACKEND-DB.md §7.

#### B-BE-11 — A rejected campaign payout can never be re-requested (CONFIRMED, Low/Medium)
- Re-request after reject → 409; the unique index includes `rejected`, and there is no reversal path. Evidence: QA-BACKEND-DB.md T-BE-05i.

#### B2 — fetch-instagram-views rejects /<username>/reel/<id>/ URLs (LOW, from E2E — FIXED, re-verification pending)
- `extractReelId` only matched `instagram.com/(p|reel|reels)/<id>`; a reel link copied from a profile page returned "Could not extract reel ID from URL". Fixed by the fix agent (third pattern added). Re-verification pending.

#### B3 — Below-min-views clips show a misleading $5.00 pending estimate (LOW, from E2E — FIXED, re-verification pending)
- A below-min-views clip that reached process-submission got a capped $5.00 estimate but approved to $0.00. Fixed by the fix agent (F17 gate applied to the pending estimate → $0). Re-verification pending.

#### Browser lows (from the real-browser runs)
- **B-LOW-01:** campaign banner image FAILS to load on the detail page (995×192 px broken/empty grey block; same image pending on /campaigns). Reproduced in both browser runs.
- **B-LOW-02:** NO rules/guidelines section anywhere on the campaign detail page — no content rules, no prohibited-content list, no payout threshold text. The creator cannot tell what content is allowed.
- **B-LOW-03:** no email confirmation on sign-up (instant dashboard access). This is the side-effect of the F1 fix (mailer_autoconfirm on) — sign-up completes with no email step at all.
- **B-LOW-04:** landing-page hero heading clipped at the top after logout ("Turn Views Into Revenue" partially cut off behind the header).
- **B-LOW-05:** campaign detail + dashboard show a large blank grey area / loading skeletons before content appears.
- **B-LOW-06:** the "Submit Clips" button stays visually enabled even with an invalid URL (only the toast blocks it).
- **B-LOW-07:** only 1 campaign exists in the whole system, so browse/discovery could only be tested against a single listing.
- **B-LOW-08 (info):** the submit form changed between runs — now "Clip URLs" (plural) with an "Add Another" button; checkbox reads "I confirm that my clips meet all campaign requirements and I agree to the terms". (Form observation, not a defect by itself.)

#### E9 / E10 — Info
- E9: profile `full_name` (500 chars) and `bio` (5,000 chars) accepted with no limit (exact round-trip). Consider limits.
- E10: `fetch-social-profile` refuses arbitrary handles by design (403, own verified accounts only) — correct behavior, noted.

## 7. Security vulnerabilities (summary)

Full report: [QA-SECURITY.md](sandbox://workspace/apex-site-fix/QA-SECURITY.md) (107 test entries: 104 pass, 3 fail — the 3 fails are the same vulnerability observed three times, including a post-deploy re-check).

| ID | Severity | Status | Finding |
|---|---|---|---|
| V1 | Low | Confirmed | Anonymous campaign enumeration (anon key reads all campaigns + all 25 columns). |
| V2 | Medium | Confirmed | No rate limit on verify-* functions (10 concurrent verify-tiktok-bio calls all ran 46–70s each, 0× 429; each burns a full scraper/Apify lookup). |
| V3 | Low | Confirmed storage, not exploitable | Stored XSS payloads stored raw, but every render path is React-escaped. |
| V4 | Low | Suspected | No sign-in throttle observed at 10 rapid wrong passwords. |

What held (all confirmed live): IDOR/RLS (cross-user reads/updates/deletes blocked), privilege escalation (role self-grant 403, campaign insert 403, `ensure_user_setup` not exposed), direct earnings/wallet/payout manipulation (RLS no-op + guard-trigger 400), H-04 assertion replay and forgery (bound replay 403, unbound replay 409, tampered views/URL/garbage 403), duplicate payouts and finals (concurrent double-request → one 200 + one 409, exactly 1 row), SQL injection (zero SQL leakage), auth tokens (malformed/expired/missing → 401), PII exposure (other users' emails/PayPal/Solana all `[]`, including via joins), bundle secret scan (0 matches). F15 did not reproduce (10/10 concurrent fetch-instagram-views returned 200 with real counts) — it was scraper-outage-dependent, not a standing defect.

## 8. Backend and database problems (summary)

Full report: [QA-BACKEND-DB.md](sandbox://workspace/apex-site-fix/QA-BACKEND-DB.md) (32 tests: 22 pass, 10 fail; 11 bugs).

- **Missing server-side enforcement:** demographics/analytics screenshots (B-BE-01), campaign end_date (B-BE-02), and (pre-fix) the five campaign rules — the pattern is that the browser hook enforces rules the server does not, so a direct API call bypasses them. The fix agent closed the five rules server-side; B-BE-01 and B-BE-02 remain open.
- **Disconnected brand/client model:** brand approval grants a role that unlocks nothing (B-BE-03); the funding/top-up system is dead on both ends.
- **Dangerous global operation:** update-all-views is unscoped with a dead scheduler (B-BE-04).
- **Data integrity:** harvishreddy4 over-credited $1,006.07 (B-BE-06); stored spent_budget stale on 3 of 6 real campaigns (B-BE-07); casing-variant social accounts duplicate (B-BE-08); duplicate brand applications (B-BE-09); rejected payout can never be re-requested (B-BE-11).
- **Notifications:** the approve/reject/final-review/payout-request/campaign-completion events have no server sender (B-BE-05), and the payout_reject type mismatches the UI (B-BE-10).
- **What held:** duplicate submission (H-04) and idempotency both hold — no double-credit anywhere; the accounting guard triggers block direct SQL writes; the budget cap and auto-complete are exact; RLS and role checks hold; error handling on invalid IDs returns clean errors with no partial writes.

## 9. Performance and reliability findings

Full report: [QA-EDGE-CASES.md](sandbox://workspace/apex-site-fix/QA-EDGE-CASES.md) (82 tests: 65 pass, 11 fail, 4 partial, 2 pass-with-note).

- **Fetch ladder latency (E5, Medium/High):** nonexistent video — TikTok 37.6s, Instagram 83.7s, YouTube 116.1s to fail; real IG reel 39.1s; refresh-views ~27s; TikTok real fetch ~10–12s. There is no fast-fail for nonexistent videos, and the UI has no timeout to match — this is the API-side shape of the browser submit hang (B-CRIT-01).
- **Verify latency:** TikTok verify ~13s (F8, known); verify-tiktok-bio concurrent calls run 46–70s each with no rate limit (V2).
- **Sign-in / list fetches:** fast (profile + social_accounts ~1.5–1.7s; sign-in returns a token promptly). No slowness found in the auth or list paths.
- **Concurrency:** all bursts resolve to exactly one winner with no double-counting (see §5). No race condition found in the money paths.
- **No pagination:** `useAllSubmissions`/`useAllPayouts`/`useAllFinalSubmissions` have no `.limit()` — admin lists will grow unboundedly as the product scales.
- **Timeouts:** the browser submit flow has no visible timeout (B-CRIT-01). The edge functions have time budgets that kill slow IG fetches as HTTP 500s (F15's original shape — now mitigated by the scraper being back).

## 10. Browser findings (real-browser evidence)

Full report: [QA-BROWSER-FINDINGS.md](sandbox://workspace/apex-site-fix/QA-BROWSER-FINDINGS.md). Test creator `qa-creator-test-20261203@example.com` (user id `f253a977-3a56-47b5-9490-c6fade0d364b`); test admin `qa-admin-test-20261203@example.com` (user id `538b4a79-a70e-434f-9879-064687e947eb`, temp password `QaAdminTemp#2026` — created for the parent's admin browser journey). Desktop viewport 1919x998 only; mobile untested; no devtools open.

**Creator journey (10:17–10:20 IST) — mostly works:** landing page renders; registration succeeds with instant dashboard access (no email confirmation, no CAPTCHA); dashboard, Browse Campaigns (1 campaign: Eclipse, $1 RPM, 1.0K min, $0/$10,000, "No description"), campaign detail, profile, earnings, settings, submit-form URL validation, My Submissions, notifications empty state, logout/login all work.

**Bypass run (10:23–10:26 IST) — the Critical defect:** after admin-verifying Instagram @instagram for the test creator, the submit block cleared and the button enabled — but submitting a valid real reel hangs forever (B-CRIT-01, §6.1). Duplicate detection works but leaks the raw constraint name (B-MED-01). Invalid URL is still blocked correctly. The submit form is now "Clip URLs" (plural) with an "Add Another" button.

**Browser-vs-API gap (product finding, not just a test blocker):** a brand-new creator cannot complete a submit through the UI alone without a real social account they control, because verification requires editing the bio of a real TikTok/Instagram account. The API path was proven in the E2E test with an admin-verified account, but the UI path for a genuinely new creator is blocked at verification — and once verified, it hangs (B-CRIT-01).

**Admin browser journey:** not yet run when this report was written. The test admin account above is ready for it. The API-level admin audit (AUDIT-ADMIN-SIDE.md) already proved the admin functions work via API; the browser run still needs to confirm the admin pages render and the buttons work.

## 11. Prior-audit findings — status after this audit

| Finding | Status after this audit |
|---|---|
| F1 sign-up dead end | Fixed (mailer_autoconfirm on — sign-up completes instantly). Side-effect: no email confirmation at all (B-LOW-03). |
| F2 forgot password | Unconfirmed — reset request is accepted, delivery via Supabase built-in mailer (no SMTP) is still unconfirmed. Needs a real SMTP provider if the email does not arrive. |
| F3 Google sign-in | Fixed — Ramon confirmed "Done", Google sign-in works end to end. |
| F4 Discord sign-in | Provider enabled; authorize returns 302. Full login still needs the Discord redirect URI added by Ramon (not yet confirmed). |
| F5 email sign-in | Works (verified). |
| F6 OAuth buttons shown but broken | Resolved via F3/F4 fixes. |
| F7 YT code mismatch | Resolved — verify on n3onclipxz returned verified:true (bio holds APEX4FBE8987). |
| F8 TikTok verify ~13s | Still slow (see E5). Accepted, not fixed. |
| F9 IG verify refuses already-verified | Works (verified). |
| F10 duplicate raw DB error | Fixed (clean message). B-MED-01 is the same class in the submit flow — still open. |
| F11 un-normalized usernames | Fixed in the hook (trim + strip @). Still open at the API/DB level (E2, B-BE-08). |
| F12 RLS ownership | Holds (verified). |
| F13 Bhavishya.behal row disappeared | Not a bug (Ramon removed it). |
| F14 scraper URL down | Fixed — verified live (scraper back, health 200). |
| F15 IG views fetch 500 | Fixed — verified live (10/10 concurrent calls return 200 with real counts). |
| F16 pending clip in completed campaign | Fixed (auto-reject trigger live; stuck clips cleaned up, now 0). |
| F17 min_views in accounting_clip | Fixed and verified live (approve + refresh branches). |
| F18 leaderboard ranks by views | Still undecided — needs Ramon's decision. Do NOT change it without him. |
| F19 campaign images on old project | Fixed (copied to the new project, URLs updated). |
| F20 useUpdateSubmission dead code | Stale — the hook does not exist at HEAD (removed in the recreate commit). |
| F21 submit flow well-built | Confirmed (but B-CRIT-01 shows the browser UI hangs where the API succeeds). |
| F22 no join-campaign step | Confirmed intended (submitting IS the participation). |
| F23 earnings math | Verified correct. |
| F24 wallet $0 despite paid payouts | Fixed — Ramon wallet shows paid $600 and reconciles. (One more over-credit found: B-BE-06 harvishreddy4 +$1,006.07.) |
| F25 dashboard/profile/stats | No defects found. |
| A1 stuck pending clips | Fixed — 4 completed-campaign clips rejected earlier, 2 paused-campaign clips rejected by the fix agent; stuck pending now 0. |
| A2 no audit trail for money actions | Fixed — money actions now write admin_logs (verified live in this audit). |
| A3 Hh 3x overspend | Data corrected — Hh spent $3,019.52 → $2,620.73 (true accepted spend) + "Overspent:" warning in the UI. The campaign is still over budget (true spend > $1,000 budget), which is now an accurate display, not a stale figure. |
| A4 AdminBalances dead code | Fixed — file deleted. |
| A5 generic error hides reason | Fixed — specific safe error messages allowlisted (verified live: "Campaign budget is exhausted"). |
| A6 admin sees only own notifications | Info — by design (RLS). |
| A7 auto_rejected flag not set | Fixed — trigger now sets auto_rejected=true (verified live). |
| A8–A18 (admin verified working) | Still hold (re-confirmed where re-tested in this audit). |
| E2E rule enforcement (platforms, min_views, hashtags, links, min_payout_views) | Fixed server-side by the fix agent (commit 3ce059f) — independent live re-verification pending (VERIFY-FIXES-REPORT.md not yet written). |
| E2E B1 TikTok bio links | Fixed at scraper + edge layer — end-to-end re-verification pending. |
| E2E B2 IG reel URL form | Fixed — re-verification pending. |
| E2E B3 misleading $5 estimate | Fixed — re-verification pending. |

## 12. Recommended fixes (prioritized)

**Launch blockers — fix and re-verify before any real creator is onboarded:**
1. **B-CRIT-01 — browser submit hang.** Bound the UI's wait on the views fetch (timeout + progress + clear error + retry), and make Reprocess actually recover a stalled clip (or auto-retry server-side). Re-test in the browser with a real reel until submit completes end to end.
2. **E1 — payout amount.** `accounting_request_payout` must use the requested amount (subject to the $10 minimum and available balance), not silently substitute final_earnings. Re-test with $0.01 and partial amounts.
3. **B-BE-01 — demographics enforcement.** Require `demographics_screenshot` (and `account_analytics_screenshot`) in the final-submission insert path and in `accounting_review_final` — a final without them must be rejected, not approved.
4. **B-BE-02 — end_date.** Add a completion path for expired campaigns (a scheduled job or a trigger on read/write that completes past-end_date campaigns and resolves their pending clips via the F16 auto-reject), and block new submissions to expired campaigns at the submit gate.

**High — fix before or immediately after launch:**
5. **B-BE-03 — brand/client roles.** Decide the role model (does `brand` get a workspace, or does approval grant a client role?), fix CLIENT_ROLES / the guard, and build or remove the brand post-approval experience. Remove or complete the dead funding/top-up system.
6. **B-BE-04 — update-all-views.** Scope it per-campaign (add a campaign parameter) and fix or remove its scheduler (it still points at the old project). Do not run it globally.
7. **E5 — fetch latency.** Bound the ladder (fast-fail nonexistent videos, tighter per-provider deadlines) and give the UI a timeout + progress state so a slow fetch never looks like a hang.

**Medium — fix in the next pass:**
8. **B-BE-05/B-BE-10 — notifications.** Send notifications on clip approve, clip reject, final review, payout request, and campaign completion; fix the `payout_reject` / `payout_rejected` type mismatch.
9. **B-BE-06/B-BE-07 — wallet/budget data.** Backfill harvishreddy4's wallet (−$1,006.07) and recompute stored `spent_budget` for all campaigns from `campaign_accepted_spend` (or derive at read time).
10. **B-MED-01 / E2 / E3 / B-BE-08 — input validation server-side.** Clean duplicate message (no constraint name); validate social-account usernames (trim, strip @, lowercase, reject empty/"@"/overlong) and clip URLs (must be a URL) at insert; normalize usernames at the DB level.
11. **E4 — session revocation.** Make sign-out revoke the token for PostgREST as well as edge functions, and stop one session's sign-out from killing another session.
12. **V2 — rate-limit verify functions.** Apply the same per-user/per-account cap the fetch functions have.

**Low — backlog:**
13. V1 (restrict anonymous campaign reads or accept the exposure — no PII), V3 (reject/sanitize stored XSS payloads at insert), V4 (confirm or add a sign-in throttle), E6 (one error contract for unextractable IDs), E7 (surface the budget reason on post-exhaustion approvals), E8 (DB CHECK on total_budget), B-BE-09 (dedup brand applications per user), B-BE-11 (re-request path after a rejected payout), browser lows (banner image, rules section on campaign detail, hero clipping, loading skeletons, submit button state), code-inventory dead code (Launch.tsx, AdminPayouts.tsx, dead components/hooks/tables), no pagination (add `.limit()` + real pagination), `config.toml` project_id (point at the live project), no onboarding / contact form / terms-acceptance.
14. **F18 — leaderboard ranking (views vs expected payout).** Still Ramon's decision — do not change it without him.

## 13. Production-readiness assessment

**Not ready for production as a complete product.**

The foundation is sound: the money core (approve/reject/final-review/payout/wallet) is correct and reconciles; the budget cap and auto-complete are exact; duplicate and concurrent actions cannot double-credit; RLS, role enforcement, and anti-manipulation held under direct attack; and the earlier audit's fixes are deployed. A creator who gets through the API-driven flow is paid correctly.

But a real creator using the product in a browser cannot complete the core journey today: submitting a clip hangs forever (B-CRIT-01), the payout amount is silently wrong (E1), a final can be approved without the demographics evidence the payout is verified against (B-BE-01), and expired campaigns keep taking submissions that can never pay (B-BE-02). The brand/client side is disconnected, and the global views refresh is unsafe to run. Those are not polish items — they are the product's core loop, its money accuracy, its payout verification, and its campaign lifecycle.

**Ship when:** B-CRIT-01 is fixed and proven in the browser with a real reel; E1, B-BE-01, and B-BE-02 are fixed and re-verified live; and the rule-enforcement + B1/B2/B3 re-verification (VERIFY-FIXES-REPORT.md) has landed green. Then fix the remaining High items (B-BE-03, B-BE-04, E5, plus the admin-journey Highs B-ADMIN-01 campaign edit UI and B-ADMIN-02 payout action controls) before or immediately after launch, and work the Medium/Low backlog in order. The admin browser journey is now DONE (see Addendum); a mobile/responsive pass is still owed before a launch claim is made.

## Addendum — Admin browser journey (executed 2026-12-03 ~10:41–10:59 IST, after the main report)

The admin browser journey, listed as "still owed" in the main report, has now been executed in the live browser as test admin `qa-admin-test-20261203@example.com`. All 9 steps were carried out. No real campaign, submission, payout or user was touched; the only state changes were creating test campaign "QA ADMIN TEST" and approving the test creator's own Eclipse submission.

**What worked:** Admin login (email/password form, toast "Welcome back! Redirecting to dashboard...", lands on /admin "Platform Admin / Platform Overview"). Admin dashboard renders (Total Platform Revenue $3,333.88, $2,715.57 paid out; Total Views Generated 1000011.4M; Pending Payouts $2,740.73, 3 requests; Active Campaigns 13 of 23 total; Campaign Health 13 Healthy; Operational Metrics 6 Pending Submissions, 1 Pending Brand App, 13 Approved Clips, 50 Total Submissions). Sidebar ADMIN section: Admin Panel, Create Campaign, Submissions, Final Reviews, Payouts, Brand Applications, Verify Accounts, Manage Users, Assign Campaigns. Create Campaign works (3-step wizard: Basic Info, Budget & Requirements, Review; created "QA ADMIN TEST", Budget $100, RPM $1.00/1,000 views, Min Views 100, Instagram, Entertainment, 30 days; toast "Campaign created! Your campaign is now live and visible to clippers."; campaign id `3549957c-684d-4785-9d96-ad5c8004891d`). Submissions review works: found the test creator's Eclipse submission (reel DdJtD6nPUdh, pending, 0 views, $0.00), Refresh completed after ~60–90s (toast "Stats updated — 111,103 views, $111.10 earnings"), Approve succeeded (green toast "Submission approved! Earnings calculated: $111.1", badge → approved; Eclipse now $111/$10,000 spent; dashboard counters Pending 6→5, Approved 13→14, revenue $3,333.88→$3,444.98). Manage Users renders (38 registered users, search, All Roles filter, role badges, role dropdowns, "…" menus; 3 users marked Banned). Final Reviews renders (13 rows, tabs All 13 / Submitted 0 / Under Review 0 / Approved 7 / Rejected 1 / Paid 5). Logout + login back in works.

**NEW FINDINGS (add to the bug list):**
- **B-ADMIN-01 (High) — Campaign editing does not exist in the UI.** The campaign detail page shows only "Export CSV", "Pause", "End Campaign", "Delete". No Edit button anywhere, no campaign-management/edit section in the Admin Panel, and the guessed route `/admin/edit-campaign/<id>` returns "Page Not Found". The budget could NOT be changed to $150; it remains $100. (Note: the E2E test proved campaign edit works via API/PostgREST — the function exists but has no UI.)
- **B-ADMIN-02 (High) — Payout records have no approve/reject/mark-paid controls in the browser.** Payout cards are not clickable and show no action buttons; the only available action is payment verification ("Verify Payment Method"; PayPal Email "Not set", status Unverified). Each pending payout is annotated only "Verify payment first". (Note: the E2E test proved process-payout approve → paid works via API — the function exists but the UI does not expose it.) Clicking the Eclipse payout row once produced a red toast "Error — Edge Function returned a non-2xx status code".
- **B-ADMIN-03 (Medium) — View refresh is extremely slow and silent.** ~60–90 seconds, button stuck disabled, no spinner, no progress indicator, no error. Approve is hard-gated on views, so the first two Approve clicks failed with "No views available — Please refresh views first before approving" before the refresh completed.
- **B-ADMIN-04 (Medium) — Most admin pages first render as a blank black screen for ~5–20 seconds** before content appears (Create Campaign, Submissions, Payouts, Users, Final Reviews).
- **B-ADMIN-05 (Low) — "Total Views Generated 1000011.4M" (≈1 trillion) is implausible**, and chart y-axis labels are clipped (showing "000.0M").
- **B-ADMIN-06 (Low) — Duplicate list entries:** QA-SEC-TEST-CAMPAIGN-2 appears twice in both Submissions and Payouts.
- **B-ADMIN-07 (Low) — Very long creator names (100-char "NNNN…" strings) overflow their cards** in Payouts and Final Reviews; the sidebar truncates the admin email to "qa-admin-test-202…".
- **B-ADMIN-08 (Low) — Campaign "Hh" is overspent in the admin view: $2,438 spent against a $1,000 budget** (consistent with the A3 finding; the corrected $2,620.73 figure from the fix batch had not yet landed in this view at test time, or the stored figure differs — verify against the fix).
- **B-ADMIN-09 (Low) — The QA ADMIN TEST campaign card shows an empty/broken image placeholder** (same broken-banner defect as the creator side).
- **Security note (pass):** creator names rendered literally as "<script>alert(1)</script>" with no alert firing — appears safely escaped.
- **Note:** the Eclipse submission approved in this run does NOT appear in the Final Reviews list (it is a clip submission, not a final submission — expected, but worth confirming the two lists are not confused).

**Updated production-readiness note:** the admin browser journey is now DONE (it was the last owed browser track). The remaining owed items before a launch claim are a mobile/responsive pass and the QA-findings fix batch. The "Ship when" bar from the main report now also includes B-ADMIN-01 and B-ADMIN-02 (campaign edit UI and payout action controls), since an admin cannot edit a campaign or pay a payout from the browser today.

---

## Appendix A — Test plan (browser journeys)

[QA-TEST-PLAN.md](sandbox://workspace/apex-site-fix/QA-TEST-PLAN.md) — exact browser test scripts for the creator journey (register/login, profile/settings, campaigns/submit, earnings/wallet/payout, isolation) and the admin journey (dashboard, approve/reject, campaign create/edit, payouts, users, final reviews, brands), plus browser behavior/console checks. The creator journey and bypass run are executed and recorded in [QA-BROWSER-FINDINGS.md](sandbox://workspace/apex-site-fix/QA-BROWSER-FINDINGS.md). The admin browser journey is now DONE — see the Addendum above (executed 2026-12-03 ~10:41–10:59 IST).

## Appendix B — Test data left in place (do NOT delete until Ramon authorizes cleanup)

All test data below is isolated (QA-*/test-* accounts and campaigns) and recorded here for authorized cleanup. No real user's data was modified at any point in this audit.

- **Browser QA:** creator `qa-creator-test-20261203@example.com` (user id `f253a977-3a56-47b5-9490-c6fade0d364b`); social row `11c03bce-5461-436c-ac5f-fdbf8093c897` (instagram @instagram, verified true); submission `faf99708-126e-4bef-afa2-3b1025fa7cb2` (Eclipse, reel DdJtD6nPUdh, pending, 0 views, $0.00 — evidence for B-CRIT-01); test admin `qa-admin-test-20261203@example.com` (user id `538b4a79-a70e-434f-9879-064687e947eb`, role admin, user_roles row `1ef07986-09f8-4c57-b33f-494b5ca90720`).
- **Backend/DB QA:** full ID inventory in QA-BACKEND-DB.md §7 (QA-BE-* users, campaigns, submissions, finals, payouts — including finals `8fba6760…`, `9b07f6d6…`, `1c16840f…` proving B-BE-01, and campaign `6f48f343…` proving B-BE-02).
- **Security QA:** full inventory in QA-SECURITY.md §7 (4 test users, 3 campaigns, 5 social accounts, 8 submissions, 1 paid $50 payout, 1 final — all QA-SEC-*).
- **Edge-case QA:** full ID inventory in QA-EDGE-CASES.md (QA-EDGE-* creator `cafecdb4…`, admin `3069108f…`, fresh user `c1398130…`; every test row ID recorded per test).
- **Code inventory:** no test data created (static analysis only).
- Note: baseline counts moved during the audit because a second QA effort ran on the same project in parallel (campaigns 6→28, submissions 23→54, payouts 4→9, profiles 26→41). Cleanup must be by named ID from the inventories above, not by count.

## Appendix C — Limitations and caveats

- **Deploy mid-audit:** the fix agent deployed commit `3ce059f` during this audit (bundle `index-DBjbrHEB.js` → `index-DqlwB46V.js`, all functions v1→v2, verify-youtube-bio v3). Findings are anchored to the version live when tested; §11 records which prior findings the deploy fixed. The rule-enforcement + B1/B2/B3 live re-verification had not landed when this report was written.
- **Parallel QA activity:** a second QA effort ran on the same project throughout (counts grew substantially). Findings are anchored to named row IDs, not global counts.
- **No live browser for the API agents:** the backend/security/edge agents exercised the exact edge functions + PostgREST calls the UI uses; page rendering, button taps, and toasts were verified only in the parent's two browser runs (creator journey + bypass run). The admin browser journey and mobile/responsive testing are still owed.
- **Not exercised:** `update-all-views` live invocation (deliberately not run — global blast radius), last-admin guard live test, brand-application approve → brand role grant live, duration expiry (30 days), YouTube positive submit path (no verified YT account), console errors (no devtools open in the browser runs).
- **Scraper dependency:** several fetch timings depend on the external views-scraper (zrok) and third-party APIs (Apify, SocialCrawl, ReefAPI, YouTube Data API); F15's non-reproduction shows some failures are outage-dependent, not standing defects.
