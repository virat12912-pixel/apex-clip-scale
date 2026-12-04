# Fix Report — Admin Audit + E2E Findings (all fixed)

- Date: 2026-12-03 (IST)
- Target: NEW Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1), site https://amplifyclipping.lovable.app, repo ~/workspace/apex-site-fix
- Source findings: ~/workspace/apex-site-fix/AUDIT-ADMIN-SIDE.md (A1–A7) and ~/workspace/apex-site-fix/E2E-TEST-REPORT.md (B1–B3 + rule enforcement)
- GitHub: fix commit `ff3507bc` on main (push via connector) + delete commit `c95d0b1a` (AdminBalances.tsx). Local commit `3ce059f` mirrors the same change.
- Edge functions: all 20 redeployed via Management API (HTTP 201, 0 failed).
- SQL: 5 functions replaced live via Management API SQL (HTTP 201).
- Site: redeployed via Lovable `deploy_project` (no credits), deployment `25a5095a-b004-49c7-8e64-9e99060a9852`. Live bundle `index-DqlwB46V.js` (same hash as the local build) contains the "Overspent:" warning text and the new project ref ×1.
- Checks: `tsc -b` 0 errors, `deno check` 0 on all 8 changed functions, `npm test` 42/42, `npm run build` pass.
- F18 leaderboard ranking (views vs expected payout) was NOT changed — still needs Ramon's decision.

## Admin audit fixes

### A2 — Admin money actions now write admin_logs (MEDIUM)
- What: `accounting_clip`, `accounting_process_payout`, and `accounting_review_final` (in `supabase/pending-migrations/20261108020000_atomic_accounting.sql`) now INSERT into `public.admin_logs` inside the same transaction as the money action, so the log is atomic with the action.
  - `accounting_clip`: approve/reject log `approve_submission` / `reject_submission` (admin-only actions); delete logs `delete_submission` only when the actor is an admin (a creator deleting their own clip is not an admin action). Details: campaign_id, creator_id, views, earnings, earnings_before, status_before, reason.
  - `accounting_process_payout`: logs `process_payout_approve` / `process_payout_paid` / `process_payout_reject`. Details: user_id, campaign_id, amount, status, notes.
  - `accounting_review_final`: logs `review_final_approve` / `review_final_reject` (admin = `auth.uid()`). Details: user_id, campaign_id, verified_views, earnings, baseline, notes.
  - Refresh and threshold (system actions) are not logged.
- Live verification: pending — re-run in the verification pass (see VERIFY-FIXES-REPORT.md).

### A3 — Campaign "Hh" overspend corrected + warning (MEDIUM)
- Data fix: Hh `spent_budget` was $3,019.52 (stale pre-atomic-accounting figure). Recomputed from the accepted-only rule via `public.campaign_accepted_spend(Hh)` = **$2,620.73** (the approved final for the one creator replaces the clip sum) and stored that figure (via `set_config('app.accounting_rpc','on',true)` in a transaction, so the campaign guard allows it). Verified live: Hh now shows total_budget $1,000.00, spent_budget $2,620.73, status paused. The figure is still over budget — that is the true accepted spend, and it is now consistent with the helper, so future `accounting_clip` calls will keep it instead of restoring the stale figure.
- Warning: `src/pages/Campaigns.tsx` (campaign list) and `src/pages/AdminCampaignPayouts.tsx` (admin per-campaign view) now show a red "Overspent: $X spent against a $Y budget" line whenever `spent_budget > total_budget`. Verified in the live bundle (the string "Overspent:" is present in `index-DqlwB46V.js`).
- Note: Hh's status was left `paused` (not changed to completed); the task did not ask to change it.

### A4 — AdminBalances.tsx deleted (LOW)
- `src/pages/AdminBalances.tsx` (578 lines, no route, never imported — only self-references) deleted locally and from GitHub main (commit `c95d0b1a`). `tsc` and build pass without it.

