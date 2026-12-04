# Automated Test Coverage — Enterprise QA Audit (Apex Clip Scale)

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Repo: ~/workspace/apex-site-fix
- Version at audit start: git HEAD `3ce059f`, live bundle `index-DqlwB46V.js`
- Scope of this workstream: AUTOMATED TEST COVERAGE only. Audit only — no code fixed, nothing deployed, no branch created, no test cases added.
- First audit (read first): `QA-AUDIT-REPORT.md` — it did not run the unit tests; that is what this report does.
- Method: ran the suite, typecheck, linter and production build locally at HEAD; read all 8 test files (504 lines total) and traced each tested import to its real caller.

## 1. Run results (exact counts)

All four commands run at HEAD `3ce059f`, working tree clean except the QA reports (untracked) and a 3-line change to `QA-TEST-PLAN.md`.

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm test` (vitest run, v3.2.7) | **PASS — 42/42 tests, 8/8 files, 0 failures.** Duration 5.10s. |
| Typecheck | `npm run typecheck` (`tsc -b`) | **PASS — 0 errors.** Exit 0. |
| Linter | `npm run lint` (`eslint .`) | **FAIL — 3 errors, 0 warnings.** Exit 1. |
| Production build | `npm run build` (`vite build`) | **PASS — built in 15.11s.** 2,985 modules transformed. |

### 1.1 Tests — per-file counts

| File | Tests | Result |
|---|---|---|
| `tests/acceptedBudget.test.ts` | 3 | pass |
| `tests/campaignRequirements.test.ts` | 5 | pass |
| `tests/cors.test.ts` | 3 | pass |
| `tests/money-paths.test.ts` | 16 | pass |
| `tests/rateLimit.test.ts` | 3 | pass |
| `tests/rolePriority.test.ts` | 3 | pass |
| `tests/securitySql.test.ts` | 5 | pass |
| `tests/uploadValidation.test.ts` | 4 | pass |
| **Total** | **42** | **42 pass, 0 fail** |

### 1.2 Typecheck

`tsc -b` exits 0 with no output — zero type errors.

### 1.3 Lint — 3 errors, all in one file

```
supabase/functions/_shared/security.ts
  8:37  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
  8:62  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
  8:67  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
