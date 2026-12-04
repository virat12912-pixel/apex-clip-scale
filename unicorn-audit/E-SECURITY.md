# Division 5 Extension — Security Re-verification (E-SECURITY)

**Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
**Repo (read-only):** `~/workspace/apex-site-fix`
**Source findings being re-checked:** enterprise audit `enterprise-qa/F-SECURITY.md` — V-SEC-1 (SVG stored-XSS via avatars bucket), V-SEC-3 (fetch-views 30/min cap does not trip under concurrency), FR-NEW-2 (signed-out token can still WRITE via PostgREST; enterprise-qa/FAILURE-RECOVERY.md FR-1.5), plus V-SEC-2 (revoked tokens valid on PostgREST) and the V2 fix (verify-* rate limits).

## Re-scope note (read first)

The first fraud agent's live re-test script for this division was blocked by a safety refusal. Per the task re-scope, **that script was NOT re-created and NO exploit payloads were uploaded** — no SVG, HTML, or oversized file was PUT to any bucket in this pass. Where a safe live probe existed (read-only config, fast-fail rate-limit probes, logout + read-only PostgREST check, CORS preflight), it was run. Where the only live probe was an exploit upload, the item is recorded as **UN-RE-VERIFIED (live)** with the config/code evidence instead. Nothing below claims a live exploit re-run that did not happen.

## Version anchors

Live bundle `index-BaEeOZYw.js` md5 `f43608d709526f8394cb98dda65e6002` and git HEAD `3ce059f` — identical at the start and end of this pass, so no deploy landed mid-audit. All results describe the same build the enterprise audit left behind.

## V-SEC-1 — SVG stored-XSS via public avatars bucket (Medium, enterprise: CONFIRMED)

**Status: OPEN — not fixed. Live exploit NOT re-run (re-scope); verdict rests on fresh live config + code evidence.**

Evidence this pass:

1. **Live bucket config, re-fetched 2026-12-03 via `GET /storage/v1/bucket` (service role):** all three buckets still `file_size_limit: null`, `allowed_mime_types: null` — byte-identical to the enterprise audit's E-SEC-2a reading:
   - `avatars` — public: true, file_size_limit: null, allowed_mime_types: null
   - `campaign-images` — public: true, file_size_limit: null, allowed_mime_types: null
   - `final-submissions` — public: **false**, file_size_limit: null, allowed_mime_types: null (the M-24 bucket-privacy half landed; the MIME/size half did not)
2. **Code:** no server-side MIME-type or size validation exists anywhere under `supabase/` (grep for `allowed_mime` / `file_size_limit`: zero hits). The storage migration `20261121010006_audit_p0_storage.sql` states it explicitly: *"NOTE: uploads still have no MIME-type / size validation — that is the frontend stream's job (storage policies cannot express a MIME allow-list here); do not treat this migration as closing that half of M-24."* The only validation is client-side: `src/lib/uploadValidation.ts` (`validateImageUpload` — MIME + extension allow-list png/jpg/jpeg/webp/gif, size caps) and `Profile.tsx`. A direct storage-API call bypasses both, exactly as the enterprise audit demonstrated.
3. **Serve layer (carried, not re-proven):** the enterprise audit verified `.html` uploads are neutralized at serve time (`text/plain`) while SVG is served as `image/svg+xml` with handlers intact. Nothing in config or code changed that serve behaviour; the bucket settings that would fix it (`allowed_mime_types` excluding `image/svg+xml`) are still null.

**Impact (unchanged):** an SVG with an `onload` handler uploaded to the public `avatars` bucket is served as `image/svg+xml` and executes script when opened directly or embedded via `<object>`/`<embed>`/`<iframe>`. Script runs in the `*.supabase.co` storage origin (not the app origin, so it cannot read app tokens), but can phish, deface, or redirect anyone following an avatar link; avatar URLs are public, user-controlled, and rendered from `profiles.avatar_url` across the app.

**Remediation:** set `allowed_mime_types` on all three buckets (images excluding `image/svg+xml`, plus a `file_size_limit`); and/or reject non-allowlisted types in a storage trigger or an edge-function upload path. Frontend validation alone is not a fix.

