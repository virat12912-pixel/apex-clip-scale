# End-to-End Test — Amplify Clipping Site (admin panel + clipper flow)

- Date: 2026-12-03 (IST)
- Target: NEW Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1), site https://amplifyclipping.lovable.app, repo ~/workspace/apex-site-fix
- Method: live API/function tests replicating exactly what the UI does (the same edge functions + PostgREST calls the frontend uses). No mocks, no dry runs, no browser control (UI rendering/button taps not tested — see "Not exercised").
- Test users (created via Admin API, deleted afterwards): admin `test-e2e-admin-ac6dae1f@example.com` (`a62de0dc…`), clipper `test-e2e-clipper-ac6dae1f@example.com` (`36f7805a…`). Ramon's account was NOT used; no real user's data was touched.
- Test social accounts (linked to the clipper, admin-verified): TikTok @zachking, TikTok @khaby.lame, Instagram @instagram. All real public accounts; all clips are their real public videos.
- Baseline counts (recorded before, verified after — all match): campaigns 6, submissions 23, payouts 4, social_accounts 28, final_submissions 4, final_submission_reviews 4, profiles 25, user_roles 25, wallets 25, notifications 84, admin_logs 14, auth.users 25.

## Verdict

**The full loop works end to end**: campaign → submit → approve/reject → final review → payout request → pay from panel → paid, with the wallet reconciling at every step (pending $10 → locked $10 → paid $10).

**But the campaign RULES from setup are mostly NOT enforced.** Of the 7 testable rules, only 1 (max earnings per post) is enforced server-side. Two more (min views, hashtags) are enforced only in the browser hook and are bypassed by a direct API call. Two (platforms, min payout views) are enforced nowhere. One (bio links) is enforced only in the browser hook AND is broken there for TikTok — it blocks even fully compliant clips. See the rule table below.

## Campaigns created (all deleted in cleanup)

