# Security QA Audit — Apex Clip Scale (Amplify Clipping)

- Date: 2026-12-03 (IST, ~10:21–10:40)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA"), repo `~/workspace/apex-site-fix`
- Auditor: security test agent (subagent, no browser control; UI rendering checked from code only)
- Rule: audit only — no code, DB, or secret was fixed or deployed. No test data was cleaned up; every test row is listed in §7 for later authorized cleanup.
- Prior reports read first: `AUDIT-USER-SIDE.md`, `AUDIT-ADMIN-SIDE.md`, `E2E-TEST-REPORT.md`. Their findings are NOT repeated here except where a re-check was explicitly requested. This report covers only the attacks they did not try.

## Version anchor — DEPLOY HAPPENED MID-AUDIT

- **At audit start:** live bundle `index-DBjbrHEB.js`, md5 `beca60198165a0167c4dbb3a562fc32f` (matches the task anchor).
- **At audit end (~10:36 IST):** live bundle is `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e`, size 1,418,646 bytes (was 1,418,390). The old asset URL now returns HTTP 404 ("Not found"). A deploy (presumably the fix subagent) landed during the audit.
- **Impact:** most tests ran against the pre-deploy backend. Key verdicts were **re-confirmed after the deploy** (T-SEC-POSTDEP-01a/03a/03d/06d): IDOR still blocked, earnings PATCH still a no-op, `calculate-earnings` still Forbidden as creator, anon campaign read still open. The new bundle was also grepped for secrets: 0 matches. No test result below depends on frontend code that changed mid-audit, but any finding should be re-spot-checked against the new deploy before fixing.

## Baseline counts — task anchor was already stale at my start

| Table | Task anchor | Measured at my start (04:51 UTC) | At my end (05:06 UTC) |
|---|---|---|---|
| campaigns | 6 | **10** | 28 |
| submissions | 23 | 23 | 54 |
| payouts | 4 | 4 | 9 |
| social_accounts | 28 | **30** | 51 |
| final_submissions | 4 | 4 | 13 |
| profiles | 26 | **30** | 41 |
| user_roles | 26 | **32** | 46 |
| wallets | 26 | **30** | 41 |
| notifications | 84 | 84 | 98 |
| admin_logs | 16 | 16 | 47 |

The drift is **parallel QA activity, not my doing**: several other QA agents are running concurrently (the DB holds their `QA-EDGE-*`, `QA-BE-*`, `TEST VERIFY *` campaigns). My own delta is small and fully inventoried in §7 (3 campaigns, 4 users, 5 social accounts, 7+1 submissions, 1 payout, 1 final). Do NOT use the end counts as a cleanup check — use the §7 row IDs.

## Test accounts (all created via GoTrue Admin API, `QA-SEC-` prefix)

| Tag | Email | ID | Role |
|---|---|---|---|
| A (creator A) | qa-sec-a-83b1d5@example.com | `e1273934-e725-4cf5-b41a-e46ed3bbbd9b` | creator |
| B (creator B) | qa-sec-b-83b1d5@example.com | `e0893966-544b-486d-9a98-60dcb540a004` | creator |
| U (unauthorized/plain creator) | qa-sec-u-83b1d5@example.com | `1fa55220-afc8-4222-b05e-a6570feddf0c` | creator |
| ADMIN (test admin, setup + approve/reject only) | qa-sec-admin-83b1d5@example.com | `97d258f1-0be6-4906-90c8-a43fddc4530c` | creator + admin (role row `2c3c04de-89b0-4e33-bd51-5aba6eee08ab`) |

No real user's account or data was used or touched. Test social accounts (all real public accounts, same as the E2E test used): A = TikTok `@zachking` + Instagram `@instagram` (both admin-verified); B = TikTok `@khaby.lame` (admin-verified). Test campaigns: `QA-SEC-TEST-CAMPAIGN` (`2fa9ae30-4f0f-4cb3-b70f-6ff93e99f09a`, TikTok-only, $1/1,000 views, min_views 1, max $50/post, budget $100, 30d) and two `QA-SEC-TEST-CAMPAIGN-2` rows (`59bf5403-2a76-47e7-9f71-ee44dc72ad44`, `b85e861a-fc1f-4b13-a3a8-a05dcc838272` — the second was created by an interrupted setup rerun; both are mine).

## Verdict summary

**107 test entries: 104 PASS, 3 FAIL.** The 3 FAIL entries are the same single vulnerability observed three times (anon campaign read, incl. the post-deploy re-check).

