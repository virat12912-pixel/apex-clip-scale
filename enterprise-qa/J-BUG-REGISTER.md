# Bug Register — Apex Clip Scale Enterprise QA

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Version anchors: git HEAD `3ce059f`, live bundle `index-DqlwB46V.js` (md5 `ce0db237…`) at audit start. A fix deploy (DB migration `20261203110000_qa_backend_sql_fixes.sql` + edge-function redeploys) landed mid-audit ~05:57–06:05 UTC; every entry is marked pre/post-fix where the deploy changed the verdict.
- Sources: first audit (QA-AUDIT-REPORT.md, 1 Critical / 6 High / 11 Medium / 14 Low) + this enterprise audit's 8 workstreams (B-FEATURE-COVERAGE, FAILURE-RECOVERY, H-DATABASE-BACKEND, I-UIUX, TEST-COVERAGE, G-PERFORMANCE-SCALABILITY, F-SECURITY, E-FINANCIAL-INTEGRITY). IDs keep their source prefix (B-*, E*, V*, F*, A*, U-HIGH-*, H-DB-*, V-SEC-*, FIN-*, FR-NEW-*, B-ADMIN-*).

## Critical (1 — carried from first audit, still open)

| ID | Finding | Reproduction | Expected vs actual | Status |
|---|---|---|---|---|
| B-CRIT-01 | Submitting a clip in the browser hangs forever; clip saved but stalled | Admin-verify IG @instagram for test creator; submit real reel `instagram.com/reel/DdJtD6nPUdh/` to Eclipse | Expected: submit completes with success/error in bounded time. Actual: button stuck on "Checking clip 0 of 1…" 60+ s, no toast/timeout; submission saved (pending, 0 views, $0.00, `faf99708…`); site flags it "stalled"; Reprocess hangs the same way | OPEN. The timeout fix (60s/attempt ×2, 60s process) is in code and the live bundle, but `CampaignDetail` never passes the hook's `onStage` callback, so the button still reads "Checking clip 0 of 1…" for the whole ~2-min wait (U-HIGH-05). Needs one live browser run to close. |

## High

