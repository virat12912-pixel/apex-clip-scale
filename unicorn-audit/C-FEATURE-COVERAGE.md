# C — Feature Coverage: Fix Re-verification (Division 2 ext.)

- Workstream: F (Product Experience, Fix Re-verification & Test Automation), UNICORN-LEVEL audit
- Date: 2026-12-03 (IST ~11:56–12:15; UTC 06:25–06:45)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Repo: ~/workspace/apex-site-fix — READ-ONLY for this workstream (no source modified)

## 0. Version anchoring

- Git HEAD at start and end: `3ce059f` ("Fix all admin-audit + E2E findings…"). Unchanged.
- Working tree: DIRTY throughout (54 changed paths) — the parallel fix agent's uncommitted batch. This audit verifies that batch.
- Live bundle at start: `index-BaEeOZYw.js` (md5 `f43608d709526f8394cb98dda65e6002`, 1,428,138 bytes).
- Live bundle at end: `index-BaEeOZYw.js` — unchanged. No deploy landed mid-audit.
- Decisive anchor: the local `dist/assets/index-BaEeOZYw.js` built from the dirty working tree has the SAME md5 (`f43608d7…`) as the live bundle. **The working-tree frontend is byte-identical to live.** Code-level frontend findings below are therefore live findings, not "will be live after deploy".
- Edge functions: verified redeployed by behavior (see per-item evidence). No Management API token was available in this environment (`SUPABASE_ACCESS_TOKEN` unset; the Supabase connector credential 401s, as the enterprise audit also found), so there was no `pg_proc`/`pg_cron` inspection. Live verification is behavioral via PostgREST + edge functions with real JWTs (API-level only; no browser).
- NOTE — `FIX-REPORT-QA.md` (named in the task brief) **does not exist** in the repo. There is no written fix report for this batch. Fix claims were derived from the working-tree diff itself (35 files, +1283/−478 vs HEAD `3ce059f`) plus the pending migration `supabase/pending-migrations/20261203110000_qa_backend_sql_fixes.sql` (applied live during the enterprise audit) and the enterprise audit's own re-verifications. Every verdict below cites live evidence, not the diff alone.

## 1. Scorecard

16 fix claims re-verified. **7 FIXED, 7 PARTIAL, 2 NOT FIXED.**

| # | Claim | Verdict | One-line evidence |
|---|---|---|---|
| 1 | B-CRIT-01 submit timeout + progress | PARTIAL | Timeouts + stage labels in live bundle; live browser submit still unverified (BLOCKED) |
| 2 | E1 payout honors requested amount | FIXED | Live loop: $10 request → $10.00 payout (was $100); wallet reconciles exactly |
| 3 | B-BE-01 demographics enforced | PARTIAL | Insert half FIXED live (400); review half not safely probeable live |
| 4 | B-BE-02 end_date completion | PARTIAL | Submit gate FIXED live (400); completion function unscheduled |
| 5 | B-BE-03 brand → client | FIXED | `brand` in live `CLIENT_ROLES`; role grant + redirect verified live |
| 6 | B-BE-04 update-all-views scoping + scheduler | PARTIAL | Scoping FIXED live (400 unscoped); scheduler removal uncommitted; dashboard button orphaned (F-NEW-01) |
| 7 | B-ADMIN-01 campaign edit UI | FIXED | Route + chunk live (200); server PATCH verified; form click needs browser |
| 8 | B-ADMIN-02 payout controls | FIXED | Controls in routed page; approve verified live (200); click needs browser |
| 9 | B-MED-01 clean duplicate message | PARTIAL | Mapping in live bundle + unit test; server still returns raw 409; toast needs browser |
| 10 | E3 clip URL validation | PARTIAL | Process gate FIXED live (400, clear); insert still accepts junk (201) |
| 11 | V2 verify rate limits | NOT FIXED | 0× 429 across 36 sequential + 15 concurrent verify calls + 35-call fetch control |
| 12 | U-HIGH-01 campaign images return 200 | PARTIAL | All 4 URLs still HTTP 400; graceful fallback now in live bundle |
| 13 | U-HIGH-02 Suspense fallback | FIXED | Spinner + "Loading…" in live bundle (was `fallback={null}`) |
| 14 | U-HIGH-04 brand workspace | FIXED | Brand redirects to `/client`, client sidebar; see #5 |
| 15 | U-HIGH-05 onStage wiring | FIXED | `onStage` passed in CampaignDetail + MySubmissions; stage + elapsed labels in live bundle |
| 16 | FIN-02 global payout guard scoping | NOT FIXED | Re-proven live, BOTH arms, with a *pending* global payout; control lifts the block |

