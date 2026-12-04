# QA Browser Findings — Apex Clip Scale (hands-on, real browser)

- Target: https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Runs: creator journey 2026-12-03 10:17–10:20 IST; bypass run 2026-12-03 10:23–10:26 IST
- Test creator: qa-creator-test-20261203@example.com ("QA Creator Test"), user id `f253a977-3a56-47b5-9490-c6fade0d364b`, created via the live sign-up form
- Test admin (for admin journey): qa-admin-test-20261203@example.com, temp password `QaAdminTemp#2026`, user id `538b4a79-a70e-434f-9879-064687e947eb`, role admin
- Desktop viewport 1919x998 only; mobile/responsive NOT tested; no devtools open (no console errors observable)
- Version anchor: live bundle `index-DBjbrHEB.js` (md5 beca60198165a0167c4dbb3a562fc32f)

## B-CRIT-01 — Submit hangs forever in the browser; clip saved but stalled (CRITICAL)

- Severity: Critical
- Feature: Creator clip submit (browser UI)
- Reproduction:
  1. Admin-verified Instagram @instagram for the test creator (social row `11c03bce-5461-436c-ac5f-fdbf8093c897`, verified true). Browser confirmed the block is gone for Instagram (Social Accounts shows VERIFIED 1, "All accounts verified!"); TikTok still correctly shows the block (not verified).
  2. As the test creator, open the Eclipse campaign detail, paste a valid real Instagram reel `https://www.instagram.com/reel/DdJtD6nPUdh/` and submit.
  3. Button changes to "Checking clip 0 of 1..." (disabled) and NEVER changes — no success message, no error, no toast, no timeout. Form locked for 60+ seconds. Creator must reload the page.
- Actual: the submission WAS saved (My Submissions shows 1 pending clip; campaign Submissions count 0 → 1). DB confirms: submission `faf99708-126e-4bef-afa2-3b1025fa7cb2`, status pending, views 0, earnings $0.00, created 2026-12-03 04:53:32 UTC (10:23:32 IST), campaign Eclipse. The site flags the clip as "stalled" (yellow banner "Reprocess 1 stalled clip"). Clicking Reprocess also hangs ("Reprocessing..." 30+ seconds, no change, still stalled after reload). Clip sits at 0 views, 0 likes, 0 comments, $0.00 earnings; Earnings shows it with "Verified Views Pending" and a disabled Request Payout.
- Expected: submit completes (success or clear error) within a bounded time; the clip's views are fetched and shown; the creator is not left on a locked form.
- Contrast: the API path (process-submission + fetch-instagram-views) worked in the earlier E2E test and returned views in 47s. So this is a BROWSER-UI defect, not an API defect. Likely the UI waits on the slow fetch with no timeout, or the client-side check never resolves. Needs code investigation (do not fix in the audit).
- Impact: the core creator journey is broken in the browser — a real creator would resubmit repeatedly and hit the duplicate error (see B-MED-01).
- Evidence: submission row `faf99708-126e-4bef-afa2-3b1025fa7cb2` (pending, 0 views, $0.00). DO NOT delete it until Ramon authorizes cleanup.

## B-MED-01 — Duplicate detection leaks a raw Postgres constraint name (MEDIUM)

- Severity: Medium
- Feature: Clip submit / duplicate handling
- Evidence: resubmitting the same reel produces a red toast: "Submission failed — Could not save https://www.instagram.com/reel/DdJtD6nPUdh/: duplicate key value violates unique constraint "submissions_one_active_clip_per_creator". Please try again — do not resubmit the clips that already went through." The duplicate IS correctly blocked (no second row), but the raw constraint name is exposed to the end user.
- Expected: a clean message ("This clip was already submitted") with no database internals.

## What worked (browser, creator journey 10:17–10:20 IST)