### A5 — Approving a closed-campaign clip returns a specific error (LOW)
- What: `supabase/functions/_shared/accounting-handler.ts` now has a `SAFE_RPC_MESSAGES` allowlist of the application-level messages our own RPCs raise (e.g. "Campaign is closed or paused; pending clips cannot be approved", "Campaign budget is exhausted", "Total approved views are below the campaign minimum for payout", "This campaign does not accept clips from this platform"). When an RPC fails with a message on the allowlist, the handler returns it verbatim (409); anything else still returns the generic "Accounting operation failed" (L-06 — raw Postgres internals are never exposed).
- Live verification: pending — re-run in the verification pass.

### A7 — F16 auto-reject trigger now sets auto_rejected=true (LOW)
- What: `auto_reject_pending_on_campaign_complete()` in the atomic-accounting migration now sets `auto_rejected = true` alongside status/reason/earnings in its UPDATE. Applied live (verified in `pg_proc`: `has_flag = true`).
- Live verification: pending — re-run in the verification pass (complete a disposable test campaign and check the flag).

### A1 — Stuck pending clips (HIGH, from the audit; cleanup done as part of this fix)
- The 4 completed-campaign clips were already rejected in the earlier A1 cleanup. The 2 paused-campaign clips were tested here: `accounting_clip` was called directly with Ramon as actor on the Hh clip `00862e35` → it raises `P0001: Campaign is closed or paused; pending clips cannot be approved`, confirming they are truly stuck (approve requires status active/private). Both were therefore rejected with reason "Campaign ended before review" and `auto_rejected = true` (same guard-bypass transaction method as the A1 cleanup, using `set_config('app.accounting_rpc','on',true)`): Hh `00862e35` ($142.95 → $0) and Wrizz `cf38e7c5` ($0.00). Verified live: stuck pending in completed/paused campaigns is now **0**.

## E2E new bugs

### B1 — TikTok bio links double-escaped (HIGH)
- Root cause (found by the scraper fix): `~/workspace/custom-skills/views-scraper/scrapling_fetch.py`, `analyse_tiktok_profile` (and `analyse_tiktok_video`) returned the bio-link regex match raw, while every other string field goes through the `_js_str()` decoder. TikTok's page JSON escapes `/` as `\u002F`, so the link came back as literal `https:\u002F\u002Fyoutu.be\u002F...`.
- Fix at the source: both call sites now route the match through `_js_str(m)` (decodes all `\uXXXX` escapes generally, falls back to raw on failure). Scraper restarted (watchdog, new PID 37911). Verified live via the scraper API: @zachking `author_bio_link` = `https://youtu.be/ulVscDewRPI?si=-65KnrnwSiGHDeT2` (clean); @khaby.lame control = `null` (correct); bio text and follower counts unchanged.
- Defensive edge layer (so the site is robust even if the scraper ever returns an escaped value again): `unescapeUnicodeSequences()` added to `supabase/functions/_shared/scraper-api.ts` and applied to `bioLink` in `fetchProfileBioViaViewsScraper`; `fetch-social-profile` `parseProfileData` also unescapes bio links before URL validation. `fetchProfileBioViaViewsScraper` also gained an optional `deadlineMs` parameter (used by process-submission).
- Observation from the scraper fix (out of scope, pre-existing): TikTok currently serves some video pages in a different JSON shape (no `ItemModule`, `playCount` as a negative 32-bit overflow). A direct Scrapling video fetch returns `view_count: null` on that variant; video rows normally fall through to yt-dlp. Not changed — flagged only.
- Live verification of the end-to-end link rule: pending — re-run in the verification pass.

### B2 — fetch-instagram-views rejects /<username>/reel/<id>/ URLs (LOW)
- What: `extractReelId()` in `supabase/functions/fetch-instagram-views/index.ts` gained a third pattern for the profile-scoped form: `/instagram\.com\/[\w.]+\/(?:p|reel|reels)\/([\w-]+)/i`. The canonical `/reel/<id>/` and `instagr.am` forms still work.
- Live verification: pending — re-run in the verification pass.

### B3 — Below-min-views clips show a misleading $5 pending estimate (LOW, UX)
- What: `process-submission` now applies the F17 min_views gate to the pending estimate: if `views < campaign.min_views`, earnings are set to **$0** before the max-per-post and budget caps (which only ever lower earnings, so the $0 survives). The estimate now reflects the approve-time outcome.
- Live verification: pending — re-run in the verification pass.