## 2. Per-claim re-verification (live evidence)

Test accounts used (only): creator `qa-creator-unicorn-20261203@example.com` (`c052e49e-dd1a-4a7e-bea1-66e1e425f150`, fresh sign-up for this audit), admin `qa-admin-test-20261203@example.com` (`538b4a79-a70e-434f-9879-064687e947eb`), brand `qa-brand-unicorn-20261203@example.com` (`678bebf4-17ae-4559-a73c-cc5929b7c9af`). No real users' data touched. No real money moved: the $10 test payout was requested/approved/marked-paid as a DB status flag only (no external transfer exists in that path), mirroring the E2E and VERIFY-FIXES test loops.

### 2.1 B-CRIT-01 — submit timeout / progress — PARTIAL
- Live bundle contains the fix: `SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS = 60_000`, 2 attempts, `SUBMIT_PROCESS_TIMEOUT_MS = 60_000` (`src/lib/timeouts.ts`); `CampaignDetail.tsx:225` passes `onStage`; button label renders stage + `Clip {done+1} of {total} · {elapsed}s`; `MySubmissions.tsx:81` wires `onStage` for reprocess. Unit test for timeout detection passes (`tests/qaFrontendFixes.test.ts`).
- Supporting live timing: a real IG fetch took 25.6s (inside one 60s attempt); the fetch ladder now carries a 40s overall budget (`fetch-instagram-views`, E5 comment).
- NOT verified: an actual submit completing in the browser. Subagents cannot operate a live browser. The worst case is still ~3 min of bounded waiting (2×60s fetch + 60s process) with stage text — no longer infinite, but still long. **BLOCKED for browser proof; needs the parent agent's browser.**

### 2.2 E1 — payout honors the requested amount — FIXED (live)
Full loop executed live against campaign `UNICORN-F-E1` (`8884393e-97c2-4a9c-9d90-3b948c85490a`, IG, $1/1,000 views, max $50/post, budget $1,000):
1. Real reel `https://www.instagram.com/reel/DdJtD6nPUdh/` submitted → `fetch-instagram-views` 200 in 25.6s (111,103 views, author `rizzchronicle`) → `process-submission` 200, earnings $50.00 (raw $111.10 capped at $50 max/post).
2. Admin `calculate-earnings` approve → 200, $50.00; wallet pending $50.00.
3. Final with screenshots inserted (201) → `review-final-submission` approve → 200 `{baseline:50, earnings:50, capped_to_baseline:true}`.
4. **Campaign payout request $10 → 200, payout `067928e4-3474-4b2e-a1c0-e0508c9112e8`, amount `10` (not $50), status pending, `reserved_amount: 10`.** Wallet: pending $50→$40, locked $0→$10.
5. Admin `process-payout` approve → 200, status `approved`; then `paid` → 200, status `paid`; wallet paid $10.00, locked $0. (Status flag only; no external transfer.)
- Global path also honored the amount: global $10 request → payout `297471fb-403d-4794-be7f-cb476ef231e4`, amount `10`, `campaign_id: null`, pending (later rejected as a FIN-02 control; see §2.16).
- The old behavior ($0.01 → $100.00) is gone: `accounting_request_payout` now sets `amount := round(p_amount, 2)` capped by `final_earnings`, per the live-applied migration.