✖ 3 problems (3 errors, 0 warnings)
```

All three are the `any` generics on line 8:

```ts
export type Client = SupabaseClient<any, "public", "public", any, any>;
```

The file is committed at HEAD (`git diff` shows no change to it), so **the lint gate fails on the committed tree, not on local dirt**. Consequence for CI: see §5 — the `ci.yml` lint step would fail a run on this HEAD (after test and typecheck pass). The `any`s are deliberate (comment on lines 4–7 explains `Client` collapses to `never` without them), so the correct fix is a targeted lint suppression or rule config, not a type change — noted here, not changed (audit only).

### 1.4 Production build

- Exit 0, built in **15.11s**, 2,985 modules transformed.
- Main bundle: `dist/assets/index-DqlwB46V.js` — **1,418.38 kB (gzip 390.52 kB)**. The bundle filename matches the live bundle (`index-DqlwB46V.js`), consistent with the repo at HEAD being what is deployed.
- One warning: **chunk size** — "Some chunks are larger than 500 kB after minification" (the 1,418 kB main chunk). Vite suggests dynamic `import()` code-splitting or `manualChunks`. No other warnings except a stale Browserslist notice (caniuse-lite 18 months old).
- `prebuild` (`node scripts/check-supabase-env.mjs`) only warns on missing Supabase env vars (fails only with `CHECK_SUPABASE_ENV_STRICT=1`) — by design per `AGENTS.md`, because Lovable's production build has not supplied them.

## 2. Per-file coverage mapping — what each test actually covers

Every test imports and calls the **real** function under test (no mocks, except literal fake `File` objects in `uploadValidation` and literal input objects elsewhere). No test invokes a deployed edge function, touches a database, makes an HTTP call, or renders a component. The suite is pure-function unit tests + static file-text guards only.

| File (tests) | Real code under test | What it covers | What it does NOT cover |
|---|---|---|---|
| `acceptedBudget.test.ts` (3) | `calculateAcceptedBudgetChange` in `supabase/functions/_shared/accepted-budget.ts` | Pending clip spends 0 even when its estimate exceeds the remaining budget; approved clip caps spend at the remaining budget and completes the campaign; approved clip within budget does not complete it. | The SQL-side `campaign_accepted_spend` helper and the `accounting_*` RPCs that actually move money; whether every money path calls this helper (only caller in the tree is `process-submission` — `refresh-views` / `update-all-views` use the SQL helper instead); concurrency; the live stale `spent_budget` display (B-BE-07). |
| `campaignRequirements.test.ts` (5) | `getMissingCaptionRequirements`, `isBioLinkRequirementSatisfied` in `src/lib/campaignRequirements.ts` | Hashtag/mention word-boundary matching across a long caption (no partial-word match); TikTok bio-link rule exempt below 1,000 followers, required at/above 1,000; Instagram bio-link required regardless of followers. | Platform restriction, `min_views`, `required_hashtags` and `min_payout_views` server-side enforcement (the rules the E2E test found client-only); the TikTok bio-link double-escaping bug B1 (that was in the scraper/edge layer, not this helper); whether `process-submission` actually enforces these helpers (wiring — the helper is imported by `process-submission` and `useSubmissions`, but no test exercises the enforcement path). |
| `cors.test.ts` (3) | `isAllowedOrigin`, `corsHeadersForOrigin` in `supabase/functions/_shared/cors.ts` | Production, Lovable preview and localhost origins allowed; lookalike/subdomain/plain-http/unrelated/null/undefined/garbage origins rejected; allowed origin reflected in the header, omitted otherwise. | `corsHeadersForRequest` — the function the handlers actually call (not imported by the test); OPTIONS preflight handling; the `update-all-views` wildcard `Access-Control-Allow-Origin: *` (line 10 of its `index.ts`), which is explicitly excepted in `scripts/check-edge-auth.mjs`. |
| `money-paths.test.ts` (16) | `src/lib/earnings.ts` (reconcile/total/pending/available/canRequest/approvedOnly), `src/lib/payoutValidation.ts` (PayPal email, Solana address), `sumApprovedSpend` from `src/hooks/useCampaigns.ts`, `classifyRefreshResult`/`tallyRefreshOutcomes`/`refreshRunFailed` in `supabase/functions/_shared/refresh-counting.ts` | Approved+paid clips count, pending stays a separate estimate; final earnings replace clip sums only once the final is approved; $10 + min-views eligibility; available balance excludes live campaigns, campaigns with a payout row, and unapproved finals; payout gating; approved-only spend totals; PayPal/Solana destination validation; refresh outcome classification (0 views = success, missing key = skipped, null/RPC failure = error) and run-failure tally. The file header itself states: "hook/page/edge-function integration coverage is still untested". | **Everything that actually moves money**: the `accounting_request_payout` RPC (E1 — it ignores the requested amount), `accounting_clip`, `accounting_review_final`, wallet writes, idempotency keys, the $10 minimum as enforced server-side, partial payouts, any DB state. All 16 tests are client-side display/gating math on literal inputs. |
| `rateLimit.test.ts` (3) | `checkRateLimit`, `resetRateLimits` in `supabase/functions/_shared/rate-limit.ts` | 30/min per-user cap, 31st call blocked with `retryAfterSeconds: 60`; fresh window after expiry; per-user isolation. | The verify-* functions (they never call `checkRateLimit` — V2, see §4); cross-instance behaviour (the limiter is an in-memory map, so it does not hold across Supabase edge-function isolates/scaling); whether the fetch functions wire the limit correctly in production; retry-after headers. |
| `rolePriority.test.ts` (3) | `pickPrimaryRole` in `src/lib/roles.ts` | admin > platform_admin > brand; brand > creator; client_manager > creator; client_admin > client_viewer; creator > clipper; null for empty/unknown roles. | **The brand-vs-client pair — the exact B-BE-03 case.** `ROLE_PRIORITY` is `admin, platform_admin, brand, client_admin, client_manager, client_viewer, creator, clipper`, so a user holding both `brand` and a client role resolves to `brand` and can never reach `/client` — no test asserts that pair. Also untested: the SQL `get_user_role` mirror staying in sync, the route guards in `src/App.tsx`, and `CLIENT_ROLES` membership (`brand` not in it). |
| `securitySql.test.ts` (5) | Migration **file text** on disk (`supabase/pending-migrations/20261108020000_atomic_accounting.sql`, `supabase/migrations/20261201080005_fix_b18_scope_idempotency_keys.sql`, `supabase/migrations/20261201080010_fix_b04_release_campaign_reservation.sql`) + runs `scripts/check-edge-auth.mjs` | Regex guards: `campaign_accepted_spend` helper exists and is used ≥4 times, no raw submissions-sum recompute; review-final accepts admin OR platform_admin; idempotency unique index scoped per user `(user_id, idempotency_key)` with matching RPC lookup; reservation release on completion/delete with backfill; edge-function auth check passes for all functions. The file header states: "These do not run a database — they fail if a later edit reverts the fix in the migration files. Live application is verified by the DB agent's gate." | **The live database itself.** These tests grep repo files, so they pass even if a migration was never applied to the live project — note the first file lives under `pending-migrations/`. No live RLS, RPC, or auth behaviour is tested here; the QA audit's 107 live security probes are the only evidence for those. |
| `uploadValidation.test.ts` (4) | `validateImageUpload`, `MAX_FINAL_SUBMISSION_FILE_SIZE` in `src/lib/uploadValidation.ts` | Normal image under the cap accepted; non-image MIME rejected; `.svg` rejected even with an image MIME; files over the 10 MB cap and empty files rejected. | Server-side enforcement of any of it (there is none — the checks are client-side and bypassable by direct API call); **whether the screenshots are required at all** (B-BE-01: a final submission with NULL demographics/analytics screenshots inserts and is approved); actual storage upload; content sniffing (MIME is client-supplied). |

### Scale of what the suite touches vs. the product

- Test files: 8 (504 lines). Source: **156 files under `src/`**, **20 edge functions** (21 dirs under `supabase/functions/` including `_shared`), 19 tables, 35 routes.
- **0 of 20 edge-function handlers (`index.ts`) are tested.** Only 4 `_shared` helpers are tested (`accepted-budget`, `cors`, `rate-limit`, `refresh-counting`).
- **0 frontend components, pages, or hooks are tested** (one hook file is imported only for a pure helper, `sumApprovedSpend`).
- **0 database/RPC/RLS tests.** The only SQL-adjacent coverage is regex matching on migration file text.
- No E2E, browser, or integration tests of any kind exist in the repo.

## 3. Risk areas with NO test coverage at all

Mapped against the first audit's findings (`QA-AUDIT-REPORT.md` §6). "No coverage" means no test in the suite exercises the behaviour, even indirectly.

| Risk area / finding | Severity (first audit) | Coverage |
|---|---|---|
| **E1 — payout amount handling**: `accounting_request_payout` sets `amount := f.final_earnings`, discarding the requested amount ($0.01 → $100.00); partial payouts impossible | High | **None.** `money-paths` tests client-side eligibility only; no test calls the RPC or asserts the created payout amount. |
| **B-BE-01 — demographics/analytics enforcement**: final submissions with NULL screenshots insert (201) and approve (200) | High | **None.** `uploadValidation` tests file format/size, never presence/requirement, and only client-side. |
| **B-BE-02 — campaign `end_date`**: expired campaigns stay `active` and keep accepting clips | High | **None.** No test references `end_date` anywhere. |
| **B-BE-03 — brand/client roles**: approved brand can never reach `/client` (`brand` not in `CLIENT_ROLES`, outranks client roles) | High | **None for the failing case.** `rolePriority` never tests brand vs. a client role. |
| **B-BE-04 — `update-all-views` scoping**: unscoped global refresh (would reverse $102.23 of real Hh earnings); dead scheduler | High | **None.** `money-paths` tests refresh *outcome tallying*, not scoping or scheduling. |
| **B-CRIT-01 — browser submit flow**: submit hangs forever on "Checking clip 0 of 1..." | Critical | **None.** No browser/E2E test exists in the repo. |
| **Notification sending (B-BE-05)**: no notification on clip approve/reject, final review, payout request, campaign completion | Medium | **None.** No test touches `create-notification` or the notification RPCs. |
| **Notification type mismatch (B-BE-10)**: RPC writes `payout_reject`, UI expects `payout_rejected` | Low | **None.** |
| **Session revocation (E4)**: signed-out token still returns profile rows via PostgREST (200) | Medium | **None.** |
| **Social-account insert validation (E2) / username normalization (B-BE-08)**: empty/`"@"`/500-char/spaced usernames stored; casing variants duplicate rows | Medium | **None** (server-side). Client hook trim/strip is untested too. |
| **Clip URL validation at insert (E3)**: `""` and `"hello"` insert as pending rows | Medium | **None.** |
| **Verify-function rate limiting (V2)**: 10 concurrent `verify-tiktok-bio` calls all ran, 0× 429 | Medium | **Helper tested, wiring not.** `rateLimit` passes while no verify function calls the limiter. |
| **Sign-in throttle (V4)**: 10 rapid wrong passwords, no 429/lockout | Low (suspected) | **None.** |
| **Anonymous campaign enumeration (V1)**: anon key reads all campaigns + all 25 columns | Low | **None.** |
| **Stored XSS payloads (V3)**: `<script>`/`<img onerror>` stored raw | Low | **None.** |
| **Budget integrity (B-BE-06/B-BE-07, E8)**: harvishreddy4 wallet +$1,006.07; stored `spent_budget` stale on 3/6 campaigns; `total_budget` has no DB CHECK | Medium/Low | **None.** `acceptedBudget` tests the pure helper, never the stored value vs. the helper. |
| **Duplicate brand applications (B-BE-09)**, **rejected payout never re-requestable (B-BE-11)** | Low | **None.** |
| **Views-fetch latency / timeouts (E5)**: nonexistent video takes 37–116s to fail; UI has no timeout | Medium | **None.** No timing/timeout test. |
| **Duplicate-submit message (B-MED-01)**: raw Postgres constraint name leaked to the user | Medium | **None.** |
| **Pagination, dead code, `config.toml` project_id** (still points at old project `htkcortbngtlkjkmgbca`) | Low | **None.** |

In short: **every High and the Critical finding from the first audit has zero automated coverage.** The suite covers the helpers that were already correct; it does not cover any of the defects the audit found.

## 4. Test quality — test/prod gaps (tests pass while live behaviour is broken)

The suite uses real functions, not mocks — that is its strength. Its weakness is that every test stops at the pure-function boundary, while every live defect sits in the wiring, the server, or the database. Six concrete gaps where a green test coexists with a confirmed live failure:

1. **`rateLimit` passes; V2 is live.** The in-memory limiter is correct, but `grep` confirms only the three `fetch-*-views` functions call `checkRateLimit` — none of the three `verify-*-bio` functions do. Ten concurrent `verify-tiktok-bio` calls all ran (46–70s each, 0× 429). The test proves the helper; nothing proves the helper is used where it matters. (Also: an in-memory map cannot rate-limit across Supabase edge isolates, so even the fetch-side cap is per-instance.)
2. **`campaignRequirements` passes; rule enforcement was client-only until commit `3ce059f`.** The helpers were always correct; the E2E test proved the server ignored them (Instagram reel got full $5 in a TikTok-only campaign). The 3ce059f server-side enforcement is untested at the unit level and its live re-verification was still pending when the first audit was written. B1 (double-escaped TikTok bio links) also lived outside the tested helper, in the scraper/edge layer.
3. **`rolePriority` passes; B-BE-03 is live.** The test asserts the orderings that work and never asserts the one that breaks (brand vs. client role). Worse, the test *encodes* the ordering that causes the bug (`brand` above client roles in `ROLE_PRIORITY`), so the suite would keep passing after the fix is reverted.
4. **`money-paths` passes; E1 is live.** All 16 tests are client-side arithmetic on literal inputs. The payout amount bug is in the `accounting_request_payout` SQL RPC, which no test touches. A $0.01 request becoming a $100 payout is invisible to this suite.
5. **`securitySql` passes; it never looks at the database.** The tests regex-match migration *files*, including one under `pending-migrations/`. They pass whether or not the migration was ever applied to the live Supabase project. The live security posture rests entirely on the first audit's 107 manual probes, not on this suite.
6. **`uploadValidation` passes; B-BE-01 is live.** Format/size validation is correct client-side, but the server never requires the screenshots at all — a NULL-demographics final inserts and approves. The suite tests the shape of an optional upload, not the requirement that makes the payout verifiable.
7. **`acceptedBudget` passes; B-BE-07 is live.** The helper caps spend correctly, but stored `spent_budget` is stale on 3 of 6 real campaigns (She Viral −$107.49, cs2 −$916.67, Clip Gen +$101.91 vs. the helper). No test reconciles the stored value against the helper.
8. **`cors` passes; `update-all-views` still sends `Access-Control-Allow-Origin: *`.** The tested helpers are correct, but the one function that bypasses them is explicitly excepted from the `check-edge-auth` script (B-26 handoff), so the suite's own auth check passes around it.

## 5. CI status

**CI exists and is configured to run all four checks automatically — but it is red at this HEAD because of lint.**

- `.github/workflows/ci.yml` — triggers on **push and pull_request**, Node 24, `npm ci`, then in order: `npm test`, `npx tsc -b`, `npm run lint`, `npm run build`. All four gates are wired; nothing runs only manually.
- Local runs at HEAD: test ✓ (42/42), typecheck ✓ (0 errors), **lint ✗ (3 errors)**, build ✓ (15.11s). A CI run on this HEAD would therefore fail at the `npm run lint` step. (GitHub Actions run history could not be verified from this VM — the GitHub CLI is not authenticated here — so this is inferred from the local lint failure on the committed tree, not from an observed red run.)
- `.github/workflows/update-views-cron.yml` — daily 06:00 UTC cron + manual dispatch that POSTs to `update-all-views`. It is a scheduled job, not a test gate, and it **still points at the old project** (`https://htkcortbngtlkjkmgbca.supabase.co/functions/v1/update-all-views`) with a redacted token — corroborating B-BE-04's dead-scheduler finding. If it fires, it hits the wrong project.
- `scripts/check-edge-auth.mjs` (audit B-12) is invoked from `securitySql.test.ts`, so it runs inside `npm test` in CI — but it carries the documented `update-all-views` wildcard-CORS exception (see §4.8).
- No other CI config found (no other workflow files, no pre-commit hooks observed in the repo listing; `package.json` has no `pretest`/`prepush` hooks).