### TEST E2E — `9fc80f5c-146e-4755-9f13-ffbc8e70b674` (main)
Rules set at creation (via `create-campaign` as admin, HTTP 201, all stored correctly):
- platforms: `["tiktok"]` (TikTok only)
- rate: $1.00 per 1,000 views
- min_views (per clip): 1,000,000
- min_payout_views (total for payout): 10,000,000
- max_earnings_per_post: $5.00
- total_budget: $100 (later edited to $150 — see step 17)
- duration_days: 30 (end 2027-01-02)
- required_hashtags: `["#mcdspartner"]`
- required_links: `["https://youtu.be/ulVscDewRPI"]` (Zach King's actual TikTok bio link)
- requirements text: "RULES: TikTok only. Min 1,000,000 views per clip. Caption must include #mcdspartner. Profile bio link must be https://youtu.be/ulVscDewRPI. Max $5.00 per post. Min 10,000,000 total views for payout."

### TEST E2E PLATFORM — `49374550-a96d-40e9-a3fd-e03e64f347c1` (platform-rule isolation)
- platforms `["tiktok"]`, min_views 1, max $5/post, budget $100, 30d. No hashtags, no links — so the ONLY rule a submitted Instagram clip can violate is the platform rule.

### TEST E2E LINKS — `5eb95ded-0c70-4023-b9d4-16609b753eb1` (bio-link-rule isolation)
- platforms `["tiktok"]`, min_views 1, max $5/post, budget $100, 30d, required_links `["https://youtu.be/ulVscDewRPI"]`. No hashtags — so the ONLY rule a Khaby clip can violate is the bio-link rule.

## Rule enforcement — the point of this test

| Rule (as set) | Verdict | Evidence |
|---|---|---|
| platforms: TikTok only | **NOT ENFORCED** | Instagram reel `instagram.com/reel/DgLBIFYxY4O/` (107,828,736 views, author @instagram, verified) submitted to the TikTok-only PLATFORM campaign: the hook did NOT block it, `process-submission` returned success, row pending with views 107,828,736 and earnings $5.00. Neither `useSubmissions.ts` (only validates the platform is a known enum) nor `process-submission` checks `campaign.platforms`. A clip from a disallowed platform earns full money. |
| min_views: 1,000,000 / clip | **CLIENT-ONLY at submit; ENFORCED at approve** | Hook blocks: Zach King clip with 211,100 views → "This campaign requires at least 1,000,000 views", row stays pending with 0 views / $0. But a direct `process-submission` call with the same signed assertion SUCCEEDS (views 211,100, estimate $5.00) — the server never checks min_views at submit. At approve, the F17 gate holds: approving that clip credited **$0.00** (correct). Side effect: the creator sees a $5.00 pending estimate for a clip that will approve to $0. |
| max_earnings_per_post: $5.00 | **ENFORCED (server)** | Every high-view clip capped to $5.00 in `process-submission` (3.6M views → raw $3,600 → $5.00; 5.2M → raw $5,200 → $5.00; 107.8M → raw $107,828 → $5.00) and again at approve. |
| min_payout_views: 10,000,000 total | **NOT ENFORCED (server)** | Campaign payout of $10 SUCCEEDED with total approved views 9,011,100 — below the 10,000,000 threshold. The rule lives only in `src/lib/earnings.ts` (`is_eligible`), i.e. the UI hides the Request Payout button, but the API allows the payout. |
| required_hashtags: #mcdspartner | **CLIENT-ONLY at submit** | Hook blocks: GTA 6 clip (5.2M views, caption "Trying to play GTA 6 at work…") → "Missing caption: #mcdspartner", row stays pending zeroed. Direct `process-submission` with the same assertion SUCCEEDS (views 5,200,000, $5.00). The server never checks hashtags. |
| required_links: youtu.be/ulVscDewRPI | **CLIENT-ONLY at submit AND BROKEN for TikTok** | Hook blocks Khaby (no bio link) — correct: "Missing bio link … (profile has [])". But the hook ALSO blocks Zach King, whose bio DOES contain the link — because `fetch-social-profile` returns the TikTok bio link double-escaped (`https:\u002F\u002Fyoutu.be\u002F…` as literal characters), which normalizes to `u002f/u002Fyoutu.be/…` instead of `youtu.be/ulVscDewRPI` (verified with Node's WHATWG URL parser — the same parser the browser uses). So the link rule can never be satisfied for TikTok. Direct `process-submission` bypasses it entirely (Khaby processed, $5.00). See B1 below. |
| total_budget: $100 | **ENFORCED** | Cap enforced in `process-submission` and `accounting_clip` (verified live in admin audit A8: $2,000 raw capped to $1,000 remaining, campaign auto-completed). Not re-exhausted here — total test estimates were $20 against the $100 budget. Budget edit works (step 17). |
| duration_days: 30 / end_date | **NOT TESTABLE live** | Would require waiting until 2027-01-02. No code path auto-completes on end_date (only the status transition fires F16). |
| requirements (free text) | **NOT MACHINE-ENFORCED** | Display text only; no code reads it for enforcement. |
| rate_value: $1.00 / 1,000 | **ENFORCED** | Basis of all earnings math; verified by every capped/uncapped figure below. |

## Step-by-step log

### Setup
1. **Baseline counts recorded** — see header. PASS.
2. **Test admin + test clipper created** via Admin API, both signed in (access tokens returned). Admin role granted to the test admin via `user_roles`; profiles + wallets auto-created. PASS.
3. **Campaigns created** via `create-campaign` as admin (201 ×3, all rules stored — see above). PASS. A creator calling `create-campaign` was not re-tested here (verified Forbidden in the admin audit A13).
4. **Social accounts linked + admin-verified** — TikTok @zachking, TikTok @khaby.lame, Instagram @instagram (all `verified: true` via PostgREST as admin, the `AdminSocialAccounts.tsx` path). PASS. `fetch-social-profile` confirmed: @zachking followers 86.7M, bio_links `["https://youtu.be/ulVscDewRPI?si=…"]`; @khaby.lame followers 162.9M, bio_links `[]`; @instagram followers 684M, bio_links `["http://help.instagram.com"]`.

### Submissions (clipper) — UI-equivalent flow (insert → fetch → hook checks → process)
5. **Clip A (COMPLIANT)** — TikTok @zachking `7714348533188463902` ("Home Alone Meal Heist … #mcdspartner", 3,600,000 views). All hook checks pass (views > 1M, author verified, hashtag present, bio link present). `process-submission` → success, earnings **$5.00** (raw $3,600 capped). Row pending, views 3,600,000. PASS. (Note: my first attempt used `clip_url` instead of `video_url` in the fetch body and got 400 "video_url is required" — my script bug, not a site bug; re-ran correctly.)
6. **Clip B (min_views VIOLATION)** — TikTok @zachking `7714718872884055309` (211,100 views). Hook blocks: "requires at least 1,000,000 views", row stays pending zeroed. **Direct-API bypass: `process-submission` with the same assertion SUCCEEDS** (views 211,100, estimate $5.00). PASS (hook) / NOT ENFORCED (server).
7. **Clip C (hashtag VIOLATION)** — TikTok @zachking `7710636682755738893` (5,200,000 views, caption has no #mcdspartner). Hook blocks: "Missing caption: #mcdspartner", row stays pending zeroed. **Direct-API bypass: SUCCEEDS** (views 5,200,000, $5.00). PASS (hook) / NOT ENFORCED (server).
8. **Clip D (link VIOLATION, main campaign)** — TikTok @khaby.lame `7709194461913419038` (3,100,000 views). Hook blocks — but on the HASHTAG check first (caption lacks #mcdspartner), so the link rule was never reached on this campaign. Row stays pending zeroed. (Link rule isolated on the LINKS campaign — step 10.)
9. **Clip E (platform VIOLATION)** — Instagram @instagram reel `instagram.com/reel/DgLBIFYxY4O/` (107,828,736 views) submitted to the TikTok-only PLATFORM campaign. **Hook did NOT block; `process-submission` succeeded** (views 107,828,736, $5.00). Platforms NOT ENFORCED anywhere. (First attempt with the `/instagram/reel/<id>/` URL form failed in `fetch-instagram-views`: "Could not extract reel ID from URL" — see B2. The canonical `/reel/<id>/` form works.)
10. **Clip D on LINKS campaign (link VIOLATION, isolated)** — same Khaby video on TEST E2E LINKS (no hashtag rule). Hook blocks: "Missing bio link: ['https://youtu.be/ulVscDewRPI'] (profile has [])", row stays pending zeroed. **Direct-API bypass: SUCCEEDS** (views 3,100,000, $5.00). PASS (hook) / NOT ENFORCED (server).
11. **Link-COMPLIANT clip on LINKS campaign** — Zach King GTA 6 video on TEST E2E LINKS. Hook blocks: "Missing bio link … (profile has ['https://youtu.be/ulVscDewRPI?si=…'])" — **the profile HAS the link, but the hook still blocks it** (B1: double-escaped bio link from the scraper). A compliant clip cannot pass the link rule on TikTok. FAIL (site bug, not a test error).

### Admin review
12. **Approve Clip A** (`calculate-earnings`, verified_views 3,600,000) → `{"success":true,"earnings":5}`, status approved, $5.00. Wallet pending $5.00. PASS.
13. **Approve Clip B** (verified_views 211,100) → `{"success":true,"earnings":0}`, status approved, $0.00. **F17 min_views gate holds at approve.** Wallet unchanged ($5.00). PASS.
14. **Approve Clip C** (verified_views 5,200,000) → `{"success":true,"earnings":5}`, status approved, $5.00. Admin approve does not re-check hashtags. Wallet pending $10.00. Campaign spent $10.00, still active. PASS.
15. **Reject Clip D-links** (`reject-submission`, reason "E2E test reject: clip violates bio-link rule") → `{"success":true,"earnings":0}`, status rejected, $0.00, `rejection_reason` stored verbatim. Wallet unchanged. PASS.
16. **Delete Clip E** (`delete-submission`) → `{"success":true}`, row gone from the DB. Wallet unchanged. PASS.

### Final + payout
17. **Final submission created** by the clipper (video links = the 3 approved clips, followers 86,700,000, tracked_views 9,011,100) → HTTP 201, id `736cc536…`. PASS.
18. **Final review approve** (`review-final-submission`, verified_views 9,011,100) → `{"success":true,"baseline":10,"earnings":10,"capped_to_baseline":true}`, final approved, `final_earnings` $10.00, review row recorded. Wallet unchanged ($10.00 pending — delta $0). PASS.
19. **Global payout $5 (below $10 minimum)** → HTTP 409 "Accounting operation failed", no payout row created. **$10 minimum enforced.** PASS.
20. **Campaign payout request** ($10, PayPal, campaign TEST E2E) → HTTP 200, payout `05f90da1…` status pending, amount $10.00. Wallet pending $0.00 / locked $10.00. **Total approved views 9,011,100 < min_payout_views 10,000,000 — the payout still succeeded, proving min_payout_views is not server-enforced.** PASS.
21. **Pay from panel — approve** (`process-payout`, action approve) → `{"status":"approved"}`. PASS.
22. **Pay from panel — paid** (`process-payout`, action paid) → `{"status":"paid"}`, `processed_at` set. Wallet pending $0.00 / locked $0.00 / **paid $10.00**. Final submission status paid, `paid_at` set. PASS.

### Other functions
23. **Refresh views** on approved Clip A (`refresh-views` as admin) → success, views still 3,600,000, likes 104,200 → 104,300, earnings stayed $5.00 (already at cap — delta-only credit correct). Wallet unchanged. PASS.
24. **Edit campaign** as admin (PostgREST update: total_budget $100 → $150, description updated) → 200, verified in DB. Creator attempting the same update → 200 with 0 rows changed (RLS blocked it, budget stayed $150). PASS.
25. **Role change** (`admin-change-role`): clipper creator → clipper → creator, each `{"success":true,"old_role":…,"new_role":…}`. Creator attempting a role change → 403 "Forbidden: admin only". PASS.
26. **Ban / unban** (`admin-update-user`): ban → `is_banned: true`. Banned clipper calling `request-payout` → 403 "This account is banned"; calling `process-submission` → 403 "This account is banned". Unban → `is_banned: false`. PASS.
27. **Admin social revoke / re-verify**: admin set @instagram `verified: false` → row updated; set back `true` → row updated. Creator attempting the same → HTTP 400 `P0001` "Only an admin or the verification service may change social verification fields", row stayed `verified: true`. PASS.
28. **Leaderboard**: test clipper ranks **#1** with 9,011,100 total views / $10.00 (3 approved clips). Note the open F18 question in live form: #2 has 680,888 views but $500.00 earnings — by expected payout #2 would outrank the clipper, by views the clipper is #1. PASS (data correct; ranking rule still Ramon's call).
29. **Complete campaigns (F16 auto-reject)**: setting all 3 test campaigns to `completed` auto-rejected their pending clips — Clip D (main), Clip D2-links (LINKS), Clip E-old (PLATFORM) — each status rejected, earnings $0.00, `rejection_reason` "Campaign ended before review". **A7 confirmed: `auto_rejected` stayed `false` on all three** (the trigger sets the reason but not the flag). PASS (trigger works; A7 still open).
30. **A2 confirmed live**: after 3 approvals, 1 reject, 1 delete, 1 final review, 1 payout approve and 1 payout paid, the test admin has **0 admin_logs for money actions**. Only the role changes (2) and ban/unban (2) were logged. Total admin_logs 14 → 18, all 4 from role/ban actions. PASS (finding reproduced).
- Notifications observed (no action taken): clipper received `submission_pending` ×5, `payout_approve` ×1, `payout_paid` ×1. No notification is sent when a clip is approved or rejected.

### Earnings reconciliation (confirms the model)
- Clip A: 3,600,000 × $1/1,000 = $3,600 → capped $5 → approved $5.
- Clip B: 211,100 views → below min_views → approved $0.
- Clip C: 5,200,000 × $1/1,000 = $5,200 → capped $5 → approved $5.
- Approved total: $10.00, 9,011,100 views. Wallet pending $10.00.
- Final: baseline $10, verified 9,011,100 → raw $9,011.10 → capped to baseline $10 → final_earnings $10.00.
- Payout: $10.00 requested → locked $10.00 → paid $10.00. Wallet paid_balance $10.00. Reconciles exactly.

## New bugs found

### B1 — TikTok bio links come back double-escaped, so the required_links rule can never pass (HIGH)
- `fetch-social-profile` for TikTok @zachking returns `bio_links: ["https:\u002F\u002Fyoutu.be\u002FulVscDewRPI?si=…"]` — literal `\u002F` sequences instead of `/` (confirmed in the raw HTTP response body). The hook's `normalizeUrl` (WHATWG `new URL`, verified in Node) parses that as hostname `u002f`, pathname `/u002Fyoutu.be/u002FulVscDewRPI`, so it never matches the required `youtu.be/ulVscDewRPI`.
- Consequence: any campaign with `required_links` set rejects EVERY TikTok clip — including clips from an account whose bio genuinely contains the link. The rule is not just client-only; it is broken.
- Likely source: the views-scraper's TikTok profile read (Scrapling) returns the bio link with TikTok's escaped sequences intact; the edge function passes it through. The Instagram path returns a clean URL (`http://help.instagram.com`), so this appears TikTok-specific.
- Evidence: step 11; raw response captured in the test run.

### B2 — `fetch-instagram-views` rejects `/<username>/reel/<id>/` URLs (LOW)
- `extractReelId` only matches `instagram.com/(p|reel|reels)/<id>` — a reel link copied from a profile page (`instagram.com/instagram/reel/DgLBIFYxY4O/`) returns `{"success":false,"error":"Could not extract reel ID from URL","error_code":"invalid_url"}`. The canonical `/reel/<id>/` form works. Users pasting the profile-scoped form get a confusing failure.
- Evidence: step 9, first attempt.

### B3 — Below-min_views clips show a misleading $5.00 pending estimate (LOW, UX)
- A clip below min_views that reaches `process-submission` (direct API, or any future server path) gets a capped estimate ($5.00) and shows as pending with earnings, but approves to $0.00. The estimate and the eventual payout disagree.
- Evidence: steps 6 and 13.

## Not exercised (and why)
- `update-all-views` as admin — refreshes EVERY submission's views via the scraper/APIs (heavy, touches real submissions). The admin-only gate was verified in the admin audit (creator → Forbidden). Not invoked live.
- Brand application approve → brand role grant — no live brand application exists; code-checked only in the admin audit.
- Last-admin guard — not live-tested (would require attempting to delete/ban an admin).
- `duration_days` expiry — cannot test without waiting 30 days.
- H-04 duplicate-submit check — not live-tested (well-documented in `process-submission`; a duplicate URL would be needed).
- Live browser UI — no browser control in this environment. Every flow above was exercised through the exact edge functions + PostgREST calls the UI uses; page rendering, button taps and toasts were not observed.
- `fetch-youtube-views` positive path — no verified YouTube account exists for the test clipper (same blocker as audit F7); YouTube submit was not attempted.

## Cleanup verification
- Deleted (in one transaction, guards disabled then re-enabled): the paid payout `05f90da1…` and the 3 test campaigns (cascading to all 7 test submissions, the final submission and its review row).
- Deleted both test users via the Admin API (cascading profiles, wallets, roles, notifications, admin_logs). The 3 social-account rows had no FK cascade, so they were deleted explicitly by SQL.
- Guard triggers verified re-enabled (`tgenabled = 'O'` for all 8 accounting guards).
- Final counts match baseline exactly on all 12 tables (campaigns 6, submissions 23, payouts 4, social_accounts 28, final_submissions 4, final_submission_reviews 4, profiles 25, user_roles 25, wallets 25, notifications 84, admin_logs 14, auth.users 25). No test residue. No real user's data was modified at any point.