### 2.3 B-BE-01 — demographics / analytics screenshots enforced — PARTIAL
- Insert half FIXED live: creator insert of a `final_submissions` row with both screenshot columns NULL → **HTTP 400** `Final submission requires both a demographics screenshot and an account analytics screenshot` (trigger `trg_final_screenshots_required`, code `P0001`). The insert that previously returned 201 now fails.
- Review half NOT directly probeable live by this audit: creating a submitted NULL-screenshot final is now impossible (the insert trigger blocks it), and the one pre-existing submitted NULL-screenshot final found live (`174f2821-c9e4-4b3a-869c-e5a32a2142d1`) belongs to another party — approving it to test the guard would mutate someone else's record, so it was NOT touched. The guard exists in the live-applied migration (`accounting_review_final` raises `Final submission is missing required verification screenshots` on approve; reject still allowed) and the enterprise audit confirmed the migration applied. Verdict PARTIAL on that basis, not on a live review refusal.
- Positive control: a final WITH dummy screenshot URLs inserted (201) and approved normally (§2.2 step 3).

### 2.4 B-BE-02 — campaign end_date — PARTIAL
- Submit gate FIXED live: campaign `UNICORN-F-EXPIRE` (`dd9d9c2d-21cf-4562-b9bb-23e933d193df`) created active, then admin PATCHed `end_date` to 2026-12-01. Creator insert of a submission → **HTTP 400** `Campaign is closed or has ended; new submissions are not accepted` (trigger `trg_submission_campaign_open`). Previously the clip would have processed with an unpayable estimate.
- Completion path NOT FIXED (scheduling): `complete_expired_campaigns()` is referenced **nowhere** outside its own migration file — no edge function, no UI call, no cron, no pg_cron evidence obtainable from the API level. The function exists in the live DB per the enterprise audit's `pg_proc` check (this audit could not re-confirm existence without invoking it or SQL access, and invoking it was deliberately NOT done: it would complete any expired active campaign on the platform, including other workstreams' rows). Paused campaigns are correctly excluded by design. A campaign whose end_date passes still sits `active` until something calls the function. At audit end there were 0 active+expired campaigns live, so nothing is currently stuck — the gap is the missing schedule, not a stuck row.

### 2.5 B-BE-03 — brand → client flow — FIXED (API + bundle level)
- Live bundle contains `CLIENT_ROLES = ["brand","client_admin","client_manager","client_viewer"]` (2 occurrences) and `isClientRole("brand") === true`; new unit test asserts it (`tests/rolePriority.test.ts`, B-BE-03 case).
- Live: fresh user signed up, admin `admin-change-role` with `new_role: "brand"` → 200 `{old_role:"creator", new_role:"brand"}`; `user_roles` reads back `brand` (admin read and self read).
- `Dashboard.tsx:55`: `if (isClientRole(role)) return <Navigate to="/client" replace />` — a brand now routes to `/client` instead of bouncing to the creator dashboard. `AppSidebar` gives brand users the client nav (`homeUrl "/client"`, Client Dashboard + Manage Submissions).
- Remaining: the actual browser navigation (brand signs in → lands on `/client`) needs a browser pass. Also note: a brand with no campaign assignments sees the client empty state (`campaign_assignments` read returned `[]` for the test brand) — the workspace exists but is empty until an admin assigns campaigns. That is the designed state, not a defect.

### 2.6 B-BE-04 — update-all-views scoping + scheduler — PARTIAL (+ regression F-NEW-01)
- Scoping FIXED live: admin call to `update-all-views` with an empty body → **HTTP 400** `campaign_id (or user_id) is required — global view refresh is disabled. Refresh one campaign at a time.` The unscoped global run is refused by the deployed function. Campaign-end cleanup inside the function is now scoped to the refreshed campaigns (code).
- Scheduler PARTIAL: the dead GitHub cron (which pointed at the old project `htkcortbngtlkjkmgbca`) is deleted in the working tree — but the deletion is **uncommitted** (`D .github/workflows/update-views-cron.yml`, HEAD `3ce059f` still has it). Until pushed, the cron still exists on main. `config.toml` still has `project_id = "htkcortbngtlkjkmgbca"` (unchanged).
- **REGRESSION — F-NEW-01 (Medium):** `AdminDashboard.tsx:133` is the ONLY UI caller of `update-all-views` and it passes **no body** — so with scoping live, the admin "Refresh All Views" button now 400s on every click (toast "Refresh Failed"). The button gained an elapsed-time label ("Refreshing views… Ns") but the call it makes can never succeed. Fix needs a campaign picker / per-campaign scope on the button, or a scoped server-side loop. No test covers this (see TEST-AUTOMATION.md).

