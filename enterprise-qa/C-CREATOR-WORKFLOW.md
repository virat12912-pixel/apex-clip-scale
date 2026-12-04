# C. Creator Workflow Report — Apex Clip Scale Enterprise QA

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Version anchors: git HEAD `3ce059f`, live bundle `index-DqlwB46V.js` (md5 `ce0db237…`). A DB migration landed mid-audit (~05:57–06:05 UTC); findings are anchored pre/post-fix.
- Sources: first audit browser creator journey + bypass run (QA-BROWSER-FINDINGS.md), E2E test (E2E-TEST-REPORT.md), and this enterprise audit's UI/UX (I-UIUX.md), failure/recovery (FAILURE-RECOVERY.md), security (F-SECURITY.md), and financial (E-FINANCIAL-INTEGRITY.md) workstreams. Test creator: `qa-creator-test-20261203@example.com` (user id `f253a977-3a56-47b5-9490-c6fade0d364b`).

## Journey map (status per step)

| # | Step | Status | Evidence |
|---|---|---|---|
| 1 | Register | PASS (with a caveat) | Sign-up via the live form succeeds and lands on the dashboard immediately. No email confirmation step, no CAPTCHA (B-LOW-03 — side-effect of the F1 mailer_autoconfirm fix). No terms-acceptance at sign-up. |
| 2 | Verify email | NOT APPLICABLE | No email verification exists (see step 1). A creator can register with any email and use the product immediately. |
| 3 | Log in | PASS | Email/password sign-in works; wrong password returns a clean error; logout + login back in works. Google sign-in confirmed working by Ramon. |
| 4 | Complete onboarding | FAIL — absent | No onboarding exists in the product (dead/absent feature, B-FEATURE-COVERAGE.md F-41). A new creator lands on the dashboard with no guidance. |
| 5 | Edit profile | PASS | Profile edit works; Payment Details (PayPal / USDC Solana) editable. `full_name` (500 chars) and `bio` (5,000 chars) accepted with no limit (E9, info). |
| 6 | Explore dashboard | PASS (with defects) | Dashboard renders: stats cards, performance chart, available campaigns, recent activity. Defects: large blank grey/loading area before content; chart y-axis labels clipped ("000.0M"); only 1 campaign existed at first-audit time. |
| 7 | Browse campaigns | PASS (with defects) | Search, Filters, Active-only toggle, Sort work. Only 1 campaign in the system at first-audit time (Eclipse). Campaign banner image fails to load (U-HIGH-01 — all 4 real campaign images dead, `NoSuchKey`). |
| 8 | Open campaign details | PASS (with defects) | Detail renders: rate, min views, clips, views, spent/budget, end date, tabs (Submit Clip / My Submissions / Leaderboard). NO rules/guidelines section anywhere — no content rules, no prohibited-content list, no payout threshold text (B-LOW-02; confirmed in code: hashtags/links/min-payout-views have zero render sites). |
| 9 | Join / apply to campaigns | PASS (by design) | No join step — submitting IS the participation (F22, confirmed intended). |
| 10 | Read campaign requirements | FAIL | There is nowhere to read them. The requirements text exists in the DB but is never rendered on the campaign detail page. A creator cannot tell what content is allowed. |
| 11 | Submit valid clip URLs | FAIL (Critical) | B-CRIT-01: submitting a valid real Instagram reel hangs the form on "Checking clip 0 of 1…" for 60+ s with no success, error, toast, or timeout. The submission saves (pending, 0 views, $0.00) but stalls; Reprocess hangs the same way. The API path works (views in ~36–47s) — this is a browser-UI defect. The timeout fix is in code/bundle but `CampaignDetail` never passes the hook's `onStage` callback, so the button still reads "Checking clip 0 of 1…" for the whole ~2-min wait (U-HIGH-05). |
| 12 | Submit invalid clip URLs | PASS | Inline validation works: invalid URL shows "Invalid instagram URL. Example: https://instagram.com/reel/... or https://instagram.com/p/..." and the toast "Invalid URLs — Please fix the invalid URLs before submitting". (Low: the Submit button stays visually enabled with an invalid URL — only the toast blocks it.) |
| 13 | Attempt duplicate submissions | PASS (with a defect) | Duplicate is correctly blocked (no second row). Defect: the error leaks a raw Postgres constraint name — "duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"" (B-MED-01). The clean-message mapping is in code/bundle but needs a live browser run to close. |
| 14 | Check submission status | PASS | My Submissions shows tabs (All/Pending/Approved/Rejected), campaign cards, per-clip status/views/likes/comments/earnings, "Remove clip" button. A stalled clip is flagged by the site itself ("Reprocess 1 stalled clip"). |
| 15 | Check rejection reasons | PASS | Rejection reason is stored and shown. (Low: the reason is stored raw — a `<script>` payload in a rejection reason is stored raw, though not exploitable in audited renders — V3, now fixed at insert.) |
| 16 | Check approved submissions | PASS | Approved clips show with views and earnings; the approve path credits correctly ($5, and $0 below min-views via the F17 gate). |
| 17 | View analytics | PARTIAL | Performance chart (Last 30 Days) renders but y-axis labels are clipped; `formatNumber` has no billions tier ("1000011.4M" → "000.0M"). No per-clip analytics beyond views/likes/comments. |
| 18 | Verify view updates | PARTIAL | Refresh-views works via API (~27s) and credits delta-only, staying capped. In the browser, the refresh is silent and slow (60–90s, no spinner/progress) and Approve is hard-gated on views, so approval initially fails with "No views available — Please refresh views first before approving" (B-ADMIN-03). |
| 19 | Check earnings | PASS | Earnings page renders: Total / Pending / Available / Processing, wallet cards (Pending balance / Paid out), per-campaign breakdown, "Tracked Views", "Verified Views Pending". Math verified exact to the cent. |
| 20 | Open wallet | PASS | Wallet balances reconcile exactly (ledger drift $0.00 at audit end). Pending/locked/paid transitions are exact. |
| 21 | Request payout | PASS (with a fixed bug) | Payout request works; the $10 minimum is enforced. E1 (amount silently ignored — $0.01 → $100.00) was FIXED mid-audit: the requested amount is now honored ($10 partial → exactly $10.00; over-balance → 409 "Insufficient available balance"). |
| 22 | Inspect payout history | PASS | Payout records list with status (pending/approved/paid/rejected). (Low: a rejected campaign payout can never be re-requested — B-BE-11 campaign half, by design, now with a specific message.) |
| 23 | Review notifications | FAIL (partial) | The Bell renders and shows notifications, but the creator feedback loop is silent: no notification is sent on clip approve, clip reject, final review, or campaign completion (B-BE-05 — mostly fixed mid-audit; verify the remaining events). The `payout_reject` vs `payout_rejected` type mismatch is fixed. |
| 24 | Update account settings | PASS | Settings renders: Change Password, notification toggles, Danger Zone (Delete Account). Note: account deletion is write-only — requests are recorded but never processed (dead feature). |
| 25 | Log out and back in | PASS | Sign Out returns to the landing page; sign-in again works immediately. (Medium: a signed-out token can still WRITE via PostgREST — FR-NEW-2; and still reads via PostgREST until JWT expiry — E4/V-SEC-2.) |

