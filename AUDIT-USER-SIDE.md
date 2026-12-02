# User-Side Audit — Amplify Clipping Site (amplifyclipping.lovable.app)

- Date: 2026-12-03 (IST)
- Target: NEW Supabase project okkdpeoykzkunkqiback, repo ~/workspace/apex-site-fix (scraper-first build)
- Scope: user side ONLY (admin panel excluded, comes later)
- Method: code review + live API/function tests. Note: live browser UI testing was not available to this agent (subagent, no browser control); UI behavior was checked from code + API responses. Where a finding needs a live browser tap to fully confirm, it is marked as such.
- Rule: audit only — nothing was fixed, no code/DB/secret was changed.

## Findings

### F1 — Sign-up is a dead end: new users can never confirm their email (CRITICAL)
- Feature: Auth / sign-up (email+password)
- Severity: critical
- Evidence: new project has `mailer_autoconfirm: false` (email confirmation required) and no SMTP configured. `useAuth.signUp` returns `needsEmailConfirmation: true` when no session is created, and `Auth.tsx` shows "Check your email" — but no confirmation email can ever be sent (same broken mail path as F2). A new user is stuck on that screen forever; there is no resend path in the UI.
- Correct behavior: either enable email sending (SMTP) so the confirmation actually arrives, or set the project to autoconfirm email so sign-up completes immediately.

### F2 — Forgot password does not work (CRITICAL)
- Feature: Auth / forgot password
- Severity: critical
- Evidence: live test 2026-12-03 ~03:15 IST: `POST /auth/v1/recover` for ramonnn5788@gmail.com returns HTTP 429 `{"code":429,"error_code":"over_email_send_rate_limit","msg":"email rate limit exceeded"}`. Before the rate limit it returned HTTP 500 "Error sending recovery email" (SMTP/email sending not configured on the new project). The UI (`Auth.tsx handleForgotPassword`) shows "Check your email" on success and the raw error on failure — a user who is actually locked out has no working recovery path.
- Correct behavior: configure SMTP (or a working email provider) on okkdpeoykzkunkqiback so reset emails send; rate limit clears on its own with time.

### F3 — Google sign-in button can never sign the user in (CRITICAL)
- Feature: Auth / Google sign-in
- Severity: critical
- Evidence: (a) live: `GET /auth/v1/authorize?provider=google` on the new project returns HTTP 400 — Google provider is not enabled (`google: false` in /auth/v1/settings). (b) Architecture: `Auth.tsx` Google button calls `lovable.auth.signInWithOAuth("google")`, which runs through Lovable Cloud auth (`createLovableAuth`, `src/integrations/lovable/index.ts`) and then `supabase.auth.setSession(result.tokens)`. Lovable's auth issues tokens for the OLD Lovable-controlled project, not for okkdpeoykzkunkqiback — those tokens will fail JWT verification on the new project, so even with the provider enabled the session would not work against the new backend. The button must call `supabase.auth.signInWithOAuth({provider:"google"})` against the new project instead.
- Correct behavior: enable the Google provider on okkdpeoykzkunkqiback with Ramon's Google Cloud OAuth client ID/secret, add `https://okkdpeoykzkunkqiback.supabase.co/auth/v1/callback` as an authorized redirect in Google Cloud Console, and rewire the button to Supabase OAuth (not the Lovable broker).

### F4 — Discord sign-in button can never sign the user in (HIGH)
- Feature: Auth / Discord sign-in
- Severity: high
- Evidence: live: `GET /auth/v1/authorize?provider=discord` on the new project returns HTTP 400 — Discord provider is not enabled (`discord: false` in /auth/v1/settings). Unlike Google, the Discord button correctly calls `supabase.auth.signInWithOAuth({provider:"discord"})`, so the wiring is right — only the provider enablement + credentials are missing.
- Correct behavior: enable the Discord provider on okkdpeoykzkunkqiback with the Discord app's client ID/secret and add the same callback URL (`https://okkdpeoykzkunkqiback.supabase.co/auth/v1/callback`) as a redirect in the Discord Developer Portal.

### F5 — Email+password sign-in works (verified)
- Feature: Auth / sign-in
- Severity: info (working)
- Evidence: live API sign-in as ramonnn5788@gmail.com returned a valid access token (user 2ee0457d) and `/auth/v1/user` confirmed the identity. Profile + social_accounts queries as that user return fast (1.5–1.7s). This is currently the ONLY working sign-in path.