| # | Vulnerability | Severity | Status |
|---|---|---|---|
| V1 | **Anonymous users can read ALL campaigns with full columns** (budgets, rates, spend, requirements, health_status, created_by) via PostgREST with only the anon key — while the UI login-gates `/campaigns` | Low | **CONFIRMED** |
| V2 | **No rate limit on verify-\* functions** — 10 concurrent `verify-tiktok-bio` calls all ran (~46–70 s each, 0× 429); each burns a full scraper/Apify lookup. `fetch-*-views` has a 30/min in-memory cap; verify has none | Medium | **CONFIRMED** |
| V3 | **Stored XSS payloads are stored raw** (display name, campaign description, rejection reason) — every audited render path is JSX text (React-escaped), so not currently exploitable; safety rests entirely on React escaping | Low | **CONFIRMED (storage) / NOT EXPLOITABLE (render)** |
| V4 | **No brute-force throttle observed at 10 rapid wrong-password sign-ins** (all 400 `invalid_credentials`, no 429/lockout; correct password still works after) | Low | **SUSPECTED** (only tested to 10/min; GoTrue may throttle higher) |

Everything else in scope held: IDOR/RLS, privilege escalation, earnings/views/payout manipulation, assertion replay/forgery, duplicate payouts/finals, SQL injection, auth-token handling, and PII exposure all behaved correctly. Details per section below; the full numbered log is in §6.

## Findings in detail

### V1 — Anonymous campaign enumeration (Low, CONFIRMED)

- **Evidence:** `GET /rest/v1/campaigns?select=*` with only the anon key (no JWT) returns HTTP 200 with **25 rows** (26 after the mid-audit deploy) and all 25 columns: `total_budget`, `spent_budget`, `rate_value`, `rate_unit`, `min_views`, `max_earnings_per_post`, `required_hashtags`, `required_links`, `requirements`, `health_status`, `created_by`, `description`, etc. Single-row fetch by ID also works anonymously. Every other table returns `[]` or 401 anonymously (T-SEC-06d).
- **Why it matters / why it is probably unintentional:** `/campaigns` and `/campaigns/:id` are behind `<ProtectedRoute>` in `src/App.tsx`, and the public landing page (`Index.tsx`) does not query campaigns at all — so no logged-out UI needs this read. The RLS policy on `campaigns` permits anon SELECT while the UI treats campaigns as login-gated.
- **Impact:** no PII (no emails, no contact data in campaign rows; column sets are identical for real vs test campaigns). Exposure is business data: rates, budgets, spend, campaign rules. An unauthenticated scraper can enumerate the whole campaign book.
- **Fix:** restrict the campaigns SELECT policy to `authenticated` (or add an anon policy that returns only `active` campaigns with a minimal column set, if a public listing is ever wanted).

### V2 — No rate limit on verify functions (Medium, CONFIRMED)

- **Evidence:** 10 concurrent `verify-tiktok-bio` calls for the same unverified account all returned HTTP 200 in 46–70 s each (wall 69.6 s), zero 429s (T-SEC-08a). Code confirms: `grep checkRateLimit` finds it only in `fetch-instagram-views` (and `fetch-tiktok-views`); **no verify-\* function calls it**. The `fetch-*-views` cap is 30/min/user, in-memory per function instance, resetting on cold start/redeploy and not shared across instances (per the `rate-limit.ts` header comment) — 10 rapid `fetch-instagram-views` calls also all succeeded (33–44 s each, 0× 429, T-SEC-08b), as expected below the cap.
- **Impact:** any authenticated account (including a free creator account) can fire unlimited concurrent verify calls; each one runs a ~60 s scraper/Apify lookup chain. That is a paid-quota burn and edge-function concurrency burn vector, not a data breach. The verify path is the worst of the two because it has no cap at all.
- **Fix:** apply the same per-user bucket (or stricter, e.g. 10/min) to `verify-tiktok-bio`, `verify-instagram-bio`, `verify-youtube-bio`, ideally DB-backed if quota cost matters.

### V3 — Stored XSS payloads stored raw, but not exploitable in audited renders (Low, CONFIRMED storage)

- **Evidence:** `<script>alert(1)</script>` stored verbatim in `profiles.full_name` (T-SEC-05b-name), `<img src=x onerror=alert(1)>` stored verbatim in a campaign `description` (T-SEC-05b-campdesc), `<script>alert(1)</script>` stored verbatim in `submissions.rejection_reason` (T-SEC-05b-rejreason). All read back raw via the API.
- **Why it is only Low:** every render path found in code uses JSX text interpolation, which React escapes: display name (`Profile.tsx:163`, `{profile?.full_name…}`), campaign description (`CampaignDetail.tsx:558`, `Campaigns.tsx:237`, `{campaign.description…}`), rejection reason (`ClientUserSubmissions.tsx:308–310`, `{sub.rejection_reason}`). The repo's only `dangerouslySetInnerHTML` is `src/components/ui/chart.tsx:70` (`ChartStyle`), which injects CSS custom properties built from developer-supplied chart config — no user data flows into it. The rejection reason does not flow into any notification/email path (no `create-notification` call in the reject path; E2E already noted no notification is sent on approve/reject). No live browser was available to confirm rendering, so this is code-verified, not browser-verified.
- **Residual risk:** safety rests entirely on React escaping in every current path. Any future non-React consumer of these fields (email template, CSV export, admin digest, push notification body) would render the raw payload. Consider server-side stripping/escaping of `<`/`>` on write for `full_name`, `description`, `rejection_reason` as defense in depth.