## Rule enforcement (server-side — the headline E2E finding)

Rules set at campaign setup are now enforced in `process-submission` (the submit gate), so a direct API call cannot bypass them. The client hook still enforces them in the browser; this is the server backstop.

- **platforms**: after the campaign-active check, if `campaign.platforms` is non-empty and `submission.platform` is not in it, process-submission returns 409 "This campaign only accepts clips from: <platforms>" and does not process the clip. `accounting_clip` (approve) re-checks it too: raises "This campaign does not accept clips from this platform" (verified live in `pg_proc`).
- **min_views**: enforced at submit via the B3 $0 estimate (above) and at approve via the existing F17 gate.
- **required_hashtags**: the metrics assertion now carries the signed caption (see below). If the campaign requires hashtags and the signed caption lacks any of them, process-submission returns 409 "Missing caption: <tags>" and does not process the clip. An assertion minted before this deploy carries no caption → 409 "Could not verify caption requirements. Please fetch the clip details again." (the creator re-fetches; assertions expire in 5 minutes). The check mirrors `src/lib/campaignRequirements.ts#getMissingCaptionRequirements` (word-boundary regex) — the same helper is duplicated in process-submission with a note to keep the two in sync.
- **required_links**: the metrics assertion now carries the signed author handle. If the campaign requires links and the platform is TikTok/Instagram, process-submission reads the author's profile bio through the scraper (bounded 60s deadline, B1-fixed unescaping) and applies the same logic as `isBioLinkRequirementSatisfied` (TikTok <1,000 followers exempt; YouTube exempt; URL normalization identical to the client). A missing link returns 409 "Missing bio link: add <links> to your clickable profile link area." If the profile read itself fails (scraper down), the submission is allowed through with a warning log — blocking every submission on a scraper outage would be worse, and the client hook is the primary enforcement in that path. This fail-open-on-read-failure is documented in the code.
- **min_payout_views**: `accounting_request_payout` (campaign branch) now checks the admin-verified total on the approved final: if `f.verified_views < campaign.min_payout_views`, it raises "Total approved views are below the campaign minimum for payout". (Verified live in `pg_proc`.) The campaign row is now selected (not just locked) so `min_payout_views` is readable.
- **max_earnings_per_post / total_budget**: unchanged — already server-enforced (cap in process-submission and accounting_clip, budget cap + auto-complete).