## 6. Verdict

- **Suite health: green but thin.** 42/42 tests pass, typecheck is clean, the build succeeds and reproduces the live bundle name. The suite is a genuine regression net for the four `_shared` helpers and three client lib modules it covers — and the `securitySql` regex guards are a reasonable tripwire against reverting the SQL fixes *in the repo*.
- **Coverage is the gap, not correctness.** The suite covers pure helpers that were already correct and covers **none** of the Critical/High defects in the first audit (B-CRIT-01, E1, B-BE-01, B-BE-02, B-BE-03, B-BE-04), **none** of the 20 edge-function handlers, **none** of the database/RPC/RLS layer, and **none** of the browser flows. Six of the eight test files would pass unchanged if the live defects they sit next to were reintroduced.
- **CI is configured but currently failing.** `ci.yml` runs test → typecheck → lint → build on every push/PR; the lint step fails on 3 committed `any` errors in `supabase/functions/_shared/security.ts:8`. Until that is resolved (suppression or rule config — the `any`s are deliberate per the file's own comment), every push is red and the pipeline's signal is unusable.
- **Biggest single risk:** there is no automated check anywhere between "pure helper returns the right number" and "the live product behaves correctly". The defects that block launch (browser submit hang, payout amount, demographics enforcement, end-date lifecycle, brand roles, unscoped global refresh) are all in that untested middle — server wiring, RPCs, and the UI — and today only manual QA catches them.