### 2.7 B-ADMIN-01 — campaign edit UI — FIXED (route + server path)
- Route `/admin/edit-campaign/:id` exists in `App.tsx` (admin-guarded), lazy chunk `AdminEditCampaign-MWwZ71p3.js` returns **HTTP 200** from the live site; the local dist chunk is byte-identical to live.
- Edit entry point wired: `AdminCampaignPayouts.tsx:177` has an Edit button navigating to `/admin/edit-campaign/${campaign.id}`.
- Server path verified live: admin PATCH on `campaigns` (the same call `useUpdateCampaign` makes) → 200; `UNICORN-F-E1` description updated and read back.
- Remaining: the form render + Save click needs a browser pass.

### 2.8 B-ADMIN-02 — payout controls — FIXED (routed page + server path)
- `AdminPayouts.tsx` is STILL unrouted dead code — but that is no longer the defect: Approve / Reject / Mark Paid now live in the ROUTED `AdminCampaignPayouts.tsx` (lines 234–252) via the shared `useProcessPayout` hook, and in `AdminUserDetail.tsx`. `useProcessPayout-D1Pcx10L.js` returns 200 from the live site.
- Server path verified live: admin `process-payout` approve on the $10 test payout → 200 `{status:"approved"}`; row reads back `approved`. The old raw-`fetch` to a hardcoded function URL in `AdminPayouts.tsx` was replaced by the shared hook (and that file's handler now uses the hook too).
- Remaining: the button click itself needs a browser pass. Note for cleanup: the dead `AdminPayouts.tsx` still exists (improved but unrouted); U-HIGH-03 is fixed by relocation, not by routing it.

### 2.9 B-MED-01 — clean duplicate message — PARTIAL
- Mapping is in the live bundle (`mapErrorToUserMessage`: duplicate constraint → "This clip was already submitted."; other unique violations → "This record already exists.") and unit-tested (`tests/qaFrontendFixes.test.ts`, including a no-"constraint"-leak assertion).
- Server behavior unchanged (by design): a duplicate insert live still returns **HTTP 409** with the raw message `duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"` (code `23505`). The clean message is produced client-side.
- Remaining: the actual toast on a duplicate submit needs a browser pass.

### 2.10 E3 — clip URL validation — PARTIAL
- Process gate FIXED live: creator inserts of `""` and `"hello"` as `clip_url` still return **201** (insert path unchanged — junk rows still land in the DB as pending 0-view rows). But `process-submission` on each now returns **400** with a clear message: `Clip URL is required and must be a valid video link.` / `Clip URL is not a valid URL. Paste the full link to the video.` The deployed `process-submission` is the new code (this also proves that function was redeployed).
- The fix's own comment says a DB CHECK on `submissions.clip_url` (closing the insert itself) is "owned by another workstream" — it has not landed. The junk rows created by this audit were deleted afterwards via `delete-submission` (200 each). E3 is half-fixed: no junk row can ever earn or process, but junk rows can still be created and still show as pending until processed.

### 2.11 V2 — rate limits on verify-* functions — NOT FIXED
- Code change exists: all three `verify-*-bio` functions now call `checkRateLimit` (per-user 10/min, per-account 5/min, 429 + `Retry-After`).
- Live behavior: **zero 429s observed.** 11 sequential `verify-tiktok-bio` calls (bogus account → fast 400s, no scraper burn) → 0× 429. A further 25 sequential → 0× 429. 15 CONCURRENT → 0× 429. Control: 35 rapid `fetch-tiktok-views` calls (nominal cap 30/min) → 0× 429. Total: 86 calls, 0 rate-limited.
- Interpretation: the limiter is an in-memory per-isolate bucket and the file itself documents it is "NOT shared across instances… Do not present this as a hard quota guarantee." Either the verify functions were not redeployed, or (more likely, given the fetch control also never trips) the per-isolate bucket simply never accumulates on this platform — every call lands on a fresh/rotated isolate. Either way the live quota-burn vector is unchanged: a caller can still fire unlimited verify calls. A DB-backed counter is the documented correct fix; it does not exist.

### 2.12 U-HIGH-01 — campaign images — PARTIAL
- All 4 live image URLs still fail: Eclipse, She Viral, Clip Gen, cs2 all **HTTP 400 `NoSuchKey`** on the old project host `htkcortbngtlkjkmgbca.supabase.co`. The objects do not exist on the live project at the same path either (checked during the enterprise audit; not re-checked — the stored URLs are unchanged). No image returns 200.
- What changed is degradation, not recovery: `CampaignImage` (new) renders a gradient placeholder with the campaign initial on `onError`, and `resolveCampaignImageUrl` re-points old-project storage URLs at the live project's bucket (so a copied object would load without a data fix). Both are in the live bundle and used on CampaignDetail, Campaigns list, and AdminSubmissions. Unit-tested.
- Verdict PARTIAL: the broken-grey-block symptom should now be gone (browser confirmation still needed), but the underlying data is still dead — the real campaign images still need re-uploading or row correction.

### 2.13 U-HIGH-02 — Suspense fallback — FIXED (code + bundle)
- `App.tsx` no longer uses `fallback={null}`: the `Suspense` fallback is now a full-screen spinner + "Loading…" text (in the live bundle; string found). The 5–20s blank black admin page should now show a loading state. Duration on a slow connection still needs a browser pass, but the mechanism is fixed at the only place it could be fixed.

### 2.14 U-HIGH-04 — brand workspace — FIXED (same evidence as §2.5)
- An approved brand now has somewhere to go: Dashboard redirects brand → `/client`; the client sidebar shows Client Dashboard + Manage Submissions; the brand role grant works live. The "Application Approved! … Go to Dashboard" screen now lands on a brand-appropriate area rather than the creator dashboard. Browser navigation still unproven (BLOCKED), and the workspace is empty until campaigns are assigned — both noted, neither blocks the verdict.

### 2.15 U-HIGH-05 — onStage wiring — FIXED (code + bundle)
- `CampaignDetail.tsx:225` passes `onStage` (stage, done, total) into `useSubmissions`; `MySubmissions.tsx:81` passes it for reprocess; the hook emits `fetching_views` (with attempt `1/2`), `processing`, and per-stage labels ("Checking campaign requirements…", etc.) plus elapsed seconds. Live bundle contains the `onStage` wiring and the stage strings. The button can no longer sit on a frozen "Checking clip 0 of 1…" — it advances per attempt with elapsed time. Live appearance still needs a browser pass.

### 2.16 FIN-02 — global payout guard scoping — NOT FIXED (re-proven live, both arms)
- The guards are still unscoped in BOTH migration files: `accounting_review_final` (`... AND (campaign_id=f.campaign_id OR campaign_id IS NULL)`) and `accounting_clip` reject path (`... AND (campaign_id=c.id OR campaign_id IS NULL)`). The fix batch never touched these lines.
- Live proof (test creator `c052e49e…`, all own test data):
  1. Campaign `UNICORN-F-TT` (TikTok) full loop: Zach King clip 7714348533188463902 → 3,700,000 views → approve $50 → final approved $50.
  2. Global payout request $10 → 200, payout `297471fb-403d-4794-be7f-cb476ef231e4`, `campaign_id: null`, status pending.
  3. **Review-final approve on the OTHER campaign's submitted final (`UNICORN-F-E1B` final `6fb6ea4a…`, $0 baseline) → HTTP 409 `Cannot reconcile analytics while payout is processing or paid`.** Final unchanged (submitted, $0). The message IS on the edge `SAFE_RPC_MESSAGES` allowlist, so it surfaces verbatim.
  4. **Reject of the approved TikTok clip while the global payout is pending → HTTP 409 `Cannot reverse clips with a processing or paid payout`.** Both FIN-02 arms reproduce.
  5. Control: admin rejects the global payout (200) → the same final review immediately succeeds (200, `$0` baseline). Wallet reconciles throughout (pending $90, locked $0, paid $10.00 after the E1 $10 payout was marked paid).
- Note this is STRONGER than the enterprise audit's evidence: the block fires on a merely PENDING global payout, not just a paid one. Any user who requests a global payout bricks their own future finals and reversals until that payout is resolved. This is the highest-value remaining money-path bug.

## 3. Feature-status changes since the enterprise audit's 49-feature map

| Feature | Enterprise status | Now | Evidence |
|---|---|---|---|
| Campaign edit (admin) | Dead (no UI) | Working (route + server path) | §2.7 |
| Payout approve/reject/mark-paid (admin) | Dead (unrouted page only) | Working (routed page + server path) | §2.8 |
| Brand workspace / client area | Dead | Working (redirect + sidebar + role) | §2.5/2.14 |
| Submit progress feedback | Looks hung | Stage + attempt + elapsed | §2.15 |
| Campaign rules display | Missing | Shown (hashtags, links, min payout views) | J-PRODUCT-EXPERIENCE.md |
| Campaign images | Broken block | Graceful fallback (data still dead) | §2.12 |
| Admin lazy-load | Blank black screen | Spinner fallback | §2.13 |
| Number formatting (B/T) | "1000011.4M" | K/M/B/T compact | J-PRODUCT-EXPERIENCE.md |
| Duplicate-name dedup | Renders twice | Same-id dedup only | J-PRODUCT-EXPERIENCE.md |
| Admin "Refresh All Views" | Worked (global) | **REGRESSED — always 400s** | §2.6, F-NEW-01 |
| Verify rate limiting | Absent | Claimed in code, ineffective live | §2.11 |
| Campaign expiry completion | Absent | Function exists, still unscheduled | §2.4 |
| Global payout guard | Broken (FIN-02) | Still broken (re-proven) | §2.16 |
| Clip URL validation | Absent | Process-gate only | §2.10 |
| Duplicate-submit message | Raw constraint | Clean mapping in bundle | §2.9 |

## 4. New bugs found (this workstream)

| ID | Severity | Title | Evidence / reproduction |
|---|---|---|---|
| F-NEW-01 | Medium | "Refresh All Views" orphaned by the B-BE-04 scoping fix — AdminDashboard calls `update-all-views` with no body, function now requires `campaign_id`/`user_id`, so every click 400s | Live: admin empty-body call → 400 with the scope error. Code: `AdminDashboard.tsx:133` is the only UI caller and passes no `body`. Toast says "Refresh Failed". Per-clip refresh still works. |
| F-NEW-02 | Medium | B-CRIT-01's own reproduction was confounded: reel `DdJtD6nPUdh` is by @rizzchronicle, NOT @instagram — the ownership check 403s after a ~26s fetch | Live: `fetch-instagram-views` as a creator verified only as @instagram → 403 `The video must belong to one of your verified Instagram accounts` (26.2s). oEmbed author is `rizzchronicle` (embed HTML, 23 hits). After admin-verifying @rizzchronicle the same fetch 200s in 25.6s. The first audit's B-CRIT-01 clip (submission `faf99708…`) was therefore also an author-mismatch case, not a pure hang. Product gap: the UI cannot know the author without the slow fetch, so a creator submitting a misattributed reel waits ~26s for the mismatch error. |
| F-NEW-03 | Low | Dead-cron removal + old-project pointers not yet live: cron deletion uncommitted; `config.toml` still `project_id = "htkcortbngtlkjkmgbca"` | `git status`: `D .github/workflows/update-views-cron.yml` uncommitted; `supabase/config.toml:1` still old project. The cron still exists on main and still targets the old project. |
| F-NEW-04 | Low | Repo `.env` anon key is rejected live ("Invalid API key") | Admin sign-in with the `.env` `VITE_SUPABASE_PUBLISHABLE_KEY` (JWT format) → 401 `Invalid API key`; the `sb_publishable_…` key shipped in `src/integrations/supabase/client.ts` works. Anything relying on `.env` for auth (local dev, scripts) fails. Key values are not reproduced here. |

## 5. Confirmed vs suspected vs blocked

- **Confirmed (live evidence):** E1 fixed; B-BE-01 insert fixed; B-BE-02 submit gate fixed; B-BE-03 fixed; B-BE-04 scoping fixed; B-ADMIN-01/02 server paths + routes fixed; FIN-02 still broken (both arms); V2 ineffective live; E3 process-gate fixed / insert open; U-HIGH-01 images still dead; F-NEW-01 regression; F-NEW-02 author mismatch.
- **Suspected (code + bundle only, no live behavioral proof):** B-CRIT-01 timeout actually resolving a hung submit in-browser; U-HIGH-02 spinner duration on slow connections; U-HIGH-05 stage labels rendering during a real submit; B-MED-01 toast text on a real duplicate submit; brand landing on `/client` in a real sign-in. All five share one cause: no live browser in this workstream.
- **Blocked:** any live-browser verification (submit flow, duplicate toast, admin edit form save click, payout button click, brand navigation, mobile viewport, console errors). Needs the parent agent's browser. Also blocked: `complete_expired_campaigns` invocation (unsafe — would complete other workstreams' campaigns) and `pg_proc`/`pg_cron` inspection (no Management API token in this environment). Also not re-run: the enterprise audit's other live checks (ledger, security probes) — out of scope for this workstream.

