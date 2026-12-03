# QA Test Plan — Apex Clip Scale (hands-on browser journeys)

- Target: https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Repo: ~/workspace/apex-site-fix
- Date: 2026-12-03
- Method: real browser (browser.browse). The API-level audit (code inventory, backend/DB, security, edge cases) runs in parallel via subagents; this plan covers what only a browser can prove — rendering, navigation, toasts, modals, loading/empty/error states, mobile layout, console errors, failed network requests.
- Version anchor at plan time: live bundle `index-DBjbrHEB.js` (md5 beca60198165a0167c4dbb3a562fc32f). Record the bundle hash again before each browser session; if it changes mid-test, note it per test.

## 0. Setup (do once, before any journey)

- S0.1 Create test accounts via the Admin API (do NOT use Ramon's account):
  - Creator A: `qa-browser-creator-a@example.com`, password set via Admin API, role creator.
  - Creator B: `qa-browser-creator-b@example.com`, same.
  - Test admin: use the existing test admin from the API audit, or create `qa-browser-admin@example.com` and grant admin via user_roles.
- S0.1a BROWSER JOURNEY ACCOUNTS (created live, 2026-12-03):
  - Creator (browser sign-up): `qa-creator-test-20261203@example.com` ("QA Creator Test"), created via the live sign-up form 10:17–10:20 IST. Registration succeeded with instant dashboard access, no email confirmation. No clip submitted (blocked by social verification — see browser findings).
  - Test admin (Admin API): `qa-admin-test-20261203@example.com`, temp password `QaAdminTemp#2026`, user id `538b4a79-a70e-434f-9879-064687e947eb`, role `admin` (user_roles row `1ef07986-09f8-4c57-b33f-494b5ca90720`). Login verified (access_token returned); profile + wallet auto-created. Created for the parent's hands-on browser ADMIN journey. DO NOT clean up until Ramon authorizes it.
- S0.2 As test admin (API): create campaign "QA BROWSER" — platforms all, rate $1.00/1,000, min_views 100, max $5/post, budget $100, 30 days, no hashtags/links required. Record its id.
- S0.3 As test admin (API): link + verify for Creator A one TikTok account (@zachking) and one Instagram account (@instagram). Record the rows.
- S0.4 Known-good real clip URLs (from the E2E test — these fetch views live):
  - TikTok @zachking `https://www.tiktok.com/@zachking/video/7714348533188463902` (~3.6M views)
  - TikTok @khaby.lame `https://www.tiktok.com/@khaby.lame/video/7709194461913419038` (~3.1M views)
  - Instagram @instagram `https://www.instagram.com/reel/DgLBIFYxY4O/` (~107.8M views)
- S0.5 For every test below record: test ID, role, URL, exact actions, expected result, actual result, pass/fail, screenshot, console errors, failed network requests. Never mark pass without executing.

## 1. Creator journey — registration + login (Creator A, fresh)

- B-C01 Open `/` (logged out). Screenshot. Note what a logged-out visitor sees (landing page, nav, CTAs). Check console errors.
- B-C02 Click Sign in / Get started → `/auth`. Screenshot the auth page. Are Google + Discord buttons shown? (They should work now — Google confirmed by Ramon; Discord needs the redirect URI.)
- B-C03 Register a NEW creator account in the browser with a fresh test email (`qa-browser-signup-<rand>@example.com`, password `QaBrowser#2026`). Submit. Expected: account created and signed in immediately (mailer_autoconfirm is on). Record whether it lands on the dashboard or a "check your email" screen, and whether a session exists. Screenshot.
- B-C04 Log out, log back in with the new account (email+password). Record time to sign in and any error.
- B-C05 Forgot password: from `/auth`, request a reset for the new account. Record whether the UI says "check your email" and whether any error appears. (Delivery via Supabase built-in mailer is unconfirmed — note the UI result only.)
- B-C06 Google sign-in: click the Google button, sign in as a test Google account if available. Record whether it completes to the dashboard or errors. If no test Google account is available, record the blocker and skip.
- B-C07 Wrong password: sign in with a wrong password 3 times. Record the exact error message each time and whether any lockout/rate-limit appears.

## 2. Creator journey — profile + settings (Creator A)

- B-C10 Open `/dashboard`. Screenshot. Record the KPI cards, their values, and whether any card shows a wrong/empty state for a fresh creator.
- B-C11 Open `/profile`. Edit display name, add a PayPal email (valid then invalid format), add a Solana address (valid then invalid). Record validation messages for the invalid ones and whether the valid save persists after refresh.
- B-C12 Open `/settings`. Toggle every setting (payout notifications etc.). Record whether each toggle persists after refresh.
- B-C13 Open `/social-accounts`. Screenshot. Add a TikTok account with a leading space and `@` (` @zachking `) — record whether it is stored trimmed or verbatim. Add the same account again — record the exact error message (should be a clean message, not a raw DB error). Tap Verify on a verified account — record the result. Tap Verify on an unverified account whose bio has NO code — record the exact message (should name the expected code).

## 3. Creator journey — campaigns + submit (Creator A)

- B-C20 Open `/campaigns`. Screenshot. Record how many campaigns show, whether active/completed/paused are distinguished, and whether campaign images load (or show broken images).
- B-C21 Open the "QA BROWSER" campaign (`/campaigns/:id`). Screenshot all tabs (Submit / Leaderboard / Analytics). Record the rules shown and whether they match the setup (platforms, min views, rate, max per post, budget).
- B-C22 Submit the Zach King TikTok clip (B-C22 URL) via the submit form. Record: does it accept, what views/earnings estimate shows, how long it takes, and the toast/message. Screenshot the pending row.
- B-C23 Submit an invalid URL (`https://example.com/not-a-video`) — record the exact error.
- B-C24 Submit the SAME clip URL again — record whether it is blocked as a duplicate or creates a second row.
- B-C25 Submit a clip below min_views (use a low-view Zach King clip, or the 211k-view one from the E2E test) — record whether the form blocks it and the exact message.
- B-C26 Submit an Instagram reel to the QA BROWSER campaign (platforms all — should be accepted). Then, if a TikTok-only campaign exists, submit the IG reel there and record whether the form blocks it (rule enforcement in the UI).
- B-C27 Open `/my-submissions`. Screenshot. Record whether the submitted clips show with correct status, views, and earnings estimate. Open one clip's detail (`/my-submissions/:campaignId`).
- B-C28 Open the campaign Leaderboard tab. Record Creator A's rank, views, and earnings. Note whether it ranks by views (current) — do not change it, just record.

## 4. Creator journey — earnings, wallet, payout, notifications (Creator A)

- B-C30 Open `/earnings`. Screenshot. Record the 4 stat cards, the wallet boxes (Pending balance, Paid out), My Campaigns, and Recent Payouts. Note any number that does not reconcile with My Submissions.
- B-C31 Request a payout (if eligible — needs $10+ and an approved final; if not eligible, record the exact reason the UI gives and whether the Request Payout button is hidden/disabled). If eligible, submit the request and record the confirmation.
- B-C32 Open notifications (bell/menu). Record which notifications exist (submission pending? approve? reject? payout?) and whether any are missing for events that happened in this session.
- B-C33 Resize to mobile viewport (390px wide). Screenshot Dashboard, Campaigns, Campaign detail, Earnings. Record any overlapping text, cut-off buttons, horizontal scroll, or broken layout.
- B-C34 Refresh each main page (`/dashboard`, `/campaigns`, `/earnings`, `/my-submissions`) and record whether data reloads correctly or shows a stale/empty state.
- B-C35 Direct URL navigation: open `/admin` as Creator A. Record what happens (redirect? error? admin content?). Open `/client` as Creator A. Record the same.

## 5. Creator isolation (Creator B)

- B-C40 Log in as Creator B. Open `/my-submissions`, `/earnings`, `/social-accounts`. Record whether Creator A's clips, earnings, or accounts are visible anywhere (they must not be).
- B-C41 As Creator B, try to open Creator A's submission detail URL directly (use Creator A's submission id from B-C22). Record what renders (own data? empty? error? someone else's data?).

## 6. Admin journey (test admin)

- B-A01 Log in as test admin. Open `/admin`. Screenshot. Record every dashboard section, its numbers, and whether any number disagrees with the DB (spot-check one campaign's spent vs the DB).
- B-A02 Open `/admin/submissions`. Screenshot. Find Creator A's submission from B-C22. Record whether it appears with correct views/earnings.
- B-A03 Approve Creator A's submission from the admin UI. Record the toast, the new status/earnings shown, and whether the creator's wallet/earnings update (check as Creator A afterwards).
- B-A04 Reject a second test submission from the admin UI with a reason. Record the toast and whether the reason is shown to the creator.
- B-A05 Open `/admin/create-campaign`. Create a campaign named "QA BROWSER 2" with a distinct rule (e.g. TikTok only, min_views 500, max $2/post). Record whether it appears in `/campaigns` and whether the rules display correctly. Then edit it (change budget) and record whether the edit persists.
- B-A06 Open `/admin/payouts`. Find Creator A's payout request (if one exists from B-C31). Approve it, then mark it paid, from the UI. Record each step's confirmation and the wallet change (check as Creator A afterwards).
- B-A07 Open `/admin/users`. Search for Creator A. Open their detail. Record what an admin can see (submissions, earnings, wallet, roles). Change nothing.
- B-A08 Open `/admin/final-reviews`. Record whether any final submissions are listed and whether the demographics screenshot is viewable.
- B-A09 Open `/admin/social-accounts`. Record whether all users' accounts are listed and whether verify/revoke controls work (do NOT change a real user's verification — use Creator A's test account only).
- B-A10 Open `/admin/brands` and `/admin/assign-campaigns`. Record what renders (real data? empty states? errors? stubs?).
- B-A11 As test admin, open `/admin/balances` directly (the dead-code page). Record what renders (404? blank? the page?).

## 7. Admin financial lifecycle (test admin + Creator A)

- B-A20 Using the QA BROWSER campaign and Creator A's approved clip: have Creator A submit a final (via the UI form if reachable — note that the form requires a demographics screenshot upload; if no screenshot file is available, record that blocker rather than faking it). Admin reviews the final (approve). Creator A requests a payout. Admin approves then marks paid. Record every step's UI confirmation and the wallet at each stage. This is the browser-side proof of the full loop.

## 8. Browser behavior + console

- B-X01 On every page visited, record console errors and failed network requests (4xx/5xx). List them per page with the failing URL.
- B-X02 Back/forward navigation through Dashboard → Campaigns → Campaign detail → My Submissions. Record whether state survives or breaks.
- B-X03 Log out as Creator A, then press Back. Record whether a cached authenticated page is shown or the login screen appears.
- B-X04 Open the site in two tabs as Creator A; in tab 1, log out; in tab 2, try an action (e.g. open /earnings). Record whether tab 2 forces a re-login or shows stale data.
- B-X05 Throttle the network (slow 3G if available) and load `/dashboard` and a campaign detail page. Record load time and whether a loading skeleton/error appears instead of a hang.

## 9. What to do with the results

- Every failed test gets: reproduction steps, expected vs actual, screenshot, console/network evidence, severity (Critical/High/Medium/Low).
- Every blocked test gets: the exact blocker (credential, CAPTCHA, missing permission, missing file) — never invent a pass.
- Do not clean up the QA BROWSER campaigns, test accounts, or test submissions until the parent authorizes cleanup — record all IDs.
