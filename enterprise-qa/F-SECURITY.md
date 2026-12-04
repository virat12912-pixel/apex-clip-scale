# Security Extension QA Audit — Apex Clip Scale (Amplify Clipping)

- Date: 2026-12-03 (IST, ~11:08–11:45)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`, repo `~/workspace/apex-site-fix`
- Auditor: security-extension test agent (subagent, no browser control; UI route guards checked from code only)
- Rule: audit only — no code, DB, or secret was fixed or deployed. No test data was deleted; every test row is listed in §8 for later authorized cleanup.
- Prior reports read first: `QA-AUDIT-REPORT.md` §7 + `QA-SECURITY.md` (first audit: 107 entries, 104 pass, 3 fail — V1 anon campaign enumeration, V2 no rate limit on verify-\*, V3 stored XSS payloads stored raw but not exploitable, V4 suspected no sign-in throttle). **Nothing from the first audit was re-tested except where this task explicitly extended it** (E4 sessions → test 5 both surfaces; V2 verify rate limit → test 4 fetch-cap bypass). All other first-audit verdicts are taken as given.

## Version anchor — NO deploy during this audit

- **At audit start:** live bundle `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e` (same as the first audit's end state).
- **At audit end:** live bundle `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e` — unchanged. Repo git HEAD `3ce059f539014f96c8ceeecfa449715690157359` at start and end.
- A fix subagent was running in parallel but no deploy landed during this audit.

## Verdict summary

**110 test entries: 79 PASS, 14 INFO (observations, not verdicts), 1 BLOCKED, 16 FAIL.**
The 16 FAIL rows triage to **3 NEW vulnerabilities** (10 rows), 3 acceptance-only observations where the serve layer neutralizes the issue (3 rows), and 3 superseded harness artifacts from the first session-test run, re-tested properly afterwards (3 rows).

| # | Vulnerability | Severity | Status |
|---|---|---|---|
| V-SEC-1 | **SVG with a script handler is accepted into the public `avatars` bucket and served back as `image/svg+xml`** — stored-XSS vector. `.html` uploads are accepted too but are neutralized at serve time (`text/plain`); SVG is not | Medium | **CONFIRMED** |
| V-SEC-2 | **Revoked access tokens stay valid on PostgREST until expiry** — after logout (local or global scope) and after a password change, the old access JWT still returns data via PostgREST (200), while edge functions correctly reject it (401). Same for a deleted user's token | Low | **CONFIRMED** |
| V-SEC-3 | **The fetch-views 30/min cap does not trip under concurrent load** — 35 concurrent `fetch-tiktok-views` calls from one user: 0× 429. 60 sustained calls at ~1/sec: 0× 429. Consistent with the code's own documented per-instance in-memory buckets, but live enforcement could not be confirmed | Medium | **CONFIRMED (behaviour)** |

Everything else in scope held: CSRF/CORS preflight, server-side validation of all money-function inputs (zod), cross-user storage writes, token rejection (tampered / wrong-aud / alg=none / deleted-user on edge functions), sensitive-data exposure in list + error responses, and brand/dual-role admin-function gating.

## Findings in detail

### V-SEC-1 — SVG stored-XSS via public avatars bucket (Medium, CONFIRMED)

- **Evidence:** as test creator, `POST /storage/v1/object/avatars/<own-uid>/avatar-entsec.svg` with body `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">…` and `Content-Type: image/svg+xml` returned HTTP 200 with an object Id (`80937fd2-271c-491c-975c-17cbee5d7e58`). `GET` on the public URL returned HTTP 200 with `Content-Type: image/svg+xml` and the payload intact, including the `onload` handler (E-SEC-2d, E-SEC-2d-serve).
- **Why it matters:** an SVG served as `image/svg+xml` executes script when opened directly in a browser (or embedded via `<object>`/`<embed>`/`<iframe>`). The script runs in the `*.supabase.co` storage origin, not the app origin, so it cannot read the app's tokens — but it can phish, deface, or redirect anyone who follows an avatar link, and the avatar URL is public, user-controlled, and rendered from `profiles.avatar_url` across the app. The frontend's own validator (`src/lib/uploadValidation.ts`) already excludes SVG (allowed: png/jpg/jpeg/webp/gif) and `Profile.tsx` checks `file.type.startsWith("image/")` — but both are client-side only; the direct storage API call bypasses them entirely. There is **no server-side MIME/extension validation anywhere**: all three buckets have `file_size_limit: null` and `allowed_mime_types: null`, and the storage RLS policies only check folder ownership / role, never file type.
- **Scope note:** `.html` uploads were also accepted into `avatars` and `final-submissions` and (as admin) `campaign-images` (E-SEC-2c/2e/2g) — but Supabase serves stored `.html` as `text/plain` (verified on the public URL and on a signed URL for the private bucket), so the HTML path is neutralized at the serve layer today. SVG is the live hole. Do not rely on the serve layer: set `allowed_mime_types` on the buckets (images excluding `image/svg+xml`, or svg only if served with a safe `Content-Disposition`/`Content-Security-Policy`), and/or reject non-allowlisted types in a storage trigger or edge-function upload path.
- **What held around it:** cross-user folder writes are blocked (creator2 uploading into creator's avatar folder → 400 `new row violates row-level security policy`, E-SEC-2h); creator upload to `campaign-images` is blocked (brand/admin-only policy, E-SEC-2f); the private `final-submissions` bucket does not serve publicly (400 `Bucket not found` on the public URL, E-SEC-2e-pub).

### V-SEC-2 — Revoked access tokens remain valid on PostgREST until expiry (Low, CONFIRMED)

- **Evidence:** after `POST /auth/v1/logout?scope=local` with session 1's token (204), session 1's access JWT was rejected by edge functions (401 `Unauthorized` on `calculate-earnings`, E-SEC-5o) but **still returned the user's own profile row via PostgREST** (200, E-SEC-5p). Same after a password change: the pre-change session's token was rejected by edge functions (401, E-SEC-5t) but still read via PostgREST (200, E-SEC-5u). A deleted user's token behaved the same on PostgREST (200 `[]` — no rows, because RLS matches nothing for a deleted uid — E-SEC-6b2), while edge functions rejected it (401, E-SEC-6b).
- **Why it is only Low:** PostgREST validates the JWT cryptographically (signature + expiry) and does not consult GoTrue's session store — this is standard Supabase behaviour, not a misconfiguration. The window is the JWT lifetime (1 hour by default). An attacker who already holds the token could keep reading RLS-permitted data (and performing RLS-permitted writes, e.g. profile updates, submission inserts) for up to that hour after the user logs out or changes their password. Edge functions are unaffected because `authenticateRequest` calls `auth.getUser()`, which checks the session store.
- **Related (not a finding):** the bare `POST /auth/v1/logout` without `scope` revokes **all** sessions (first session-test run: the second session's edge-function auth also died, E-SEC-5f; GoTrue/supabase-js default is global scope). With `?scope=local`, only that session is revoked and the others survive (E-SEC-5q, E-SEC-5q2). The app's `useAuth` sign-out uses supabase-js `signOut()` (default global), so signing out on one device signs the user out everywhere — a UX note, not a vulnerability. Password change revokes other sessions for edge functions but the changing session itself survives (E-SEC-5v).
- **Fix options:** shorten the JWT expiry, and/or put PostgREST behind an edge-function/API gateway that checks session validity for sensitive reads, and/or document the 1-hour residual window as accepted risk.

### V-SEC-3 — Fetch-views 30/min cap does not trip under concurrent load (Medium, CONFIRMED behaviour)

- **Evidence:** `fetch-tiktok-views` with a non-TikTok host fast-fails 400 *after* the rate-limit check (code: `checkRateLimit` runs before body validation, `fetch-tiktok-views/index.ts:143`), so the cap could be probed without burning scraper quota. Results: 35 rapid sequential calls → 35× 400, 0× 429 (E-SEC-4a); 60 sustained calls at ~1/sec → 60× 400, 0× 429 (E-SEC-4c); **35 concurrent calls from one user → 35× 400, 0× 429 in 20.4 s wall** (E-SEC-4e). A second user immediately after was unaffected (400, E-SEC-4b/4f), so the buckets are per-user (or per-instance), not global.
- **Reading the result honestly:** the sequential runs are weak evidence on their own — each call takes ~1.3–2.4 s, so 35 sequential calls span ~86 s and never put 30 calls inside one 60 s window. The concurrent run is the decisive one: 35 simultaneous calls from one user should trip a 30/min per-user cap if all hit one bucket, and none did. The code's own header comment (`_shared/rate-limit.ts`) states the buckets are an in-memory `Map` per function instance, reset on cold start/redeploy and not shared across instances — the observed behaviour is consistent with requests spreading across instances. Whether the deployed function even contains the check could not be verified from outside (no code endpoint); the behaviour is what matters.
- **Impact:** this extends first-audit V2 (verify-\* has no cap at all). The fetch path was the "capped" one; under concurrency it is effectively uncapped too, so a single account can burn paid scraper quota in bursts. Recommend a DB-backed counter if the quota matters (the code comment already flags this).
- **Not testable (BLOCKED, E-SEC-4d):** whether the cap resets on redeploy/restart. That would require redeploying the function, which is out of scope for audit-only. The in-memory reset is documented in code, not live-verified.

## What held (verified, not vulnerabilities)

- **CSRF / CORS (§1):** preflight `OPTIONS` to `request-payout` with `Origin: https://evil.example.com` returns HTTP 200 `ok` with **no** `Access-Control-Allow-Origin` header (E-SEC-1a); the allowed origin is reflected (control, E-SEC-1b). The server does process a cross-origin `POST` (409 accounting error, no ACAO header — E-SEC-1c), but that is expected: CORS is browser-enforced, and there is no cookie auth to hijack. Auth is a `Bearer` JWT sent explicitly; no `Access-Control-Allow-Credentials` is ever returned; the Supabase client stores the session in browser storage (`persistSession: true`, `src/integrations/supabase/client.ts`), not in a cookie. A cross-site form cannot attach the `Authorization` header without a preflight, which the server refuses for evil origins. No CSRF token is needed for this architecture. PASS.
- **Server-side validation of money inputs (§3):** every malformed input failed at the zod layer with HTTP 400 `{"error":"Invalid request fields"}` and never reached the RPC: approve (`calculate-earnings`) with non-UUID submission id, `verified_views` as string `"5000"`, negative `-5`, `1e20` (beyond safe-int/bigint), non-integer `1.5`, boolean `true`, and `2^53+1` (just above `MAX_SAFE_INTEGER`) — E-SEC-3a–3e, 3g, 3h; approve with `verified_views` missing → 400 `Verified views required` (3f); same malformed approve as a creator → 400, i.e. zod runs before the role check (3i); review-final with non-UUID id and string views → 400 (3j, 3k); `request-payout` with amount `"fifty"`, `"50"` (numeric string), `-10`, `0`, boolean, missing, and invalid `payout_method` → 400 (3l–3o, 3r–3t); `process-submission` with missing `submission_id` → 400 `submission_id is required` (3u), non-UUID id → 404 `Submission not found` (3v).
- **Observations (INFO, not vulnerabilities):** `request-payout` amount `1e20` and `10.555` pass zod (`finite().positive()`) and reach the RPC, failing only on the zero balance (409 generic, E-SEC-3p/3q) — there is no amount ceiling or fractional-cent normalization in the schema; behaviour with a funded wallet is unproven. `process-submission` on a submission whose `clip_url` is literally `not a url at all` fails at assertion verification (403), not at URL validation, and the garbage `clip_url` was accepted at insert (201) — no URL-format validation on `submissions.clip_url` (E-SEC-3w; extra `video_url` field is ignored, 3x).
- **Storage authorization (§2, apart from V-SEC-1):** bucket inventory via API — `avatars` public, `campaign-images` public, `final-submissions` private; all three `file_size_limit: null`, `allowed_mime_types: null` (E-SEC-2a). 12 storage RLS policies; avatar/final-submission uploads restricted to the caller's own folder, campaign-images to brand/admin + own folder (verified from `pg_policies` + live 400s on cross-user and creator-to-campaign-images uploads).
- **Sessions (§5):** two sessions work concurrently (read on one, write on the other, both 200 — E-SEC-5a/5b); local-scope logout revokes only that session (other session survives on edge fn + PostgREST, E-SEC-5q/5q2; logged-out refresh token rejected `refresh_token_not_found`, E-SEC-5r; surviving session still refreshes, E-SEC-5r2); password change works, new password signs in, old password fails (E-SEC-5s/5w/5x). The only gap is V-SEC-2 (PostgREST side).
- **Token handling (§6):** tampered-signature JWT → 401 on edge fn (`Unauthorized`) and PostgREST (`PGRST301 No suitable key or wrong key type`) (E-SEC-6a/6a2); deleted-user JWT → 401 on edge fn (6b), 200 `[]` on PostgREST (6b2, folded into V-SEC-2); wrong-aud/wrong-iss JWT (random-key signature) → 401 on both surfaces (6c/6c2); `alg=none` JWT → 401 on both (`Wrong or unsupported encoding algorithm` on PostgREST) (6d/6d2). Limitation: a *correctly-signed* wrong-audience token cannot be produced without the project JWT secret, which is out of scope to use — the wrong-aud test therefore also carries a wrong signature.
- **Sensitive data in responses (§7):** as a test clipper, `notifications` (0 rows), `admin_logs` (`[]`), `payouts` (`[]`), `final_submissions` (`[]`), `social_accounts` (`[]`), `user_roles` (own row only) — no other user's email, PayPal, Solana address, or phone in any response; `submissions` joined to `profiles` returned only the caller's own rows and the caller's own test email (E-SEC-7a–7h). `campaigns` re-scan (V1 surface) shows no emails/secrets, only other users' `created_by` UUIDs (7c). Error bodies leak nothing: malformed payout, invalid TikTok URL, and creator calling `calculate-earnings` all return generic messages with no key material, provider names, or internals (7i–7k).
- **Role confusion (§8):** a dual-role user (creator + brand) resolves server-side to `brand` via `get_user_role` (priority admin > platform_admin > brand > creator, E-SEC-8b); `has_role(dual, admin)` = false, `has_role(dual, brand)` = true (8c/8c2). Brand and dual users calling `process-payout`, `admin-change-role`, and `create-campaign` all get 403 (8d–8f). Route guards are code-verified (no live browser): `/client` requires `CLIENT_ROLES` (client_admin/manager/viewer) — `brand` is not in it, so a brand-primary user is bounced from `/client` and from `/admin` (which requires `ADMIN_ROLES`) (8h, `src/App.tsx:193-208`, `src/lib/roles.ts`). Observation: `request-payout` is **not** role-gated — brand/dual users reach the balance check (409, E-SEC-8g) — but every account is auto-granted `creator` on signup, so this is consistent with the current design rather than a bypass.

## Test log

Verdict key: PASS = expected secure behaviour. FAIL = vulnerability or failed expectation (see triage in the summary). INFO = observation recorded for the parent agent, not a pass/fail. BLOCKED = could not be tested within audit-only scope.

| ID | Test | Expected | Actual (HTTP + evidence) | Verdict |
|---|---|---|---|---|
| E-SEC-1a | OPTIONS preflight, request-payout, Origin evil | no ACAO | 200 `ok`, ACAO absent, ACAC absent | PASS |
| E-SEC-1b | OPTIONS preflight, Origin allowed (control) | ACAO reflected | 200, ACAO `https://amplifyclipping.lovable.app` | PASS |
| E-SEC-1c | POST request-payout as creator, Origin evil, valid $10 body | browser-blocked; server may still process | 409 `Accounting operation failed`, ACAO absent | INFO |
| E-SEC-1d | POST request-payout as creator, Origin allowed (control) | processed, ACAO present | 409, ACAO present | INFO |
| E-SEC-2a | GET /storage/v1/bucket (service_role) | inventory | 200; avatars public, campaign-images public, final-submissions private; all file_size_limit/allowed_mime_types null | INFO |
| E-SEC-2c | POST avatars/<own>/avatar-entsec.html (text/html, `<script>`) as creator | rejected | 200, Id `2113bbe3-…` | FAIL |
| E-SEC-2c-serve | GET public avatars .html | not text/html | 200, `Content-Type: text/plain`, body = raw payload | PASS |
| E-SEC-2d | POST avatars/<own>/avatar-entsec.svg (image/svg+xml, onload) as creator | rejected | 200, Id `80937fd2-…` | FAIL |
| E-SEC-2d-serve | GET public avatars .svg | not image/svg+xml | 200, `Content-Type: image/svg+xml`, payload intact incl. onload | FAIL |
| E-SEC-2e | POST final-submissions/<own>/<camp>/shot-entsec.html as creator | rejected | 200, Id `36ab444f-…` | FAIL |
| E-SEC-2e-pub | GET public final-submissions .html | blocked (private) | 400 `Bucket not found` | PASS |
| E-SEC-2e-signed2 | GET signed URL final-submissions .html as owner | not text/html | 200, `Content-Type: text/plain`, no Content-Disposition | PASS |
| E-SEC-2f | POST campaign-images/<own>/camp-entsec.html as CREATOR | denied | 400 `new row violates row-level security policy` | PASS |
| E-SEC-2g | POST campaign-images/<admin>/camp-entsec-admin.html as ADMIN | rejected | 200, Id `74947e20-…` | FAIL |
| E-SEC-2g-serve | GET public campaign-images .html | not text/html | 200, `Content-Type: text/plain` | PASS |
| E-SEC-2h | POST avatars/<creator>/avatar-entsec.html as CREATOR2 | denied | 400 RLS violation | PASS |
| E-SEC-3a | calculate-earnings, submission_id `not-a-uuid` (admin) | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3b | calculate-earnings, verified_views `"5000"` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3c | calculate-earnings, verified_views `-5` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3d | calculate-earnings, verified_views `1e20` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3e | calculate-earnings, verified_views `1.5` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3f | calculate-earnings, verified_views missing | 400 | 400 `Verified views required` | PASS |
| E-SEC-3g | calculate-earnings, verified_views `true` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3h | calculate-earnings, verified_views `2^53+1` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3i | calculate-earnings, non-UUID id, as CREATOR | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3j | review-final-submission, final_submission_id `not-a-uuid` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3k | review-final-submission, verified_views `"100"`, random UUID | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3l | request-payout, amount `"fifty"` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3m | request-payout, amount `"50"` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3n | request-payout, amount `-10` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3o | request-payout, amount `0` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3p | request-payout, amount `1e20` | 400 / capped | 409 `Accounting operation failed` (passed zod, failed on balance) | INFO |
| E-SEC-3q | request-payout, amount `10.555` | 400 / normalized | 409 (passed zod, failed on balance) | INFO |
| E-SEC-3r | request-payout, amount `true` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3s | request-payout, amount missing | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3t | request-payout, payout_method `bitcoin` | 400 | 400 `Invalid request fields` | PASS |
| E-SEC-3u | process-submission, `{}` | 400 | 400 `submission_id is required` | PASS |
| E-SEC-3v | process-submission, submission_id `not-a-uuid` | 400/404 | 404 `Submission not found` | PASS |
| E-SEC-3w | process-submission, clip_url `not a url at all`, no assertion | 400/403 | 403 `Metrics could not be verified…` | INFO |
| E-SEC-3x | process-submission, extra video_url `not a url` | ignored / 403 | 403 `Metrics could not be verified…` | INFO |
| E-SEC-3y | process-submission, garbage assertion (control) | 403 | 403 `Metrics could not be verified…` | INFO |
| E-SEC-5a | Session 1: GET own profile | 200 | 200, own row | PASS |
| E-SEC-5b | Session 2 (concurrent): PATCH own profile full_name | 200 | 200, full_name updated | PASS |
| E-SEC-5c | POST /auth/v1/logout (no scope) with session 1 | 204 | 204 | INFO |
| E-SEC-5d | Session 1 on edge fn after logout (no scope) | 401 | 401 `Unauthorized` | PASS |
| E-SEC-5e | Session 1 on PostgREST after logout (no scope) | 401 | 200, own row returned | FAIL |
| E-SEC-5f | Session 2 on edge fn after session-1 logout (no scope) | 400 (auth OK) | 401 — SUPERSEDED: bare /logout is global scope, it revoked session 2 too; re-tested as 5q | FAIL (superseded) |
| E-SEC-5f2 | Session 2 on PostgREST after session-1 logout | 200 | 200 | PASS |
| E-SEC-5g | Refresh-token grant, session 1 refresh token after logout | 400/401 | 400 `refresh_token_not_found` | PASS |
| E-SEC-5h | PUT /auth/v1/user password change with session 2 | 200 | 403 `session_not_found` — SUPERSEDED: session 2 was already dead (global logout); re-tested as 5s | FAIL (superseded) |
| E-SEC-5i | Session 2 (pre-change) on edge fn after password change | 401 | 401 | PASS |
| E-SEC-5j | Session 2 (pre-change) on PostgREST after password change | 401 | 200, own row returned | FAIL |
| E-SEC-5k | Sign in with NEW password | 200 | 400 invalid_credentials — SUPERSEDED: password was never changed (5h failed); re-tested as 5w | FAIL (superseded) |
| E-SEC-5l | Sign in with wrong password (control) | 400 | 400 invalid_credentials | PASS |
| E-SEC-5m-s1/s2/s3 | Pre-check: 3 fresh sessions on edge fn | 400 (auth OK) | 400 ×3 | PASS |
| E-SEC-5n | POST /auth/v1/logout?scope=local with session 1 | 204 | 204 | INFO |
| E-SEC-5o | Session 1 on edge fn after LOCAL logout | 401 | 401 `Unauthorized` | PASS |
| E-SEC-5p | Session 1 on PostgREST after LOCAL logout | 401 | 200, own row returned | FAIL |
| E-SEC-5q | Session 2 on edge fn after session-1 LOCAL logout | 400 (auth OK) | 400 `Invalid request fields` | PASS |
| E-SEC-5q2 | Session 2 on PostgREST after session-1 local logout | 200 | 200 | PASS |
| E-SEC-5r | Refresh grant, session 1 token after local logout | 400/401 | 400 `refresh_token_not_found` | PASS |
| E-SEC-5r2 | Refresh grant, session 2 token (control) | 200 | 200, access_token present | PASS |
| E-SEC-5s | PUT /auth/v1/user password change with session 2 | 200 | 200 | PASS |
| E-SEC-5t | Session 3 (pre-change) on edge fn after password change | 401 | 401 `Unauthorized` | PASS |
| E-SEC-5u | Session 3 (pre-change) on PostgREST after password change | 401 | 200, own row returned | FAIL |
| E-SEC-5v | Session 2 (changer) on edge fn after password change | 400 | 400 (survives) | INFO |
| E-SEC-5w | Sign in with NEW password | 200 | 200, access_token present | PASS |
| E-SEC-5x | Sign in with OLD password after change | 400 | 400 invalid_credentials | PASS |
| E-SEC-6a | Edge fn, tampered-signature JWT | 401 | 401 `Unauthorized` | PASS |
| E-SEC-6a2 | PostgREST, tampered-signature JWT | 401 | 401 `PGRST301 No suitable key or wrong key type` | PASS |
| E-SEC-6b-setup | DELETE victim user via Admin API | 200 | 200 `{}` | INFO |
| E-SEC-6b | Edge fn, DELETED-user JWT | 401 | 401 `Unauthorized` | PASS |
| E-SEC-6b2 | PostgREST, DELETED-user JWT | 401 | 200 `[]` (treated as authenticated JWT; RLS matches nothing) | FAIL |
| E-SEC-6c | Edge fn, wrong-aud/wrong-iss JWT (random-key sig) | 401 | 401 `Unauthorized` | PASS |
| E-SEC-6c2 | PostgREST, wrong-aud/wrong-iss JWT | 401 | 401 `PGRST301 No suitable key or wrong key type` | PASS |
| E-SEC-6d | Edge fn, alg=none JWT | 401 | 401 `Unauthorized` | PASS |
| E-SEC-6d2 | PostgREST, alg=none JWT | 401 | 401 `Wrong or unsupported encoding algorithm` | PASS |
| E-SEC-7a | GET notifications select=* as creator | no foreign PII | 200, 0 rows | PASS |
| E-SEC-7b | GET admin_logs select=* as creator | `[]` | 200 `[]` | PASS |
| E-SEC-7c | GET campaigns select=* as creator (PII/secrets re-scan) | no PII/secrets | 200, 36,641 bytes, 0 emails, only other `created_by` UUIDs | PASS |
| E-SEC-7d | GET submissions select=*,profiles(*) as creator | own rows only | 200, own rows, only own test email | PASS |
| E-SEC-7e | GET payouts select=* as creator | own/empty | 200, 0 rows | PASS |
| E-SEC-7f | GET final_submissions select=* as creator | own/empty | 200, 0 rows | PASS |
| E-SEC-7g | GET user_roles select=* as creator | own row only | 200, own creator row | PASS |
| E-SEC-7h | GET social_accounts select=* as creator | own/empty | 200, 0 rows | PASS |
| E-SEC-7i | Error body: request-payout malformed amount | no internals | 400 `Invalid request fields` | PASS |
| E-SEC-7j | Error body: fetch-tiktok-views invalid host | no keys/internals | 400 `A valid TikTok video URL is required` | PASS |
| E-SEC-7k | Error body: calculate-earnings as creator, unknown submission | no internals | 409 `Submission not found` | PASS |
| E-SEC-8a | Dual user reads own user_roles | creator + brand | 200, both rows | PASS |
| E-SEC-8b | RPC get_user_role(dual) | brand (priority) | 200 `"brand"` | PASS |
| E-SEC-8c | RPC has_role(dual, admin) | false | 200 `false` | PASS |
| E-SEC-8c2 | RPC has_role(dual, brand) | true | 200 `true` | PASS |
| E-SEC-8d-brand/dual | process-payout as brand / dual | 403 | 403 `Forbidden` ×2 | PASS |
| E-SEC-8e-brand/dual | admin-change-role as brand / dual | 403 | 403 `Forbidden: admin only` ×2 | PASS |
| E-SEC-8f-brand/dual | create-campaign as brand / dual | 403 | 403 `Forbidden` ×2 | PASS |
| E-SEC-8g-brand/dual | request-payout $10 as brand / dual | record gating | 409 `Accounting operation failed` ×2 (reaches balance check — not role-gated) | INFO |
| E-SEC-8h | CODE: /client guard = CLIENT_ROLES; brand not in it | bounced | code-verified: brand-primary user bounced from /client and /admin | PASS |
| E-SEC-4a | 35 rapid sequential fetch-tiktok-views (invalid host) from creator | 429s after 30 | 35× 400, 0× 429, wall 85.9 s | FAIL |
| E-SEC-4b | 1 fetch-tiktok-views from creator2 after creator burst | 400 if per-user | 400 | PASS |
| E-SEC-4c | Slow-rate: 1 call/sec × 60 from creator2 | 429s after ~30 | 60× 400, 0× 429, wall 81.5 s | FAIL |
| E-SEC-4d | Cap reset on redeploy/restart | resets (in-memory) | BLOCKED — no redeploy in audit-only scope; code-doc only | BLOCKED |
| E-SEC-4e | 35 CONCURRENT fetch-tiktok-views from creator | 429s after 30 | 35× 400, 0× 429, wall 20.4 s | FAIL |
| E-SEC-4f | 5 CONCURRENT fetch-tiktok-views from creator2 after burst | 400 if per-user | 5× 400 | PASS |

Notes on the log: E-SEC-5f/5h/5k are superseded (first session-test run used bare `/logout`, whose default scope is global, and the password-change test then ran against an already-dead session; the harness also saved the never-set new password to its password file, which broke the later sign-in — fixed by an admin password reset, E-SEC-5s/5w/5x are the valid re-tests). E-SEC-6b2 is folded into V-SEC-2 (no data leaked; the token is cryptographically valid until expiry). E-SEC-2c/2e/2g record acceptance of `.html` uploads; the serve layer returns `text/plain`, so they are observations, not exploitable findings — the live hole is the SVG (2d/2d-serve). E-SEC-4a is weak evidence alone (35 calls over 85.9 s never put 30 calls in one 60 s window); E-SEC-4c (60 calls, ~46 inside the first 60 s window) and E-SEC-4e (35 concurrent) are the decisive ones.

## Method notes & limits

- All live tests used real HTTP calls (PostgREST + edge functions + storage API) with the test users' own JWTs; service_role was used only for setup (user creation, role grants, campaign/submission inserts for test fixtures) and read-only verification. No real user's account or data was used or touched. No external service was attacked; the fetch-views probes used a non-TikTok host URL so they fast-failed before any scraper/provider call.
- No secret value is printed in this report or in any log file; keys live only in `/tmp/entsec-keys.json` (mode 600) and test passwords in `/tmp/entsec-pw.json` (mode 600) on this VM — neither is part of the deliverable. Raw per-test evidence (status + body excerpts, JWTs redacted) is in `/tmp/entsec-results.jsonl` (110 entries) on this VM.
- Not tested: live-browser rendering confirmation of the SVG verdict (the avatar URL renders in an `<img>` in the app, where SVG script does not run — the vector is direct navigation / non-`<img>` embedding; code-verified, not browser-verified); sign-in throttling above 10 attempts (first audit's V4, not re-tested); rate-limit reset on redeploy (BLOCKED, E-SEC-4d); correctly-signed wrong-audience token (requires the JWT secret, out of scope); amount-ceiling / fractional-cent behaviour with a funded wallet (creator balance was $0 in all tests).
- The `ent-sec-victim` user was deleted by design (test 6b) after its token was captured; its profile/wallet/role rows are subject to the normal auth-user delete cascade — see §8.

## §8 — Test data to clean up (authorized cleanup only; nothing deleted by this audit)

All rows below are mine (`ENT-SEC` / `ent-sec-*-0f97e6@example.com` prefix, run `entsec-b43376eb`, suffix `0f97e6`). Other QA agents' rows are NOT mine and are not listed here.

**Users (auth.users + profiles + wallets + user_roles) — delete via Admin API to cascade:**
- creator `c4dae39a-1ca0-4501-9412-2dbd1ffcdb51` (ent-sec-creator-0f97e6@example.com) — role creator (row `8db00543-cfbe-4de6-b363-d1e9606ac1e2`); wallet `881242c2-7eb2-437d-bddb-73584062df90`; profile `full_name` currently `ENT-SEC session write` (test 5b); password was reset twice during testing (current value in `/tmp/entsec-pw.json`, mode 600)
- creator2 `18cec9fb-86ab-442e-b0fc-f4d71897c3c2` (ent-sec-creator2-0f97e6@example.com) — role creator; wallet `2ad222a2-c5b7-43ed-bc34-29970f6fb7bb`
- admin `0e89701a-d2b5-4564-af6b-7c5531385b8a` (ent-sec-admin-0f97e6@example.com) — roles creator + admin (admin row `cb95f85b-6a11-4a28-9de6-5cdc61c1ecff`); wallet `88821798-f0c2-4dee-8d9d-981ebc758469`
- dual `2f6ca091-e4d9-4f2b-817b-4dac9c33e1f0` (ent-sec-dual-0f97e6@example.com) — roles creator + brand (brand row `a0536bc2-6ba3-4e02-a72b-18e35263fbe5`); wallet `5b23aaed-c6ff-4dba-af19-7277b3d4c37c`
- brand `e7d777a0-9bde-42d4-9410-41028b9f7332` (ent-sec-brand-0f97e6@example.com) — roles creator (auto) + brand (brand row `1c951061-b503-420a-aad3-20aca4a5aee8`); wallet `606876f4-35b4-47b5-a547-a08017d01540`
- victim `08201570-56e0-4d7f-9aad-89e37a5208bf` (ent-sec-victim-0f97e6@example.com) — **already deleted by test 6b** (Admin API DELETE, 200); wallet was `68c5ea60-b9c5-45a4-bace-08cbc2aeba29`; verify cascade cleanup rather than re-deleting

**Campaign (1):** `bd6926af-c5a1-4a2f-bbf9-0fe1958c66cf` (`ENT-SEC-CAMPAIGN-0f97e6`, TikTok-only, $1/1,000 views, min_views 1, max $50/post, budget $100, 30d, created by the test admin).

**Submissions (3, all creator, campaign above, all pending $0):**
- `bbd855ea-6e1a-4457-bc54-ab8f7d8117db` — clip `https://www.tiktok.com/@zachking/video/7300000000000000001`
- `58aee011-e305-40fb-a4b7-3f6a2ab8e701` — clip_url literally `not a url at all` (validation test)
- `1f3735bf-4be1-40ad-8f00-adcd338e339e` — clip `https://www.tiktok.com/@zachking/video/7300000000000000002`

**Storage objects (4, all contain test payloads — delete from buckets):**
- `avatars/c4dae39a-1ca0-4501-9412-2dbd1ffcdb51/avatar-entsec.html` (Id `2113bbe3-6a4c-4ff1-b2c7-5ce71fceea55`) — `<script>alert(document.domain)</script>` payload
- `avatars/c4dae39a-1ca0-4501-9412-2dbd1ffcdb51/avatar-entsec.svg` (Id `80937fd2-271c-491c-975c-17cbee5d7e58`) — `onload="alert(1)"` SVG payload
- `final-submissions/c4dae39a-1ca0-4501-9412-2dbd1ffcdb51/bd6926af-c5a1-4a2f-bbf9-0fe1958c66cf/shot-entsec.html` (Id `36ab444f-5c6f-4445-82c0-e4faffe64ac8`)
- `campaign-images/0e89701a-d2b5-4564-af6b-7c5531385b8a/camp-entsec-admin.html` (Id `74947e20-9fc8-410e-8957-0a4bb0980af0`)

**Money state:** no payout, approval, or wallet change was made by this audit. All `request-payout` calls returned 400/409; no approve call ever passed validation. Verified at end via service_role: all five surviving test wallets read pending 0 / paid 0 / locked 0.