### Metrics assertion change (enables the server-side hashtag/link checks)
- `supabase/functions/_shared/security.ts`: `MetricsAssertionClaims` gained optional `caption` and `authorUsername`; `verifyMetricsAssertion` returns them.
- `fetch-tiktok-views` and `fetch-instagram-views` sign the caption (description, truncated to 1000 chars to stay under the assertion's 4096-char limit) and the author handle (lowercased, `@` stripped). `fetch-youtube-views` signs the caption only (its author is a channel title, not a handle, and the bio-link rule is exempt for YouTube).
- Old assertions (minted before this deploy) carry neither field; the new checks treat a missing caption/handle as "cannot verify" (409, re-fetch) rather than failing open.

## Deploy record
- SQL applied live: 5 functions replaced via Management API (`accounting_clip`, `accounting_request_payout`, `accounting_process_payout`, `accounting_review_final`, `auto_reject_pending_on_campaign_complete`) — HTTP 201; verified in `pg_proc` (platform check, admin_logs, min-payout check, auto_rejected flag all present).
- Edge functions: all 20 redeployed via `deploy_functions.py` (Management API multipart) — HTTP 201, 0 failed.
- GitHub: fix commit `ff3507bc` (22 files via connector push_files; remote SHAs verified identical to local parent for all 11 modified tracked files — no divergence) + delete commit `c95d0b1a` (AdminBalances.tsx via delete_file). Sync record: `~/workspace/apex-site-fix.muse-github-snapshot-sync.json`. Note: plain `git push` has no credential in this environment; the connector push_files route was used. Local commit `3ce059f` mirrors the same change.
- Site: Lovable `deploy_project` (project `232a5a50-4930-4907-8d6d-1aad97fdd5e5`, deployment `25a5095a-b004-49c7-8e64-9e99060a9852`, no credits). Live bundle `index-DqlwB46V.js` matches the local build hash and contains the "Overspent:" warning text and the new project ref ×1.
- Data fixes applied live: Hh spent $3,019.52 → $2,620.73; paused clips `00862e35` + `cf38e7c5` rejected (reason "Campaign ended before review", auto_rejected=true); stuck pending in completed/paused campaigns 0.

## Verification
- Static: `tsc -b` 0 errors; `deno check` 0 on all 8 changed functions; `npm test` 42/42; `npm run build` pass.
- Live re-run of the E2E rule checks: **DONE** — full report at ~/workspace/apex-site-fix/VERIFY-FIXES-REPORT.md (run 2026-12-03 10:30–10:51 IST). **All 9 checks pass on final retry:**
  - 1a platforms: IG reel into TikTok-only campaign → 409 "This campaign only accepts clips from: tiktok", row stays $0 (was $5.00).
  - 1b min_views/B3: 219,700-view clip → process succeeds with **$0.00** estimate (was $5.00); approve also $0.
  - 1c hashtags: 5.3M-view clip without #mcdspartner via direct API → 409 "Missing caption: #mcdspartner".
  - 1d links: compliant Zach clip → $5.00 (B1 fixed, bio link clean); Khaby retry → 409 "Missing bio link…" in 9.3 s. **See reservation below.**
  - 1e min_payout_views: $10 payout with 9,218,100 approved views (< 10M) → 409 "Total approved views are below the campaign minimum for payout" (E2E: it succeeded).
  - 1f caps: 3.7M → $5, 13.2M → $5 (raw $3,700/$13,200); budget cap observed ($100).
  - 1g positive control: full loop submit → approve → final → payout $10 → approve → paid; wallet paid $10.00.
  - A2: **10 admin_logs rows** for the test admin (approve ×5, reject ×1, review_final_approve ×2, payout approve + paid) — was 0.
  - A5: approve in completed campaign → 409 "Campaign is closed or paused; pending clips cannot be approved" (was generic).
  - A7: completing a campaign auto-rejects the pending clip with `auto_rejected=true` (was false).
  - B1/B2: bio links clean (`https://youtu.be/ulVscDewRPI?si=…`, no `\u002F`); profile-scoped IG URL returns 107,864,485 views.
  - A3 (read-only): Hh spent $2,620.73, paused — confirmed, untouched. Check 8: 0 pending clips in completed/paused campaigns. F18: leaderboard still sorts by total_views desc — unchanged.
  - Cleanup: all 4 test users, 8 test campaigns, the paid $10 payout, both finals, all test submissions/social rows deleted; guard triggers verified re-enabled; zero residue by ID/URL/name. Table-count deltas vs baseline (campaigns +1, submissions +3, payouts +2, etc.) are the concurrent QA audit's rows, not verification residue; user-scoped tables match baseline exactly.
- **RESERVATION — required_links fail-open (1d):** the FIRST live Khaby attempt was admitted at $5.00 because the TikTok profile read timed out (process took 67.5 s ≈ the 60 s deadline) and the documented fail-open path allowed it; a standalone `fetch-social-profile` for @khaby.lame then 504'd after 151.4 s, confirming the read was hanging at that moment (while @zachking's read took 13.6 s). The rule enforces correctly whenever the profile read succeeds (verified twice), but a slow scraper read silently admits violations. This is the deliberate documented design choice (fail-open on read failure, to avoid blocking every submission on a scraper outage). If the link rule must hold under scraper slowness, it needs revisiting — fail-closed, or a longer/cached profile read. That is a design decision for Ramon, not a code bug; it was not changed in this fix set.
- Independent confirmation: the concurrent QA audit (QA-AUDIT-REPORT.md) verified A2, A5, A7, A1, A3, A4 live during its run, and noted the fix deploy landing mid-audit (bundle index-DBjbrHEB.js → index-DqlwB46V.js, git 5789a69 → 3ce059f). The QA audit's own NEW findings (1 Critical, 6 High, 11 Medium, 14 Low) are a separate workstream — Ramon said "Keep doing and fix them all in end" — and are NOT part of this fix set.