## Appendix A — Test data inventory (this audit; do NOT delete until Ramon authorizes cleanup)

- Users: creator `qa-creator-unicorn-20261203@example.com` `c052e49e-dd1a-4a7e-bea1-66e1e425f150`; brand `qa-brand-unicorn-20261203@example.com` `678bebf4-17ae-4559-a73c-cc5929b7c9af` (role `brand`; sign-up password was generated in-session and not retained — admin reset required if re-login is needed).
- Campaigns (all created by admin `538b4a79…`): `UNICORN-F-E1` `8884393e-97c2-4a9c-9d90-3b948c85490a`; `UNICORN-F-EXPIRE` `dd9d9c2d-21cf-4562-b9bb-23e933d193df` (end_date 2026-12-01, active); `UNICORN-F-E1B` `8786bb29-5336-4c24-a509-b2b29f42d844`; `UNICORN-F-E1C` `0177eeff-ff69-474c-a816-a25251094a6e` (unused); `UNICORN-F-TT` `da76d490-4034-4d4d-a608-eba36dfb4110`.
- Submissions: E1 approved `a9e22f2e-5e8d-4e45-a1a4-b807dfca5dd5` ($50.00, 111,103 views); TT approved `bff1f82e-013f-4435-b210-6edae1f723b7` ($50.00, 3,700,000 views). Junk rows `75fac0d0…`, `b92fea98…` and E1B pending `7056d4da…` were deleted via `delete-submission` (200).
- Finals: E1 `c700ccc3-6f92-417b-96db-2d6db48cbfd0` approved $50; E1B `6fb6ea4a-bccd-480c-a475-b7c18472e528` approved $0 (FIN-02 control); TT `f679f07a-5118-4fbb-8a44-3f07fadf0538` approved $50.
- Payouts: E1 campaign `067928e4-3474-4b2e-a1c0-e0508c9112e8` $10.00 **paid** (test payout, status flag only, no external transfer); global `297471fb-403d-4794-be7f-cb476ef231e4` $10.00 **rejected** (FIN-02 control).
- Social accounts (creator): IG @instagram `c335ac15-6a95-42cf-93aa-d5ddb63cc0d5` verified; IG @rizzchronicle `d09d5985-cdf7-40da-9027-631a66d500b2` verified; TikTok @zachking `54cff42c-fb42-4215-b97b-baea83c8e636` verified. All admin-verified for test purposes.
- Wallet (creator): pending $90.00, locked $0.00, paid $10.00 — reconciles: $100.00 earned − $10.00 paid = $90.00.
- Other agents were active concurrently (campaigns `QA-FIX *`, `ENT-*`, `UNICORN-FRAUD-*` appeared during this audit). Nothing belonging to them was modified, except the shared test-creator flow above is all own data.