- Landing page renders (dark theme, purple; hero "Turn Views Into Revenue"; nav Features/How It Works/Campaigns/Get Started; stats $1M+ paid, 10K+ creators, 50M+ views, 500+ campaigns).
- Registration SUCCEEDED with instant dashboard access — NO email confirmation step, no verification email/code, no CAPTCHA.
- Dashboard renders: sidebar (Dashboard, Browse Campaigns, My Profile, My Submissions, Earnings, Social Accounts, Settings), stats cards all $0/0, performance chart, 1 available campaign, Recent Activity empty state.
- Browse Campaigns works: search, Filters, Active Campaigns select, Sort by Newest, Active-only toggle, "1 campaigns found". Only campaign in the whole system: "Eclipse", Healthy, $1 RPM, 1.0K min, $0/$10,000, "No description".
- Campaign detail renders: $1.00 per 1,000 views, Minimum 1,000 views, Clips 0, Total Views 0, Spent $0/$10,000, "Ends Nov 3, 2026", tabs Submit Clip / My Submissions (0) / Leaderboard, "About This Campaign: No description provided."
- Profile page renders (Edit Profile reveals Payment Details: Payout Method PayPal or USDC Solana; PayPal Email field empty).
- Earnings page renders (Total $0.00, Pending $0.00, Paid out $0.00, warning "Payment details required — Add your PayPal email or Solana wallet to receive payouts").
- Settings renders (Change Password fields, Notifications toggles on, Danger Zone Delete Account).
- Submit form URL validation works: invalid URL `https://example.com/not-a-video` shows inline red error "Invalid instagram URL. Example: https://instagram.com/reel/... or https://instagram.com/p/...".
- Invalid URL still blocked correctly in the bypass run (inline red error + toast "Invalid URLs — Please fix the invalid URLs before submitting"). No submission created.
- My Submissions (all tabs 0), Notifications (empty, "No notifications yet"), logout + login back in all WORK.

## Blocker (browser-vs-API gap)

- Submit-a-clip is BLOCKED for a brand-new creator by social-account verification: the form shows "You must verify your tiktok account before submitting clips" / "You must verify your instagram account before submitting clips" with a disabled submit button ("Verification Required"). Verifying requires editing the bio of a real TikTok/Instagram account, which a brand-new test account does not own. So NO clip was submitted via the browser in the first run. The API-level submit path was already proven in the earlier E2E test (admin-verified social account). A brand-new creator cannot complete a submit through the UI alone without a real social account they control — note this as a product gap, not just a test blocker.

## Other defects (browser)

- B-LOW-01: Campaign banner image FAILS to load on the detail page (995x192 px broken/empty grey block; same image pending on /campaigns). Reproduced in both runs.
- B-LOW-02: NO rules/guidelines section anywhere on the campaign detail page — no content rules, no prohibited-content list, no payout threshold text. Creator cannot tell what content is allowed.
- B-LOW-03: No email confirmation on sign-up (instant dashboard access). (Same as F1's fix side-effect: mailer_autoconfirm is on, so sign-up completes without any email step.)
- B-LOW-04: Landing-page hero heading clipped at the top after logout ("Turn Views Into Revenue" partially cut off behind the header).
- B-LOW-05: Campaign detail + dashboard show a large blank grey area / loading skeletons before content appears.
- B-LOW-06: The "Submit Clips" button stays visually enabled even with an invalid URL (only the toast blocks it).
- B-LOW-07: Only 1 campaign exists in the whole system, so browse/discovery could only be tested against a single listing.
- B-LOW-08: The submit form changed between runs: now "Clip URLs" (plural) with an "Add Another" button; checkbox reads "I confirm that my clips meet all campaign requirements and I agree to the terms". (Form observation, not a defect by itself.)

## Test data left in place (do NOT delete until Ramon authorizes cleanup)

- Test creator qa-creator-test-20261203@example.com, user id `f253a977-3a56-47b5-9490-c6fade0d364b`
- Social row `11c03bce-5461-436c-ac5f-fdbf8093c897` (instagram @instagram, verified true)
- Submission `faf99708-126e-4bef-afa2-3b1025fa7cb2` (Eclipse, reel DdJtD6nPUdh, pending, 0 views, $0.00)
- Test admin qa-admin-test-20261203@example.com, user id `538b4a79-a70e-434f-9879-064687e947eb`