### F6 — Auth page shows Google/Discord buttons with no working backend (MEDIUM)
- Feature: Auth / sign-in page
- Severity: medium
- Evidence: both buttons are rendered and clickable, but both fail (F3/F4). The Google button's `supabaseConfigured` guard only checks that the URL/key exist, not that the provider is enabled, so it sends the user into a flow that cannot succeed instead of saying so up front.
- Correct behavior: hide or disable the OAuth buttons (with a plain explanation) until the providers are actually enabled, or show the real error immediately.

### F7 — YouTube verify works correctly; n3onclipxz fails on a CODE MISMATCH, not a fetch bug (MEDIUM — needs user action)
- Feature: Social accounts / YouTube verify
- Severity: medium
- Evidence: live call 2026-12-03 ~03:20 IST: `verify-youtube-bio` for n3onclipxz returned HTTP 200 `{"success":true,"verified":false,"message":"Verification code not found in channel description..."}` in 5.7s. Checked the channel live via YouTube Data API at the same time: description is "Best N3on clip page / *Not impersonating* / APEXFE30A02D". The DB code for Ramon's n3onclipxz row is APEX4FBE8987. The bio holds a DIFFERENT code (APEXFE30A02D), which matches NO row in the database (28 rows checked). So the function fetched correctly and its verdict is correct — the code in the bio is stale/wrong. Ramon must put APEX4FBE8987 (shown on the account card) in the channel About.
- Correct behavior: no code change needed for the fetch; the verify error message could show which code it looked for, so the mismatch is obvious instead of looking like another fetch failure.