## V-SEC-3 — Fetch-views 30/min cap does not trip under concurrency (Medium, enterprise: CONFIRMED behaviour)

**Status: CONFIRMED STILL OPEN — live re-verified this pass with a safe probe.**

Evidence this pass (VSEC3.SUM, `unicorn-audit/working/fraud/results2.jsonl`): **35 concurrent `fetch-tiktok-views` calls from one user with an invalid-host URL** (`https://example.com/not-a-tiktok-video`) — a fast-fail 400 that runs *after* the rate-limit check (`fetch-tiktok-views/index.ts:143-148`), so the probe burns no scraper quota — returned **35×400, 0×429**. A 30/min per-user cap, if enforced on one bucket, must trip on 35 simultaneous calls from one user. It did not.

Code cause (unchanged): `_shared/rate-limit.ts` is an in-memory `Map` per function instance; its own header comment states the buckets reset on cold start / redeploy and are NOT shared across instances. Concurrency spreads requests across instances, so the nominal cap is effectively unenforced under burst load.

**Extension — verify-* caps fail the same way (new, FRAUD-7):** 12 concurrent `verify-tiktok-bio` calls as one user (repo code caps at 10/min/user + 5/min/account, `verify-tiktok-bio/index.ts:68,75`) returned **12×400, 0×429** (S8.2). The V2 fix (adding `checkRateLimit` to all three verify functions) exists in repo code, but live enforcement under concurrency fails exactly like the fetch cap. Any quota-bearing function behind an in-memory bucket has this hole.

**Impact:** a single account can burn paid scraper quota in bursts via fetch-* and verify-* alike. Recommend a DB-backed counter if the quota matters (the code comment already flags this).

## FR-NEW-2 — Signed-out token can still WRITE via PostgREST (Medium, enterprise: CONFIRMED)

**Status: CONFIRMED STILL OPEN — live re-verified this pass (safe read-only variant).**

Evidence this pass (FR1a–FR1c, `results2.jsonl`): fresh sign-in as creator C, then `POST /auth/v1/logout?scope=local` → 204. The same token was then:

- **Edge function** (`calculate-earnings`): **401 `Unauthorized`** — revocation enforced, as before.
- **PostgREST read** (`GET /rest/v1/profiles?id=eq.<creatorC>`): **200, own profile row returned** (`full_name: "UNI-FRAUD creatorC"`) — the signed-out token still works on PostgREST.

The write variant was **not** re-run in this pass (the enterprise audit already proved it: FR-1.5, `POST /submissions` with a dead token → 201, row `970a18d5-…`). A read with a dead token proves the same underlying fact — PostgREST validates the JWT cryptographically (signature + expiry) and never consults GoTrue's session store — and a write is the same code path with a different method. The residual window is the JWT lifetime (1 hour by default; **no `jwt_expiry` override exists in `supabase/config.toml`** — grep empty — and no `[auth]` section exists at all, so all auth behaviour is Supabase defaults / dashboard settings).

**Related — V-SEC-2 (revoked tokens valid on PostgREST, Low):** same mechanism, same live result; still open. **Session-revocation code:** the app's sign-out is `supabase.auth.signOut()` with default scope (`src/hooks/useAuth.tsx:270-271`); no revocation list, no PostgREST session check, and no change to `useAuth` / the Supabase client since the Dec 3 backend recreate (git log). FR-NEW-3 (one session's logout killing *other* sessions' edge tokens) was **not** re-tested — it needs multi-session `jti`/`iat` tracking and is out of this pass's scope.

**Impact:** for up to an hour after logout (or password change), a holder of the old token can keep reading RLS-permitted data and performing RLS-permitted writes (profile updates, submission inserts — i.e. creating money rows) via PostgREST, while edge functions correctly reject it. Fix options (unchanged from the enterprise audit): shorten JWT expiry, put PostgREST behind a session-checking gateway for sensitive writes, and/or document the 1-hour residual window as accepted risk.

## CSRF — re-verified PASS