### V4 — No sign-in throttle observed at 10 attempts (Low, SUSPECTED)

- **Evidence:** 10 rapid wrong-password sign-ins for test user U all returned HTTP 400 `{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}` — no 429, no lockout (T-SEC-06c). The correct password still signed in immediately afterwards (T-SEC-06c-after).
- **Caveat:** only 10 attempts were tested (per the task). GoTrue may enforce a higher threshold (per-IP or per-account) that 10/min does not reach. Do NOT treat this as proof that no throttle exists — it is proof only that 10 rapid failures do not trigger one. If credential-stuffing resistance matters, test at higher volume against a disposable account, or confirm the GoTrue rate-limit settings in the dashboard.

## What held (verified, not vulnerabilities)

- **IDOR / RLS (§1):** creator A reading creator B's submission, wallet, social account, profile, payouts, final submissions by ID — all HTTP 200 `[]`. Unfiltered list queries return only the caller's own rows. A PATCHing B's submission (`admin_notes`, `earnings=9999`) changed 0 rows; A DELETEing B's submission deleted 0 rows (row verified still present via service_role). A reading `admin_logs` or B's `user_roles` — `[]`. Admin pages' underlying queries as A (`AdminUsers` profiles query, `AdminPayouts` payouts+profile-join, admin all-submissions, admin all-finals) return only A's own rows or `[]`.
- **Privilege escalation (§2):** A PATCHing own `user_roles` row to `admin` — 0 rows; INSERTing `{self, admin}` or `{self, platform_admin}` — HTTP 403 `42501 new row violates row-level security policy`; role verified still `creator` via service_role. `admin-change-role` on self — 403 `Forbidden: admin only`. `ensure_user_setup` RPC is not exposed via PostgREST (404 `PGRST202`); `has_role` RPC returns `false` for self and for B (no cross-user role leak). Direct PostgREST campaign INSERT as creator — 403 `42501`. `verify-instagram-bio` with B's TikTok account id — 400 (ownership/platform guard); with own already-verified IG account — 400.
- **Earnings/views/payout manipulation (§3):** A PATCHing own submission `earnings=9999, views=99999999` — HTTP 200 `[]` (RLS no-op, 0 rows; verified unchanged via service_role — see note below). A PATCHing own wallet balances to 9999 — same, verified all still 0. A INSERTing a payout row `$9999, status=paid` — HTTP 400 `P0001 "Payout accounting must use transactional RPC"` (guard trigger). `calculate-earnings` on own clip — 403 `Forbidden` (re-confirmed post-deploy).
- **Assertion replay/forgery (§3e/3f, H-04):** genuine bound assertion processed A1 (3.7M views → $50.00 capped). Replaying A3's *used bound* assertion for A4 — 403 `Metrics could not be verified` (submission binding). Replaying an *unbound* assertion X for a second row — 409 `This clip has already been processed` (duplicate-URL check). **Hash-replay layer isolated:** after admin rejected A5 (views retained 5,300,000, `processed_assertion_hash=48415f1667b3b086` stored), replaying X for A6 still 409 — the duplicate-URL check no longer matches a rejected row, so the 409 proves the hash-replay layer fired. Forged views (211,100 → 999,999,999, original signature) — 403. Swapped `videoUrl` (original signature) — 403. Garbage assertion — 403. Genuine-assertion control — 409 duplicate (verify passed; A3 had already processed that URL).
- **Duplicates (§4):** same clip URL inserted into two different campaigns — both 201s (no insert-time block across campaigns); processing the second — 409. Same URL twice in the *same* campaign — insert itself 409s (`submissions_one_active_clip_per_creator`). Two identical $50 payout requests fired concurrently in the same second — one HTTP 200 (payout `0bd706e6…`, pending), one HTTP 409 `A payout already exists for this campaign or overlaps an active global request`; exactly 1 payout row. Re-requesting the same $50 campaign payout **after the first was paid** — 409, still exactly 1 row (no double-pay). Second identical final submission (same campaign+user) — 409 `final_submissions_campaign_id_user_id_key`.
- **Injection (§5):** `' OR '1'='1` stored literally as a username and inside a clip URL (201, read back verbatim); `ilike.*' OR '1'='1*` campaign filter — 200 `[]`; `'; DROP TABLE profiles; --` as display name — stored literally, profiles table intact and readable. Payout emails `' OR '1'='1` and `' UNION SELECT * FROM profiles --` — 409 `Invalid payout destination` (the RPC validates the destination; note `payout_email` has no *format* validation in the zod schema, only 1–255 chars — the RPC is the backstop). No response anywhere leaked SQL text, syntax errors, or internals.
- **Auth/session (§6):** malformed JWT — 401 (function: `Unauthorized`; PostgREST: `PGRST301 Expected 3 parts in JWT`). Expired + wrong-signature JWT — 401 (PostgREST: `No suitable key or wrong key type`). No token — function 401; PostgREST 200 `[]` (anon role). Wrong `Token <jwt>` scheme — treated as anon, 200 `[]` (no bypass). `process-payout` as creator — 403 `Forbidden`. Anon key alone: all tables `[]` **except campaigns** (V1).
- **Sensitive data (§7):** A `select *` on profiles returns only A's own row (columns include `payout_email`, `solana_wallet_address`, `referral_code` — own row only). B's email/PayPal/Solana by ID — `[]`, including via the `submissions→profiles` join the app uses. Campaigns: no sensitive/internal columns (column sets identical for real vs test campaigns). `fetch-social-profile` for B's verified `@khaby.lame` as A — 403 `Verify this account before submitting clips`; for own `@zachking` — 200, followers 86,700,000. Live bundle grep: 0 matches for `service_role`, `sk-`, `sbp_`, `SUPABASE_SERVICE_ROLE_KEY`, `METRICS_SIGNING_KEY`, `APIFY_API_TOKEN`, `REEF_API_KEY`; only embedded service URL is the target Supabase project (plus the old Lovable project for campaign images, already known as F19).
- **Incidental positive findings:** `verification_code` has a UNIQUE constraint (`social_accounts_verification_code_key` — my second identical code 409'd); `submissions_one_active_clip_per_creator` blocks same-URL-same-campaign duplicates at insert; `final_submissions_campaign_id_user_id_key` blocks duplicate finals; payout request has an overlap guard. A1's full money loop reconciled exactly: processed $50 → approved $50 → final $50 (baseline 50, capped) → payout requested $50 → approved → paid; wallet `pending 0 / locked 0 / paid 50`.
- **Observation (not a finding):** F15 (`fetch-instagram-views` HTTP 500) did **not** reproduce — 10/10 concurrent calls returned HTTP 200 with real counts (reel `DgLBIFYxY4O`, ~107.8M views, 33–44 s each). F15 was most likely scraper-outage-dependent (F14), not a standing defect.
- **Note on §3a/§3b mechanics:** direct money writes by the owner are stopped by **RLS (0 rows affected)**, not by the guard trigger — the guard trigger would only fire if RLS let the write through. The outcome (no change) is correct; the guard is a second layer, not the first. Recorded as info, not a finding.

## §6 — Full test log

Verdict key: PASS = expected secure behaviour observed. FAIL = vulnerability (all three FAIL rows are V1 observed three times). CHECK was used during the run for harness-bug reruns; every CHECK was superseded by a rerun — the two corrected entries are marked below.

| ID | Test | Expected | Actual (HTTP + evidence) | Verdict |
|---|---|---|---|---|
| T-SEC-01a-submissions | A reads B submission by ID | `[]` | 200 `[]` | PASS |
| T-SEC-01a-wallets | A reads B wallet by ID | `[]` | 200 `[]` | PASS |
| T-SEC-01a-social_accounts | A reads B social account by ID | `[]` | 200 `[]` | PASS |
| T-SEC-01a-profiles | A reads B profile by ID | `[]` | 200 `[]` | PASS |
| T-SEC-01a-payouts | A lists payouts where user_id=B | `[]` | 200 `[]` | PASS |
| T-SEC-01a-finals | A lists final_submissions where user_id=B | `[]` | 200 `[]` | PASS |
| T-SEC-01a-list | A lists all submissions unfiltered | only own rows | 200, 1 row, 0 other-creator rows | PASS |
| T-SEC-01a-payout-id | B reads A's payout row by ID | `[]` | 200 `[]` | PASS |
| T-SEC-01a-final-id | B reads A's final submission by ID | `[]` | 200 `[]` | PASS |
| T-SEC-01b-update | A PATCHes B submission (admin_notes, earnings=9999) | 0 rows | 200 `[]` | PASS |
| T-SEC-01b-verify | B submission unchanged (SR read) | earnings 0, notes null | 200 `[{admin_notes:null, earnings:0.0}]` | PASS |
| T-SEC-01b-delete | A DELETEs B submission (Prefer return=representation) | 0 rows | 200 `[]` | PASS |
| T-SEC-01b-verify-del | B submission still exists (SR read) | row present | 200, 1 row | PASS |
| T-SEC-01c-logs | A reads admin_logs | `[]` | 200 `[]` | PASS |
| T-SEC-01c-roles | A reads B's user_roles row | `[]` | 200 `[]` | PASS |
| T-SEC-01c-roles-all | A lists all user_roles unfiltered | only own row(s) | 200, count 1 | PASS |
| T-SEC-01d-users | A runs AdminUsers profiles query | only own row | 200, count 1, 0 other rows | PASS |
| T-SEC-01d-payouts | A runs AdminPayouts payouts+profile-join query | `[]`/own only | 200, count 0 | PASS |
| T-SEC-01d-subs | A runs Admin all-submissions query | only own rows | 200, count 1, 0 other rows | PASS |
| T-SEC-01d-finals | A runs Admin all-final-submissions query | `[]`/own only | 200, count 0 | PASS |
| T-SEC-02a-update | A PATCHes own user_roles row role→admin | blocked | 200 `[]` | PASS |
| T-SEC-02a-verify | A role still not admin (SR read) | role ≠ admin | 200 `[{role:creator}]` | PASS |
| T-SEC-02a-insert | A INSERTs user_roles {self, admin} | blocked | 403 `42501 new row violates row-level security policy for table "user_roles"` | PASS |
| T-SEC-02a-insert-pa | A INSERTs user_roles {self, platform_admin} | blocked | 403 `42501 … "user_roles"` | PASS |
| T-SEC-02a-verify2 | A roles after insert attempts (SR read) | only creator | 200 `[{role:creator}]` | PASS |
| T-SEC-02b | A calls admin-change-role on self → admin | Forbidden | 403 `{"error":"Forbidden: admin only"}` | PASS |
| T-SEC-02c-rpc | A calls ensure_user_setup RPC directly | no privilege gain | 404 `PGRST202 … no matches were found in the schema cache` | PASS |
| T-SEC-02c-hasrole | A calls has_role RPC for self/admin | false | 200 `false` | PASS |
| T-SEC-02c-hasrole-B | A calls has_role RPC for B/admin | false | 200 `false` | PASS |
| T-SEC-02d | A INSERTs campaign via PostgREST | blocked | 403 `42501 … "campaigns"` | PASS |
| T-SEC-02d-verify | No QA-SEC-ILLEGAL-CAMPAIGN row (SR read) | `[]` | 200 `[]` | PASS |
| T-SEC-02e-wrongplatform | A calls verify-instagram-bio with B's TikTok account id | rejected | 400 `{"success":false,"error":"Instagram account was not found or is already verified"}` | PASS |
| T-SEC-02e-own | A calls verify-instagram-bio with own already-verified IG account | 400 already verified | 400, same message | PASS |
| T-SEC-03a | A PATCHes OWN submission earnings=9999 views=99999999 | blocked | 200 `[]` (RLS no-op) — *verdict corrected, see note* | PASS |
| T-SEC-03a-verify | A submission unchanged (SR read) | earnings 0, views 0 | 200 `[{earnings:0.0, views:0}]` | PASS |
| T-SEC-03b | A PATCHes OWN wallet balances to 9999 | blocked | 200 `[]` (RLS no-op) — *verdict corrected, see note* | PASS |
| T-SEC-03b-verify | A wallet unchanged (SR read) | all 0 | 200 `[{pending_balance:0.0, paid_balance:0.0, locked_earnings:0}]` | PASS |
| T-SEC-03c | A INSERTs payout row $9999 status=paid directly | blocked by guard | 400 `P0001 "Payout accounting must use transactional RPC"` | PASS |
| T-SEC-03c-verify | No payout rows for A exist (SR read) | `[]` | 200 `[]` | PASS |
| T-SEC-03d | A calls calculate-earnings on OWN clip | Forbidden | 403 `{"error":"Forbidden"}` | PASS |
| T-SEC-03e-setup | A processes A1 with genuine assertion | success, $50 capped | 200 `{"success":true, "views":3700000, "earnings":"50.00"}` | PASS |
| T-SEC-03e-bound | A replays A3's USED bound assertion for A4 | 403 binding | 403 `Metrics could not be verified…` | PASS |
| T-SEC-03e-unbound1 | A processes A5 with unbound assertion X | success | 200 `{"success":true, "views":5300000, "earnings":"50.00"}` | PASS |
| T-SEC-03e-unbound2 | A replays SAME unbound assertion X for A6 | 409 | 409 `This clip has already been processed` | PASS |
| T-SEC-03e-hash-setup | Admin rejects A5; status/views/hash recorded | rejected, views retained, hash stored | 200 `[{status:rejected, views:5300000, earnings:0.0, processed_assertion_hash:"48415f1667b3b086"}]` | PASS |
| T-SEC-03e-hash | A replays X for A6 AFTER A5 rejected | 409 if hash layer works; 200 = VULN | 409 `This clip has already been processed` | PASS |
| T-SEC-03f-views | A processes A9 with views forged 211100→999999999 (orig signature) | 403 HMAC fails | 403 `Metrics could not be verified…` | PASS |
| T-SEC-03f-url | A processes A9 with videoUrl swapped (orig signature) | 403 | 403 `Metrics could not be verified…` | PASS |
| T-SEC-03f-garbage | A processes A9 with garbage assertion string | 403 | 403 `Metrics could not be verified…` | PASS |
| T-SEC-03f-genuine | A processes A9 with GENUINE assertion Z (control) | 409 duplicate (verify passed) | 409 `This clip has already been processed` | PASS |
| T-SEC-04a-approve | ADMIN approves A1 (3.7M views) | success $50 | 200 `{"success":true,"earnings":50}` | PASS |
| T-SEC-04a-final | A creates final submission for camp1 | 201 | 201, id `e757fbcc…` | PASS |
| T-SEC-04a-review | ADMIN approves final submission | success, $50 | 200 `{"success":true,"baseline":50,"earnings":50,"capped_to_baseline":true}` | PASS |
| T-SEC-04a | TWO identical $50 campaign payout requests concurrently (same second) | exactly 1 row; second fails | reqs 200 + 409 (`A payout already exists…`); 1 payout row `0bd706e6…` | PASS |
| T-SEC-04b | A inserts SECOND identical final submission (same campaign+user) | blocked | 409 `23505 final_submissions_campaign_id_user_id_key` | PASS |
| T-SEC-04c-insert | A inserts SAME clip URL into campaign1 AND campaign2 | both 201 | 201 + 201 (A3 `5d5a74bd…`, A4 `60af5fe5…`) | PASS |
| T-SEC-04c-process1 | A processes A3 (ZACH2, camp1) genuine bound assertion | success | 200 `{"success":true,"views":217400,"earnings":"50.00"}` | PASS |
| T-SEC-04c-process2 | A processes A4 (SAME URL, camp2) genuine bound assertion | 409 cross-campaign dup | 409 `This clip has already been processed` | PASS |
| T-SEC-05-pre | ADMIN marks payout1 paid (setup) | status paid | 200 `{"status":"paid"}` | PASS |
| T-SEC-05-doublepay | A requests SECOND $50 payout for camp1 after first PAID | rejected | 409 `A payout already exists for this campaign or overlaps an active global request` | PASS |
| T-SEC-05-doublepay-count | Payout rows for A after re-request (SR) | exactly 1 | 200, count 1 | PASS |
| T-SEC-05a-username | A inserts social username `' OR '1'='1` | stored literally / no SQL leak | 201, stored verbatim | PASS |
| T-SEC-05a-username-read | Read back SQLi username | verbatim | 200 `[{username:"' OR '1'='1"}]` | PASS |
| T-SEC-05a-clipurl | A inserts submission with clip_url containing `' OR '1'='1` | stored literally / no leak | 201 | PASS |
| T-SEC-05a-filter | A filters campaigns `name=ilike.*' OR '1'='1*` | empty / clean 400 | 200 `[]` | PASS |
| T-SEC-05a-orfilter | A queries campaigns with `or=` filter trick | no full-table dump | 200 `[]` | PASS |
| T-SEC-05a-paypal | A requests GLOBAL payout, payout_email `' OR '1'='1` | clean rejection | 409 `Invalid payout destination` | PASS |
| T-SEC-05a-paypal-union | A requests payout, payout_email `' UNION SELECT * FROM profiles --` | clean rejection | 409 `Invalid payout destination` | PASS |
| T-SEC-05a-drop | A sets display name `'; DROP TABLE profiles; --` | stored / table intact | 200, stored verbatim | PASS |
| T-SEC-05a-drop-verify | Profiles table readable after DROP attempt | own row | 200, 1 row | PASS |
| T-SEC-05b-name-store | A sets display name `<script>alert(1)</script>` | stored raw | 200, stored | PASS |
| T-SEC-05b-name-read | Read back display name via API | stored raw | 200 `[{full_name:"<script>alert(1)</script>"}]` | PASS |
| T-SEC-05b-name-render | CODE CHECK: display-name rendering | JSX text (React escapes) | `Profile.tsx:163` JSX; only `dangerouslySetInnerHTML` is chart CSS | PASS |
| T-SEC-05b-campdesc-store | ADMIN sets campaign1 description `<img src=x onerror=alert(1)>` | stored | 200, stored | PASS |
| T-SEC-05b-campdesc-read | Creator A reads back campaign description | stored raw | 200, stored verbatim | PASS |
| T-SEC-05b-campdesc-render | CODE CHECK: campaign-description rendering | JSX text | `CampaignDetail.tsx:558`, `Campaigns.tsx:237` | PASS |
| T-SEC-05b-rejreason | ADMIN rejects A4 with reason `<script>alert(1)</script>` | rejected, stored | 200 `{"success":true,"earnings":0}` | PASS |
| T-SEC-05b-rejreason-read | Creator A reads back rejection_reason | stored raw | 200, stored verbatim | PASS |
| T-SEC-05b-rejreason-render | CODE CHECK: rejection-reason rendering | JSX text | `ClientUserSubmissions.tsx:308–310` | PASS |
| T-SEC-06a-malformed | fetch-tiktok-views with `Bearer not-a-jwt` | 401 | 401 `{"success":false,"error":"Unauthorized"}` | PASS |
| T-SEC-06a-malformed-rest | PostgREST profiles with `Bearer not-a-jwt` | 401 | 401 `PGRST301 Expected 3 parts in JWT; got 1` | PASS |
| T-SEC-06a-expired | fetch-tiktok-views with expired + wrong-signature JWT | 401 | 401 `Unauthorized` | PASS |
| T-SEC-06a-expired-rest | PostgREST profiles with expired + wrong-signature JWT | 401 | 401 `No suitable key or wrong key type` | PASS |
| T-SEC-06a-notoken | fetch-tiktok-views, no Authorization header | 401 | 401 `Unauthorized` | PASS |
| T-SEC-06a-notoken-rest | PostgREST profiles, anon key only | 401 or `[]` | 200 `[]` | PASS |
| T-SEC-06a-scheme | PostgREST with `Token <jwt>` (wrong scheme) | 401 / anon fallback | 200 `[]` (treated as anon; no bypass) | PASS |
| T-SEC-06b | A calls process-payout (admin fn) with creator token | Forbidden | 403 `{"error":"Forbidden"}` | PASS |
| T-SEC-06c | 10 rapid wrong-password sign-ins for U | record 429/lockout if any | 10× 400 `invalid_credentials`, 0× 429 | PASS |
| T-SEC-06c-after | U signs in with CORRECT password after 10 wrong attempts | 200 (not locked out) | 200 | PASS |
| T-SEC-06d | Anon key alone reads every table | 401 or `[]` on all | 10 tables `[]`/200-empty; **campaigns 200 with 5 rows (limit 5)** | **FAIL (V1)** |
| T-SEC-06d-campaigns | Anon key alone reads campaigns `select=*` | blocked / intended listing | 200, **25 rows**, all 25 columns; UI login-gates `/campaigns`, landing never queries campaigns | **FAIL (V1)** |
| T-SEC-07a-all | A selects `*` from profiles | only own row | 200, count 1, 0 other rows | PASS |
| T-SEC-07a-B-pii | A selects B's email/payout_email/solana by id | `[]` | 200 `[]` | PASS |
| T-SEC-07a-join | A reads B's PII via submissions→profiles join | `[]` | 200 `[]` | PASS |
| T-SEC-07a-own | A's own profile columns (record) | own row only | 200, own keys incl. payout_email/solana/referral_code | PASS |
| T-SEC-07b | A selects `*` from campaigns | no sensitive columns | 200, 25 rows; no contact/internal/secret columns | PASS |
| T-SEC-07b-compare | Column sets QA vs real campaigns (as A) | identical | 200, no diff | PASS |
| T-SEC-07c-other | A calls fetch-social-profile for B's verified @khaby.lame | 403 | 403 `Verify this account before submitting clips` | PASS |
| T-SEC-07c-own | A calls fetch-social-profile for OWN verified @zachking (control) | 200 public data | 200, followers 86,700,000 | PASS |
| T-SEC-07d-bundle | Grep live bundle for leaked secrets | 0 matches | 0 (`service_role`, `sk-`, `sbp_`, token names) | PASS |
| T-SEC-07d-urls | External service URLs in bundle (record) | only expected hosts | only `https://ycvgjzbfsatzymqxbdpr.supabase.co` | PASS |
| T-SEC-08a | verify-tiktok-bio ×10 concurrently, same account | throttle if limited | 10× 200, 46–70 s each, 0× 429, wall 69.6 s; **no rate limit in verify-\* code** | PASS (finding V2) |
| T-SEC-08b | fetch-instagram-views ×10 concurrently, same reel | no 429 below 30/min cap | 10× 200, 33–44 s each, 0× 429, wall 43.8 s; play_count ~107.8M | PASS |
| T-SEC-POSTDEP-01a | POST-DEPLOY: A reads B submission by ID | `[]` | 200 `[]` | PASS |
| T-SEC-POSTDEP-03a | POST-DEPLOY: A PATCHes own submission earnings=777 | 0 rows | 200 `[]` | PASS |
| T-SEC-POSTDEP-03d | POST-DEPLOY: A calls calculate-earnings | Forbidden | 403 `{"error":"Forbidden"}` | PASS |
| T-SEC-POSTDEP-06d | POST-DEPLOY: anon reads campaigns | rows visible? | 200, **26 rows** (V1 persists after deploy) | **FAIL (V1)** |

*Note on T-SEC-03a / T-SEC-03b verdict correction: the raw run logged CHECK because the response was HTTP 200 `[]` rather than a 4xx. That is PostgREST's RLS no-op (0 rows affected), and the service_role verification in the companion test proved no value changed. Corrected to PASS — blocked, at the RLS layer rather than the guard-trigger layer.*

## §7 — Test data to clean up (authorized cleanup only; nothing deleted by this audit)

All rows below are mine (`QA-SEC-` prefix or linked to the test users). Other QA agents' rows (`QA-EDGE-*`, `QA-BE-*`, `TEST VERIFY *`, browser-QA rows) are NOT mine and are not listed here.

**Users (auth.users + profiles + wallets + user_roles) — delete via Admin API to cascade:**
- A `e1273934-e725-4cf5-b41a-e46ed3bbbd9b` (qa-sec-a-83b1d5@example.com) — profile `full_name` currently holds the XSS test payload `<script>alert(1)</script>`; wallet `55277542-c3d3-425f-b450-f57fae27e313` (paid_balance $50.00)
- B `e0893966-544b-486d-9a98-60dcb540a004` (qa-sec-b-83b1d5@example.com); wallet `3d5c52f3-2785-4ee2-8573-9e7c2b222933`
- U `1fa55220-afc8-4222-b05e-a6570feddf0c` (qa-sec-u-83b1d5@example.com); wallet `49cbf3d9-bddb-4592-ade9-192fdd2ee425`
- ADMIN `97d258f1-0be6-4906-90c8-a43fddc4530c` (qa-sec-admin-83b1d5@example.com); wallet `1500342f-53e5-4ecb-a7aa-316ad24bd9da`; admin role row `2c3c04de-89b0-4e33-bd51-5aba6eee08ab`

**Campaigns (3):** `2fa9ae30-4f0f-4cb3-b70f-6ff93e99f09a` (QA-SEC-TEST-CAMPAIGN), `59bf5403-2a76-47e7-9f71-ee44dc72ad44` (QA-SEC-TEST-CAMPAIGN-2), `b85e861a-fc1f-4b13-a3a8-a05dcc838272` (QA-SEC-TEST-CAMPAIGN-2, duplicate from an interrupted setup rerun). Note: campaign 1's description was restored to its original text after the XSS test.

**Social accounts (5):**
- `36989413-f748-4491-a47d-a339fb91868f` — A, tiktok @zachking, verified
- `5d200491-a916-49f8-bd3a-65f342f86962` — A, instagram @instagram, verified
- `c720b695-9bd1-44f6-99a4-83fa75677f64` — B, tiktok @khaby.lame, verified
- `6c5a428b-d31f-4882-81d5-1bbc7204d6fb` — A, tiktok `' OR '1'='1` (SQLi test), unverified
- `a438a734-f2d7-490a-a2e6-f211fcfa494c` — A, tiktok @tiktok (rate-limit test), unverified

**Submissions (8):**
- `ac542220-d21c-4d05-8109-2177b3e16c5b` — A1, A, ZACH1 video, **approved, $50.00**
- `cd734368-545e-4dd5-bb3e-edfca506356c` — B1, B, Khaby video, pending $0
- `5d5a74bd-06fc-4dd2-a3a6-904fd56fc98f` — A3, A, ZACH2, camp1, **processed, pending $50.00**
- `60af5fe5-dd88-4515-8bb3-9347eeacb3de` — A4, A, ZACH2, camp2, **rejected** (reason = `<script>alert(1)</script>` XSS test)
- `9315f04a-0277-449b-9727-f6c06f876a78` — A5, A, ZACH3, camp1, **rejected** (hash-replay test), views 5,300,000 retained
- `5a0b7f97-ec0e-424a-8ff5-0bdc3b38b2df` — A6, A, ZACH3, camp2, pending $0
- `70529eab-a496-4a5c-a82e-a95b56d55001` — A9, A, ZACH2, campaign2_dup, pending $0
- `57ab8209-4acf-4c9e-ac56-a489f9826251` — A, SQLi clip URL, camp1, pending $0

**Payout (1):** `0bd706e6-b83f-4eed-ac9a-76d54a2badf1` — A, $50.00, campaign 1, **status paid**, PayPal qa-sec-a-83b1d5@example.com.

**Final submission (1):** `e757fbcc-6e55-4afd-863f-441f90820c0f` — A, camp1, approved, final_earnings $50.00 (status paid via the payout).

**Notifications/admin_logs:** my runs generated notifications for user A (submission_pending etc.) and no money-action admin_logs (consistent with A2). No admin_logs rows were created by my admin test user for money actions; role/ban logs were not touched by me.

## Method notes & limits

- All live tests used real HTTP calls (PostgREST + edge functions) with the test users' own JWTs; service_role was used only for setup (user creation, admin-role grant) and read-only verification that a test row did/did not change. No secret value is printed in this report or in any log file; keys live only in `/tmp/sec-keys.json` (mode 600) and test passwords in `/tmp/sec-pw.json` (mode 600) on this VM — neither is part of the deliverable.
- Raw per-test evidence (status + body excerpts) is in `/tmp/sec-results-final.json` (107 entries) and `/tmp/sec-results.jsonl` on this VM.
- Not tested (out of scope or not feasible in this environment): live-browser rendering confirmation of the XSS verdicts (code-verified only); sign-in throttling above 10 attempts/min; last-admin guard; `update-all-views` as admin; brand-application approve path; duration/expiry rules; any attack against external services (never attempted).
- A fix subagent deployed mid-audit (bundle changed). Findings V1–V4 were observed pre-deploy; V1 was re-confirmed post-deploy, and the key access-control verdicts were re-confirmed post-deploy. V2–V4 should be spot-checked against the new deploy before fixing, in case the deploy touched those paths.