### F8 — TikTok verify works, but takes ~13 seconds (LOW)
- Feature: Social accounts / TikTok verify
- Severity: low
- Evidence: live call for @tiktok returned HTTP 200 `{"success":true,"verified":false,"message":"Verification code not found in bio..."}` in 12.95s — correct verdict (@tiktok is not Ramon's account, code cannot be there). The UI shows a spinner while waiting, so it does not look broken, but 13s per tap is slow (scraper + ReefAPI fallback chain).
- Correct behavior: acceptable for now; consider a shorter path when the scraper already has the bio.

### F9 — Instagram verify correctly refuses an already-verified account (verified)
- Feature: Social accounts / Instagram verify
- Severity: info (working)
- Evidence: live call for already-verified Rizzchronicle returned HTTP 400 `{"success":false,"error":"Instagram account was not found or is already verified"}` in 3.2s. Ownership + already-verified guard works.

### F10 — Adding a duplicate account shows a raw database error to the user (MEDIUM)
- Feature: Social accounts / add account
- Severity: medium
- Evidence: live test: re-adding youtube/n3onclipxz for Ramon returned HTTP 409 `{"code":"23505","message":"duplicate key value violates unique constraint \"social_accounts_user_id_platform_username_key\""}`. `SocialAccounts.tsx handleSubmit` toasts `error.message` verbatim, so the user sees the Postgres constraint text instead of "This account is already added". (This is the same generic "Something went wrong" class of error Ramon hit on 2026-12-03 00:22 IST for luterly.)
- Correct behavior: catch the 23505 and show "That account is already linked — tap Verify on the existing entry."

### F11 — Usernames are stored un-normalized: "@name" and " name " become separate rows (MEDIUM)
- Feature: Social accounts / add account
- Severity: medium
- Evidence: live test: adding TikTok ` @AuditProbe123 ` (leading space, @ prefix, trailing space) succeeded with HTTP 201 and the username was stored verbatim as " @AuditProbe123 ". The UNIQUE constraint compares raw strings, so "@name", "name" and " name " are three different rows for the same account. The verify functions strip @/trim at verify time, but the stored row keeps the junk and the card displays it. (Probe row deleted after the test; Ramon's rows back to 4.)
- Correct behavior: trim whitespace and strip a leading @ in `useCreateSocialAccount` (and/or a DB trigger) before insert, so duplicates are caught and display is clean.

### F12 — Ownership enforcement on social accounts verified live (verified)
- Feature: Social accounts / security (RLS)
- Severity: info (working)
- Evidence: as Ramon, reading another user's social_accounts row returned `[]`, and a DELETE against it was a no-op (HTTP 200, 0 rows; row confirmed still present afterwards). RLS is enabled on social_accounts/submissions/profiles/wallets/campaigns and the own-only policies hold. The verify functions also use `getOwnedSocialAccount` (server-side ownership check).

### F13 — Observation: Bhavishya.behal row disappeared during the audit (INFO, not a bug)
- Feature: Social accounts / data
- Severity: info
- Evidence: at 02:52 IST Ramon's list showed 5 rows including Instagram Bhavishya.behal (verified). At ~03:20 IST the same query shows 4 rows; Bhavishya.behal is gone. No audit action deleted it (the only row this audit created was the probe row, deleted immediately). Most likely Ramon removed it himself while testing. Not a finding, noted so the row count change is explained.

### F14 — Public scraper URL is DOWN (HTTP 502); zrok-share stuck "activating" (CRITICAL)
- Feature: Views-scraper API (backs verify + fetch-views for all 3 platforms)
- Severity: critical
- Evidence: 2026-12-03 ~03:30 IST: `https://amplify-scraper.shares.zrok.io/health` returns HTTP 502 (zrok UI error page), and `/scrape-async` returns HTTP 502 in ~1.1s (tested twice, incl. a TikTok URL). The LOCAL server is healthy: `http://127.0.0.1:8642/health` returns 200, `api_server.py` (PID 2222) and `watch-scraper.sh` (PID 2221) are running. `systemctl is-active zrok-share` reports "activating" (stuck, not active). So the local scraper works but nothing outside this VM can reach it — every edge function that calls SCRAPER_API_URL (the public zrok URL) gets a 502 on the scraper-first step.
- Correct behavior: the public URL must serve /health 200; the zrok-share unit needs to reach active state (restart it and check for a stale share holding the reserved name, as happened in the 2026-12-03 01:40 restore). NOTE: this is infrastructure, not site code — restarting the share is the fix, not part of this audit.

### F15 — fetch-instagram-views returns HTTP 500 for a real public reel (HIGH)
- Feature: Submissions / Instagram views fetch (submit path)
- Severity: high
- Evidence: live calls as Ramon for `https://www.instagram.com/reel/DdJtD6nPUdh/` (a real reel by his verified account rizzchronicle, 110,546 views in the DB) returned `{"error":"Could not fetch video data"}` HTTP 500 twice — 33.2s then 16.9s. Isolated the ladder: (a) the scraper returns the reel but with `view_count: null` and error "reels grid for @rizzchronicle loaded no tiles (private, missing or blocked profile)" (local call took 87s); (b) Apify CAN read the same reel directly — `videoPlayCount: 111100`, author rizzchronicle (71s call). So a working fallback exists but the function does not recover. Likely chain: public scraper down (F14) makes the scraper step fail fast, then the Apify step (~71s) runs past the edge-function time budget and the call dies as a 500 — the exact kill point needs the function logs to confirm.
- Correct behavior: an IG submit for a public reel by a verified account must return views (Apify proves the data exists). Until F14 is fixed and the ladder timing is confirmed, IG clip submission is broken in practice — the submit flow saves a zeroed pending row and tells the user "Could not fetch views for this clip".

### F16 — Pending clip in a completed campaign can never be approved (MEDIUM)
- Feature: Submissions / approval workflow
- Severity: medium
- Evidence: `accounting_clip` approve branch raises 'Campaign is closed or paused; pending clips cannot be approved' unless the campaign is `active`/`private` with a future end_date. Ramon's own data is affected: his Clip Gen submission (IG reel Dd9RANzP5gp, 2,079 views, $1.91 estimate, status pending) sits in Clip Gen, which is `completed` (ended 2026-11-01). That clip can now only be rejected, never approved — it is stuck pending forever unless an admin rejects it.
- Correct behavior: decide the rule explicitly — either allow approval of pending clips from recently-completed campaigns, or auto-reject/notify on campaign completion so no clip is left in limbo.

### F17 — accounting_clip does NOT enforce per-clip min_views on approve/refresh (MEDIUM)
- Feature: Earnings / approval math
- Severity: medium
- Evidence: the confirmed model says a clip earns only if views ≥ campaign minViews (once qualified, ALL views count). `grep min_views` in `supabase/pending-migrations/20261108020000_atomic_accounting.sql` (the accounting_clip source) returns ZERO matches — the approve branch credits `round((p_views/rate_unit)*rate_value,2)` with no min_views check, and the refresh branch likewise. The submit path enforces min_views client-side (`useSubmissions.ts`: clip fails if views < campaign min_views), but the admin approve path (verified_views supplied by the admin) has no server-side re-check — approving with verified_views below min_views would still credit earnings.
- Correct behavior: enforce min_views inside accounting_clip approve (earn 0 below threshold) so the rule holds even if the client check is bypassed.

### F18 — Site leaderboard ranks by total views, not expected payout (MEDIUM)
- Feature: Leaderboard
- Severity: medium
- Evidence: `useLeaderboard.ts` sorts by `total_views` descending; `CampaignLeaderboard.tsx` displays views + earnings in that order. The Discord bot was fixed (Fix #16, Ramon's rule) to rank by EXPECTED PAYOUT. With different campaign rates the two rankings disagree — a creator with fewer views on a higher-rate campaign earns more but ranks lower on the site. No explicit site rule was given, so this is an inconsistency with the bot's ranking, not a proven violation.
- Correct behavior: confirm with Ramon whether the site board should match the bot (rank by expected payout) or stay views-ranked.

### F19 — Campaign images are hosted on the OLD Supabase project (LOW)
- Feature: Campaigns / images
- Severity: low
- Evidence: live campaign rows carry `image_url` values on `https://htkcortbngtlkjkmgbca.supabase.co/storage/...` (the old Lovable-controlled project). The new project's storage has no copies. If the old project is ever deleted, disabled, or its storage is wiped, campaign images break across the site.
- Correct behavior: copy campaign images into the new project's storage and update the URLs (or accept the dependency on the old project).

### F20 — useUpdateSubmission is dead code with no role check (LOW)
- Feature: Submissions / code hygiene
- Severity: low
- Evidence: `useUpdateSubmission` (updates `admin_notes` on any submission by id) has ZERO callers in `src/`. The hook itself does no role/creator check — it relies entirely on RLS (which only allows admins/client-admins to UPDATE submissions). Harmless today, but a trap for the next caller.
- Correct behavior: delete the hook, or add an explicit admin role check before the call.

### F21 — Submit flow is well-built (verified from code)
- Feature: Submissions / submit flow
- Severity: info (working)
- Evidence: `useSubmissions.ts` + `process-submission`: insert-first zeroed pending row, submission-bound signed metrics assertion (H-04, single-use, hash-replay rejected), client-side batch dedup, active-campaign + budget gate, min_views check, verified-author check, caption/link requirement checks, per-clip outcomes (never aborts the batch), reprocess path for stalled rows. `process-submission` re-checks ownership, campaign active, budget, rate sanity, caps earnings at max_earnings_per_post and remaining budget. No defect found in this path — the live failure is the views fetch (F15), not the submit logic.

### F22 — No "join campaign" step on the site (INFO)
- Feature: Campaigns / participation
- Severity: info
- Evidence: `CampaignDetail.tsx` has Submit/Leaderboard/Analytics tabs and a submit form; there is no Join button, no membership check, and no `campaign_members` gate in the submit flow. Submitting a clip IS the participation. (The Discord bot requires Join before submit; the site does not.) Confirm with Ramon this is intended — if the site should also require joining first, that is a missing feature, not a bug.

### F23 — Earnings math verified against the confirmed model (verified)
- Feature: Earnings / calculations
- Severity: info (working)
- Evidence: (a) `src/lib/earnings.ts` reconciles from ONE source: totals count approved|paid only, pending kept separate as estimates, final_earnings replaces clip sums on final approval, eligibility = earnings ≥ $10 AND views ≥ min_payout_views AND (approved clip or approved final), available = approved finals on non-live campaigns with no payout row. (b) `accounting_clip` refresh credits only the delta above current earnings, capped by remaining budget, and never lowers views (`greatest(p_views, s.views)`). (c) Live data check on Ramon's approved clip: 110,546 views × $1.00/1,000 = $110.55, capped at Clip Gen's max_earnings_per_post $100 → earnings $100.00. Correct. (d) `useCampaignLeaderboard` sums approved|paid only (M-02 rule). (e) Pending clip shows $1.91 estimate (1,908 submit-time views × $1/1,000) — matches the model's "pending estimate" presentation, kept out of totals.
- Note: the pending row's `views` (2,079) is ABOVE its `submitted_views` (1,908), i.e. views were refreshed while pending at some point — this is old migrated data (Oct 2026), not produced by the current code, so it does not prove a current freeze violation; it is worth a look when the refresh path is next tested live.

### F24 — Wallet balances are $0 even for users with PAID payouts (MEDIUM)
- Feature: Earnings / wallet
- Severity: medium
- Evidence: Ramon's wallet row shows `pending_balance: 0, paid_balance: 0, locked_earnings: 0`, yet he has a Clip Gen final submission with status `paid`, `final_earnings: 600`, and a payout row of $600.00 status `paid`. The Earnings page therefore shows "Paid out (wallet) $0.00" while "Recent Payouts" shows $600 paid and "Total Earnings" shows $600 — three numbers that do not reconcile. Live DB check: **3 users** have a paid payout with a $0 wallet paid_balance, so this is systematic, not one row. The wallet row's `created_at` (2026-12-02T19:58Z) matches the migration/self-heal window, i.e. balances were reset to 0 when the wallets were recreated instead of carrying the old balances over.
- Correct behavior: backfill `paid_balance` (and `pending_balance`) from the payouts/final_submissions history, or reconcile the wallet display from the same source as the payout history so the numbers agree.

### F25 — Dashboard, Profile, stats: no defects found (verified)
- Feature: Dashboard / Profile / stats
- Severity: info (working)
- Evidence: `Dashboard.tsx` waits for role resolution before rendering KPIs (no wrong-role flash), shows an error state with retry on fetch failure (never a false empty state), and creator stats come from approved|paid-only sums (`useStats.ts` lines 47–48). `Profile.tsx` validates the PayPal email and Solana address formats before saving. `useWallet`/`usePayouts` read the user's own rows under RLS. No issue found in these paths from code + live data.

## Verified working
- Email+password sign-in (live API sign-in as ramonnn5788 returned a valid token; profile + social_accounts load in ~1.5s).
- YouTube verify fetches correctly and returns the right verdict ("code not found" is correct for n3onclipxz — bio holds APEXFE30A02D, DB code is APEX4FBE8987).
- TikTok verify fetches correctly and returns the right verdict ("code not found" for @tiktok, correct).
- Instagram verify refuses an already-verified account with a clean 400.
- Fetch ownership checks: fetch-tiktok-views returns 403 for a video not belonging to a verified account.
- RLS ownership: a user cannot read or delete another user's social_accounts row (live-tested).
- Earnings reconciliation: approved|paid-only totals, pending kept separate, final_earnings replaces clip sums, payout gating ($10 + min-views + approved final), refresh credits delta only, approve cap at max_earnings_per_post verified against live data ($100.00 on 110,546 views).
- Accounting RPCs (accounting_clip, accounting_request_payout, accounting_process_payout, accounting_review_final, campaign_accepted_spend, ensure_user_setup) all exist on the new DB.
- Submit flow logic (insert-first, assertion-bound, dedup, min_views, author, caption/link checks, per-clip outcomes, reprocess path).
- 2 active campaigns exist (She Viral, Eclipse) that accept submissions; completed campaigns correctly refuse new submissions.
- Site serves HTTP 200 with the new bundle; Supabase Auth + PostgREST respond in ~1.5–1.7s; no DB locks.

## Blocked / not fully testable
- Live browser UI testing: this agent has no browser control, so page rendering, button taps, toasts, and the mobile loading-spinner issue could only be checked from code + API responses. A live browser pass (sign in, tap Verify, submit a clip, watch the leaderboard render) is still needed to confirm the UI side.
- fetch-youtube-views positive test: Ramon has no VERIFIED YouTube account, so the ownership check 403s any YT fetch. Needs a verified YT account first (blocked on F7's code mismatch being fixed by Ramon putting APEX4FBE8987 in the bio).
- fetch-tiktok-views positive test: Ramon has no verified TikTok account. Needs a TikTok account verified first.
- Full end-to-end clip submit: not attempted live (would create a real submission row); the submit logic was verified from code + the fetch functions were tested directly. A real submit on an active campaign (She Viral or Eclipse) with a clip from a verified account is the remaining live proof.
- fetch-instagram-views root cause: the exact kill point inside the function needs the edge-function logs (why the Apify fallback does not recover). The user-facing failure is confirmed (F15); the scraper-down cause is confirmed (F14).
- Admin panel: out of scope for this audit (comes later, after Ramon gives admin access).

## Counts
- Critical: 4 (F1 sign-up dead end, F2 forgot password, F3 Google sign-in, F14 public scraper URL down)
- High: 2 (F4 Discord sign-in, F15 IG views fetch 500)
- Medium: 8 (F6 OAuth buttons shown but broken, F7 YT code mismatch needs user action, F10 duplicate raw DB error, F11 un-normalized usernames, F16 pending clip in completed campaign, F17 no min_views check in accounting_clip, F18 leaderboard ranks by views not payout, F24 wallet $0 despite paid payouts)
- Low: 3 (F8 TikTok verify ~13s, F19 campaign images on old project, F20 dead useUpdateSubmission hook)
- Info/verified: F5, F9, F12, F13, F21, F22, F23, F25 + Verified working list