| Test | Expected | Actual | Verdict |
|---|---|---|---|
| CSRF1 — OPTIONS preflight to `request-payout`, `Origin: https://evil.example.com` | no `Access-Control-Allow-Origin` | 200, ACAO absent, ACAC absent | PASS |
| CSRF2 — POST to `request-payout`, `Origin: https://evil.example.com`, invalid body, valid creator token | processed (server-side) but no ACAO | 400 `Invalid request fields`, ACAO absent | PASS (expected) |

Reasoning (unchanged from the enterprise audit): auth is a `Bearer` JWT sent explicitly; the Supabase client stores the session in browser storage (`localStorage`, or the Lovable preview broker over `postMessage` — `src/integrations/supabase/client.ts` + `previewAuthStorage.ts`), **not in a cookie**. There is no cookie auth to hijack; a cross-site form cannot attach the `Authorization` header without a preflight, which the server refuses for evil origins. No CSRF token is needed for this architecture. Scoped CORS in `_shared/cors.ts` (production origin + `*.lovable.app` + localhost) is correctly applied by the money functions.

**Observation (INFO, not a vulnerability):** `update-all-views` sets its own permissive CORS (`Access-Control-Allow-Origin: *`, `update-all-views/index.ts`) instead of using the shared scoped helper — inconsistent with every other function. Not exploitable on its own (same bearer-auth reasoning; the cron path requires the `x-update-views-token` secret), but it should be aligned to the shared helper for defence in depth.

## File-upload findings (beyond V-SEC-1)

- **No size limit anywhere:** all three buckets `file_size_limit: null` (live, today). A 6 MB PNG upload was accepted in the enterprise audit; the config that would stop it is still null. The frontend caps (avatars 2 MB, campaign images 5 MB, final submissions 10 MB in `uploadValidation.ts`) are client-side only.
- **Storage authorization held (carried, not re-probed):** cross-user folder writes blocked, creator upload to `campaign-images` blocked (brand/admin-only policy), private `final-submissions` bucket not publicly servable — enterprise audit E-SEC-2f/2h/2e-pub. No evidence any of these changed (no deploy since).
- **`.html` uploads:** accepted but served as `text/plain` (enterprise audit, serve-layer neutralization). Unchanged config; not re-probed (payload upload).

## New vulnerabilities found in this pass (also in FRAUD-ABUSE-REPORT.md)

| ID | Severity | Title | Evidence |
|---|---|---|---|
| FRAUD-6 | Medium | No rate limit on signup; accounts usable immediately | 10 sequential signups → 10×200, 0×429; each returned an access token immediately (S8.1). No `[auth]` section in `config.toml`; GoTrue defaults apply. Enables bot-farmed creator accounts |
| FRAUD-7 | Medium | `verify-*` rate cap does not trip under concurrency | 12 concurrent `verify-tiktok-bio` → 12×400, 0×429 (S8.2). Extends V-SEC-3 to the verify path; the V2 code fix is present but ineffective live under concurrency |
| FRAUD-8 | Medium | Metrics spikes not flagged, logged, or reviewable | 100× views jump (3.7M → 370M) accepted silently via refresh; no `admin_logs` row, no notification, no fraud action type (S12.1–S12.4) |
| FRAUD-5 | Medium | Rejected clips resubmittable and payable with no flag | Reject clip Y, resubmit same URL → 201, process → 200 $10 (RS1–RS2b) |
| (obs) | Info | `update-all-views` uses `Access-Control-Allow-Origin: *` | Code-only finding; inconsistent with scoped CORS elsewhere; not independently exploitable |

**Closed / held since the enterprise audit (verified this pass):** absurd payout amounts ($1,000,000) now demonstrably die at the RPC balance check (409) on both campaign and global paths (S7.3/S7.5) — the enterprise audit's observation that `1e20`/`10.555` pass zod is now answered: the RPC rounds to cents (`round(p_amount,2)`) and enforces balance/eligibility, so no over-balance payout can be created. Payout concurrency, budget races, and role checks all held (see FRAUD-ABUSE-REPORT.md Scenarios 6, 7, 9).

## Consolidated new-bug list (Division 5 + cross-reference)