| ID | Finding | Reproduction | Expected vs actual | Status |
|---|---|---|---|---|
| FIN-02 | A paid global payout permanently blocks all future final reviews and clip reversals for that user | Pay a global payout, then submit a final or reverse a clip for the same user | Expected: future finals/reversals work. Actual: `Cannot reconcile analytics…` / `Cannot reverse clips…` guards match any paid payout with `campaign_id IS NULL` regardless of campaign | OPEN. Pre-existing since original migration; latent while FIN-01 kept global payouts broken. Now that global payouts work, the first real global payout bricks that user's future finals. |
| U-HIGH-01 | All 4 real campaign images are dead | Curl any live campaign `image_url` | Expected: image loads. Actual: every URL returns `NoSuchKey` — rows still point at old project `htkcortbngtlkjkmgbca`; no copy on the live project. The F19 fix did not survive the recreate. No `onError` fallback in code, so dead URLs render broken blocks | OPEN |
| U-HIGH-02 | Blank black screen on admin pages | Open any lazy admin route | Expected: skeleton/loading state. Actual: `<Suspense fallback={null}>` around all 12 lazy admin routes — blank black screen 5–20 s. Root-causes B-ADMIN-04 | OPEN |
| U-HIGH-03 | Payout controls exist only in unrouted dead code | Open /admin/payouts | Expected: Approve/Reject/Mark-paid buttons. Actual: `AdminPayouts.tsx` (with those controls) is imported nowhere; `/admin/payouts` renders `AdminCampaignPayouts`, which has only "Verify Payment". Root-causes B-ADMIN-02 | OPEN |
| U-HIGH-04 | Approved brand dead-ends | Approve a brand application, follow "Go to Dashboard" | Expected: brand workspace. Actual: lands on creator dashboard; `brand` is in no role workspace (B-BE-03 UI side) | OPEN |
| U-HIGH-05 | Submit still looks hung (B-CRIT-01's UI half) | Submit a real reel in the browser | Expected: progress stages shown during the ~2-min wait. Actual: `CampaignDetail` never passes the hook's `onStage` callback, so the button reads "Checking clip 0 of 1…" the whole time | OPEN — needs live browser verification |
| B-BE-02 | Campaign end_date never completes a campaign | Campaign with end_date 2026-12-01 stays `active`; clip processes into it with a $100 estimate that can never pay | Expected: expired campaigns complete and stop accepting submits. Actual: no trigger/cron; `complete_expired_campaigns()` exists but nothing invokes it; the only completion code is in `update-all-views`, whose scheduler points at the old project | OPEN |
| B-BE-03 | Brand approval grants a dead-end role | Approve a brand application | Expected: approved brand reaches /client. Actual: `brand` is not in CLIENT_ROLES, outranks client roles, `isBrandRole` has zero callers | OPEN |
| B-BE-04 | update-all-views unscoped, scheduler dead | Read the function + cron | Expected: per-campaign scope, live scheduler. Actual: any run is global (would reverse $102.23 of real Hh earnings); GitHub cron points at old project; no pg_cron | OPEN |
| E1 | Campaign payout silently ignores the requested amount | Request a $0.01 or partial payout | Expected: payout = requested amount (subject to $10 min + balance). Actual (pre-fix): $0.01 → $100.00 payout | FIXED mid-audit (live DB migration). Re-verified: $0.01 → 409 "Minimum payout is $10"; $60 > $50 → 409 "Insufficient available balance"; $10 partial → exactly $10.00 |
| B-BE-01 | Demographics/analytics screenshots not enforced server-side | Insert a final with NULL screenshots → 201; admin-approve → 200 | Expected: API rejects finals without the screenshots | FIXED mid-audit (verified live: enforced at insert + review) |
| FIN-01 / FR-NEW-1 | Every global payout failed | Request any global payout | Expected: payout created. Actual (pre-fix): 6/6 attempts died with generic "Accounting operation failed" (Postgres 42702, ambiguous `sum(amount)` in `accounting_request_payout`) | FIXED mid-audit (live function now qualifies `sum(pay.amount)`; global $10 → 200, walks to paid) |
| B1 | TikTok bio links double-escaped, required_links can never pass | fetch-social-profile for @zachking | Expected: clean bio link. Actual (pre-fix): `https:\u002F\u002F…` | FIXED (scraper + edge layer; @zachking returns clean link live) |

## Medium

| ID | Finding | Status |
|---|---|---|
| V-SEC-1 | SVG stored-XSS via public avatars bucket — SVG with `onload="alert(1)"` accepted (200), served as `image/svg+xml` with handler intact; all 3 buckets have `allowed_mime_types: null`, no server-side type check | OPEN |
| V-SEC-3 | Fetch-views 30/min cap does not trip under concurrency — 35 concurrent calls 0× 429; 60 sustained at ~1/s 0× 429; per-instance in-memory buckets, effectively uncapped | OPEN |
| FR-NEW-2 | A signed-out token can still WRITE via PostgREST — after logout, `POST /submissions` returned 201 and created a real pending row (1-hour JWT lifetime) | OPEN |
| H-DB-01 | service_role can directly mutate a *pending* submission's views/earnings via PostgREST (200, verified then restored); guard doesn't object to pending-row metric changes | OPEN |
| H-DB-02 | Any admin can fabricate `admin_logs` rows via PostgREST (201; probe row left in place, labelled) | OPEN |
| H-DB-03 | Banned creators can still submit clips (201) — INSERT policy has no `is_banned` check; `accounting_clip` has no ban check either | OPEN |
| H-DB-04 | Creators can submit into paused/private campaigns (201) — `guard_submission_campaign_open()` is `SECURITY INVOKER`, RLS-blind; no campaign-status check in the INSERT policy | OPEN |
| E5 | Views-fetch ladder far too slow — nonexistent video TikTok 37.6s / IG 83.7s / YouTube 116.1s to fail; real IG reel 39.1s; `fetch-social-profile` success path 35.03s; ownership rejection comes after the full ladder (~36s before 403) | OPEN |
| V2 | No rate limit on verify-* functions — 10 concurrent verify-tiktok-bio calls all ran 46–70s, 0× 429; each burns a full scraper lookup | OPEN |
| B-MED-01 | Duplicate detection leaks a raw Postgres constraint name to the user (`submissions_one_active_clip_per_creator`) | OPEN |
| E3 | Submission rows accept empty and non-URL clip URLs (`""` and `"hello"` insert as 201 zeroed pending rows) | OPEN |
| E4 | Session revocation inconsistent — signed-out tokens return 401 on edge functions but still read via PostgREST (200) until JWT expiry; one session's sign-out killed another session's edge token (observed twice) | OPEN (extended by FR-NEW-2, V-SEC-2) |
| B-BE-05 | No notification on clip approve/reject/final-review/payout-request/campaign-completion; `payout_reject` vs `payout_rejected` type mismatch | MOSTLY FIXED mid-audit (notifications now sent on approve/reject/final-review/auto-reject/payout-request; `payout_rejected` fixed). Verify the remaining events. |
| B-BE-06 | harvishreddy4 wallet over-credited $1,006.07 | FIXED mid-audit (wallet $1,506.07 → $500.00; ledger now reconciles $0.00 drift) |
| B-BE-07 | Stored spent_budget stale on 3 of 6 real campaigns | FIXED mid-audit (drift $0.00 on all campaigns) |
| B-BE-08 / E2 | Casing-variant social accounts create duplicate rows; no validation on social-account insert | FIXED mid-audit (username normalization enforced live) |
| UI/UX mediums (9) | Campaign rules never rendered anywhere (hashtags/links/min-payout-views have zero render sites); submit button enabled with invalid URL; `formatNumber` has no billions tier + `YAxis width={50}` clips labels ("1000011.4M" → "000.0M"); Final Reviews creator name has no `truncate`; dead footer `#campaigns` anchor + 3 unrendered landing sections; 8 pages with zero responsive classes (incl. fixed `grid-cols-3` stat rows); a11y gaps (11 icon-only buttons without `aria-label`, 26/33 pages without associated form labels, 116 low-contrast muted-text instances, no reduced-motion handling); payout "resend" hint the server permanently blocks | OPEN |

## Low

| ID | Finding | Status |
|---|---|---|
| V-SEC-2 | Revoked access tokens stay valid on PostgREST until expiry (1-hour JWT lifetime); edge functions reject (401) but PostgREST returns data (200) | OPEN |
| FIN-03 | 1 of 4 concurrent `refresh-views` calls returned HTTP 502 (transient, no money impact) | OPEN |
| FR-NEW-3 | Logout of one session kills other sessions' edge tokens (observed twice, incl. a session created after the logout; mechanism unproven) | OPEN |
| FR-NEW-5 | Duplicate-final 409 leaks the raw Postgres constraint name (same class as B-MED-01) | OPEN |
| H-DB-05 | A `campaign_assignment` alone grants cross-user submission reads with no role check | OPEN |
| H-DB-06 | Surviving gaps — E3 (see above), duplicate error leak, 16 legacy social rows un-normalized (no backfill), zero-budget campaigns / empty names / `min_views > min_payout_views` accepted | OPEN |
| H-DB-07 | No `supabase_migrations` history (DB built by direct application); `config.toml` still points at old project `htkcortbngtlkjkmgbca` | OPEN |
| V1 | Anonymous campaign enumeration (anon key reads all campaigns + all 25 columns) | FIXED mid-audit (anon campaigns now `[]`) |
| V3 | Stored XSS payloads stored raw, not exploitable in audited renders | FIXED mid-audit (rejected at insert) |
| V4 | No sign-in throttle observed at 10 rapid wrong passwords | SUSPECTED (not confirmed; GoTrue may throttle at a higher rate) |
| E6 | Inconsistent HTTP status for unextractable video IDs (IG/YT 200 + `success:false` vs TikTok 400) | OPEN |
| E7 | After budget exhaustion the second approval never surfaces a budget error | FIXED mid-audit (budget reason now surfaces) |
| E8 | `total_budget` has no DB-level constraint (0 accepted; 999,999,999 overflows `numeric(10,2)` with a raw Postgres error) | OPEN |
| B-BE-09 | Duplicate brand applications allowed | FIXED mid-audit |
| B-BE-10 | Notification type mismatch (`payout_reject` vs `payout_rejected`) | FIXED mid-audit |
| B-BE-11 | A rejected campaign payout can never be re-requested | PARTIAL — global half FIXED (rejected global payout re-requestable); campaign half still dead-ends by design, now with a specific disqualification message |
| B2 | `fetch-instagram-views` rejects `/<username>/reel/<id>/` URLs | FIXED |
| B3 | Below-min-views clips show a misleading $5.00 pending estimate | FIXED (estimate now $0) |
| UI/UX lows (12) | Campaign banner image broken (see U-HIGH-01); no rules section on campaign detail; no email confirmation on sign-up; hero heading clipped after logout; blank grey/loading areas; submit button state (see U-HIGH-05); only 1 campaign in the system at first-audit time; plus 6 further low UI/UX items in I-UIUX.md | OPEN (except where noted) |
| E9 / E10 | Info — `full_name` (500 chars) and `bio` (5,000 chars) accepted with no limit; `fetch-social-profile` refuses arbitrary handles by design (correct) | INFO |

## Admin-journey findings (from the parent's browser admin run, recorded in the first audit's Addendum)

| ID | Finding | Status |
|---|---|---|
| B-ADMIN-01 | Campaign editing does not exist in the UI (no Edit button, no edit route, `/admin/edit-campaign/<id>` is Page Not Found; API edit works but has no UI) | OPEN (High) |
| B-ADMIN-02 | Payout records have NO approve/reject/mark-paid controls in the browser (see U-HIGH-03 for the root cause) | OPEN (High) |
| B-ADMIN-03 | View refresh extremely slow and silent (60–90s, no spinner/progress; Approve hard-gated on views) | OPEN (Medium) |
| B-ADMIN-04 | Most admin pages render as a blank black screen for 5–20s (see U-HIGH-02 for the root cause) | OPEN (Medium) |
| B-ADMIN-05 | "Total Views Generated 1000011.4M" implausible + chart y-axis labels clipped | OPEN (Low) |
| B-ADMIN-06 | QA-SEC-TEST-CAMPAIGN-2 listed twice in Submissions and Payouts | OPEN (Low) |
| B-ADMIN-07 | 100-char creator names overflow cards | OPEN (Low) |
| B-ADMIN-08 | Hh overspent $2,438 vs $1,000 in the admin view (true accepted spend; display now accurate post-fix) | OPEN as a data fact (Low) |
| B-ADMIN-09 | QA ADMIN TEST campaign card broken image placeholder (see U-HIGH-01) | OPEN (Low) |

## Counts (enterprise audit — new findings only)

| Severity | New (this audit) | Of which fixed mid-audit | Still open |
|---|---|---|---|
| Critical | 0 | 0 | 0 (B-CRIT-01 carried, still open) |
| High | 8 (U-HIGH-01–05, FIN-02, FIN-01/FR-NEW-1) | 1 (FIN-01/FR-NEW-1) | 7 |
| Medium | 7 (V-SEC-1, V-SEC-3, FR-NEW-2, H-DB-01–04) + 9 UI/UX mediums | 0 | 16 |
| Low | 7 (V-SEC-2, FIN-03, FR-NEW-3, FR-NEW-5, H-DB-05–07) + 12 UI/UX lows | 0 | 19 |

Note: the fix agent fixed 10 first-audit findings live during this enterprise audit (E1, B-BE-01, B-BE-05 mostly, B-BE-06, B-BE-07, B-BE-08/E2, B-BE-09, V1, V3, B1, B2, B3, E7, B-BE-10, B-BE-11 global half). Those are recorded as FIXED above, not counted as new.