## Account isolation (Creator A vs Creator B)

Verified by the first audit's security probes and this audit's DB work: cross-user reads/updates/deletes are blocked by RLS (all `[]` / 403); other users' emails, PayPal, and Solana addresses are not exposed, including via joins; a creator cannot approve their own clip (403), edit their own wallet (0 rows), or edit a payout amount. One gap: a `campaign_assignment` alone grants cross-user submission reads with no role check (H-DB-05, Low). Another: banned creators can still submit clips (H-DB-03, Medium) — the INSERT policy has no `is_banned` check.

## The new-creator blocker (product finding)

A brand-new creator cannot complete a submit through the UI alone without a real social account they control, because verification requires editing the bio of a real TikTok/Instagram account. The API path was proven with an admin-verified account, but the UI path for a genuinely new creator is blocked at verification — and once verified, it hangs (B-CRIT-01). This is the product's onboarding gap: no onboarding, no verification alternative, and a hanging submit.

## Creator journey verdict

**The creator journey is broken at its core step (submit) and silent at its feedback step (notifications).** Registration, login, dashboard, browsing, earnings, wallet, and payout request all work. But a creator who submits a clip in the browser gets no confirmation and a stalled clip; a creator who is approved or rejected hears nothing; and a creator who wants to know the campaign rules cannot find them anywhere on the site. Fix B-CRIT-01/U-HIGH-05, B-BE-05 (remaining events), B-LOW-02 (render the rules), and the new-creator verification path before onboarding real creators.