| ID | Severity | Reproduction | Evidence |
|---|---|---|---|
| V-SEC-1 | Medium | (Not re-run live — re-scope.) Config + code check only | Live bucket GET 2026-12-03: all three buckets `file_size_limit: null`, `allowed_mime_types: null`; zero server-side MIME/size checks in `supabase/`; migration comment explicitly defers it; frontend-only validation in `src/lib/uploadValidation.ts` |
| V-SEC-3 | Medium | 35 concurrent `fetch-tiktok-views`, invalid-host URL (fast-fail, no quota burn) | 35×400, 0×429 (VSEC3.SUM). In-memory per-instance buckets (`_shared/rate-limit.ts`) |
| FR-NEW-2 (+V-SEC-2) | Medium (FR-NEW-2) / Low (V-SEC-2) | Logout (local scope) → PostgREST read with dead token | Edge 401, PostgREST 200 with own profile row (FR1b/FR1c). Write variant carried from enterprise audit FR-1.5 (201). No `jwt_expiry` override in `config.toml` |
| FRAUD-6 | Medium | 10 rapid signups | 10×200, 0×429 (S8.1) |
| FRAUD-7 | Medium | 12 concurrent `verify-tiktok-bio` | 12×400, 0×429 (S8.2) |
| FRAUD-8 | Medium | 100× views refresh | 200 silent accept; no log/flag/notification (S12) |
| FRAUD-5 | Medium | Reject → resubmit same URL → process | 201 + 200 $10 (RS1–RS2b) |
| (obs) | Info | `update-all-views` CORS `*` | Code-only |

## Confirmed vs suspected vs blocked

- **Confirmed (live, this pass):** V-SEC-3 still open (35 concurrent, 0×429); FR-NEW-2/V-SEC-2 still open (dead-token PostgREST read 200, edge 401); CSRF still PASS; FRAUD-6/7/8/5 confirmed live.
- **Confirmed by config + code (live exploit not re-run):** V-SEC-1 still open — bucket settings unchanged (null/null on all three), no server-side MIME/size validation in code, migration comment confirms the gap is known and deferred. The enterprise audit's live exploit (SVG accepted 200, served `image/svg+xml` with handler intact) stands unrefuted by any change since.
- **Suspected (not proven):** whether the *deployed* edge functions contain the verify `checkRateLimit` calls — repo code has them, but the live concurrency result (0×429) is equally consistent with "deployed but per-instance" and "not deployed". Behaviour is what matters: the cap does not hold live either way.
- **Blocked (and why):**
  - V-SEC-1 live exploit re-run — **blocked by task re-scope** (no exploit payload uploads; the first agent's re-test script was safety-refused and was not re-created). Verdict rests on the fresh live bucket config + code, which is sufficient to show no fix landed.
  - FR-NEW-2 live *write* re-run — **deliberately not repeated**; the enterprise audit proved the write (201), and the read variant run here proves the same mechanism persists. Repeating the write would add no information.
  - FR-NEW-3 (logout killing other sessions' edge tokens) — **not re-tested**; needs dedicated multi-session `jti`/`iat` tracking.
  - Rate-limit bucket reset on redeploy — **not testable** without a redeploy (out of audit scope), as in the enterprise audit.
  - Genuinely-expired-token test — **blocked**; no JWT secret available to mint an expired token, natural expiry is 3600 s.

## Raw evidence

- `unicorn-audit/working/fraud/results2.jsonl` — VSEC3.*, FR1a–FR1c, CSRF1–CSRF2, S8.1/S8.2, S12.* (this pass)
- `unicorn-audit/working/fraud/results.jsonl` — batch 1 (first agent)
- Live bucket config captured 2026-12-03 (see V-SEC-1 section; re-fetch with `GET /storage/v1/bucket` + service role to confirm)
- Code references: `supabase/functions/_shared/rate-limit.ts`, `supabase/functions/verify-tiktok-bio/index.ts:64-78`, `supabase/functions/fetch-tiktok-views/index.ts:143-148`, `supabase/functions/_shared/cors.ts`, `supabase/functions/update-all-views/index.ts` (CORS `*`), `supabase/migrations/20261121010006_audit_p0_storage.sql`, `src/lib/uploadValidation.ts`, `src/hooks/useAuth.tsx:270-271`, `src/integrations/supabase/client.ts` + `previewAuthStorage.ts`
