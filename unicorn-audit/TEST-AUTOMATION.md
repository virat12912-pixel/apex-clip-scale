# TEST-AUTOMATION — Test Automation & Continuous Quality (Division 13)

- Workstream: F (Product Experience, Fix Re-verification & Test Automation), UNICORN-LEVEL audit
- Date: 2026-12-03 (IST ~11:56–12:15; UTC 06:25–06:45)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Repo: ~/workspace/apex-site-fix — READ-ONLY for this workstream (no code fixed, no branch created, no tests added; the commands below only ran the existing checks and rebuilt `dist/`, which the build itself regenerates)
- Version: git HEAD `3ce059f`, working tree DIRTY (54 paths — the fix batch under audit). All runs below are against that dirty tree, i.e. the code that is live (live bundle md5 matches the local build; see C-FEATURE-COVERAGE.md §0).

## 1. Run results (exact outputs)

All four gates run in the repo at HEAD `3ce059f` + the uncommitted fix batch.

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm test` (vitest run, v3.2.7) | **PASS — 48/48 tests, 9/9 files, 0 failures.** Duration 5.65s. |
| Typecheck | `npm run typecheck` (`tsc -b`) | **PASS — 0 errors.** Exit 0. |
| Linter | `npm run lint` (`eslint .`) | **FAIL — 3 errors, 0 warnings.** Exit 1. |
| Production build | `npm run build` (`vite build`) | **PASS — built in 15.53s.** 2,985 modules transformed. Output `dist/assets/index-BaEeOZYw.js` (1,427.83 kB, gzip 393.25 kB) — matches the live bundle name and md5. |

### 1.1 Tests — per-file counts (was 42/42 in 8 files at the enterprise audit)

| File | Tests | Result | Change since enterprise audit |
|---|---|---|---|
| `tests/acceptedBudget.test.ts` | 3 | pass | — |
| `tests/campaignRequirements.test.ts` | 5 | pass | — |
| `tests/cors.test.ts` | 3 | pass | — |
| `tests/money-paths.test.ts` | 16 | pass | — |
| `tests/qaFrontendFixes.test.ts` | 5 | pass | **NEW** — covers the fix batch's frontend helpers |
| `tests/rateLimit.test.ts` | 3 | pass | — |
| `tests/rolePriority.test.ts` | 4 | pass | +1 (B-BE-03: brand is a client role) |
| `tests/securitySql.test.ts` | 5 | pass | — |
| `tests/uploadValidation.test.ts` | 4 | pass | — |
| **Total** | **48** | **48 pass, 0 fail** | +6 tests, +1 file |

### 1.2 What the 6 new tests actually cover

- `qaFrontendFixes.test.ts` (5): `formatCompactNumber` K/M/B/T incl. the reported 1,000,011,400 → "1B" (B-ADMIN-05); `dedupeById` drops a repeated id but keeps two rows sharing a name (B-ADMIN-06); `mapErrorToUserMessage` maps the raw duplicate constraint to "This clip was already submitted." and asserts no "constraint" leaks (B-MED-01); `resolveCampaignImageUrl` re-points old-project URLs at the live project (B-LOW-01); `isTimeoutLikeError` recognises abort/timeout wording (B-CRIT-01).
- `rolePriority.test.ts` (+1): `CLIENT_ROLES` is exactly `["brand","client_admin","client_manager","client_viewer"]`, `isClientRole("brand")` is true, `pickPrimaryRole(["brand","client_admin"])` is `"brand"` (B-BE-03).
- These are real assertions on real functions (no mocks except literal inputs). They are also all pure-function tests — the same boundary limitation as the rest of the suite (§3).

### 1.3 Lint — 3 errors, unchanged, all in one file

```
supabase/functions/_shared/security.ts
  8:37  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
  8:62  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
  8:67  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
✖ 3 problems (3 errors, 0 warnings)
```

Same 3 errors as the enterprise audit, on the committed tree (not on local dirt): line 8, `export type Client = SupabaseClient<any, "public", "public", any, any>;`. The `any`s are deliberate (the file's own comment explains `Client` collapses to `never` without them). Correct fix is a targeted suppression or rule config, not a type change — noted, not changed (audit only). **CI is therefore still red at HEAD for the same reason it was red before the fix batch.**

### 1.4 Production build

- Exit 0, 15.53s, 2,985 modules. Main chunk `index-BaEeOZYw.js` 1,427.83 kB (gzip 393.25 kB) — matches the live bundle byte-for-byte (md5 `f43608d7…`).
- One warning: chunk size — "Some chunks are larger than 500 kB after minification" (the 1,418 kB main chunk); Vite suggests dynamic `import()` or `manualChunks`. Unchanged from the enterprise audit (the admin pages are lazy, the creator pages are not).
- `prebuild` only warns on missing Supabase env vars (fails only with `CHECK_SUPABASE_ENV_STRICT=1`) — by design per `AGENTS.md`.

## 2. CI status

**CI is configured but red — same as the enterprise audit, for the same reason.**

- `.github/workflows/ci.yml` — triggers on push and pull_request, Node 24, `npm ci`, then in order: `npm test`, `npx tsc -b`, `npm run lint`, `npm run build`. All four gates are wired; nothing is manual-only.
- Local runs on the current tree: test ✓ (48/48), typecheck ✓ (0 errors), **lint ✗ (3 errors)**, build ✓. A CI run on this tree fails at the `npm run lint` step. GitHub Actions run history could not be verified from this VM (no authenticated `gh` CLI), so this is inferred from the local lint failure on the committed tree, not from an observed red run.
- `.github/workflows/update-views-cron.yml` — daily 06:00 UTC cron + manual dispatch POSTing to `update-all-views`. It is a scheduled job, not a test gate. **It is deleted in the working tree but the deletion is uncommitted**, so on main it still exists and still points at the old project (`https://htkcortbngtlkjkmgbca.supabase.co/functions/v1/update-all-views`). Until the deletion is pushed, the dead scheduler is still live on main (harmless to the live project only because it targets the wrong project).
- `scripts/check-edge-auth.mjs` runs inside `npm test` (via `securitySql.test.ts`) — it passed in this run. It still carries the documented `update-all-views` wildcard-CORS exception.
- No other CI config (no other workflow files, no pre-commit hooks, no `pretest`/`prepush` hooks in `package.json`).

## 3. Coverage map — critical business workflows

"Covered" means a test in the repo exercises the behavior. Wiring/integration/live behavior is a separate column — the suite's persistent gap.

| Critical workflow | Unit test? | Wiring / live? | Live evidence this audit | Verdict |
|---|---|---|---|---|
| Submit → approve → payout (money loop) | None (helpers only) | Manual only | Full loop run live by this audit: submit → process → approve $50 → final → payout $10 → approve → paid; wallet reconciles ($90/$0/$10) | **No automated regression coverage** |
| E1 payout amount honored | None | Manual only | Live: $10 request → $10.00 payout (C §2.2) | **None** |
| B-BE-01 demographics enforcement | None (format/size only, client-side) | Manual only | Live: NULL-screenshot insert → 400 (C §2.3) | **None** |
| B-BE-02 campaign expiry (gate + completion) | None (no test references `end_date`) | Manual only | Live: expired-campaign insert → 400; completion unscheduled (C §2.4) | **None** |
| B-BE-03 brand → client roles | **NEW** — `rolePriority` B-BE-03 case (pure function) | Manual only | Live: role grant + redirect + bundle (C §2.5) | Helper only; guard wiring untested |
| B-BE-04 update-all-views scoping | None | Manual only | Live: unscoped call → 400; dashboard button orphaned (F-NEW-01) | **None — and the gap just shipped a regression** |
| B-CRIT-01 submit hang / timeout | **NEW** — `isTimeoutLikeError` only (string matching) | Manual only | Bundle strings only; browser unproven | Helper only; no E2E/browser test |
| B-MED-01 duplicate message | **NEW** — mapping unit test | Manual only | Live: server still returns raw 409; bundle mapping present | Helper only; toast unproven |
| E3 clip URL validation | None | Manual only | Live: process gate 400s, insert still 201s (C §2.10) | **None** |
| FIN-02 global payout guard | None | Manual only | Live: BOTH arms reproduce with a pending global payout (C §2.16) | **None** |
| V2 verify rate limiting | Helper only (`rateLimit.test.ts`) | Manual only | Live: 0× 429 in 86 calls (C §2.11) | Helper passes; wiring + live effectiveness unproven — and live it does not trip |
| Rule enforcement (platforms/min_views/hashtags/links/min_payout_views) | Helpers only (`campaignRequirements`) | Manual only | Verified live in earlier audits; not re-run here | **None** (server enforcement untested) |
| Budget cap / auto-complete | Helper only (`acceptedBudget`) | Manual only | Not re-run here | Helper only |
| Idempotency / concurrency | None | Manual only | H-04 replay reproduced live as a side effect (§4.2) | **None** |
| RLS / role enforcement / auth | File-text regex only (`securitySql`) | Manual only | Held in earlier audits; spot-checked live here (403s, 401s) | No live RLS/RPC tests |
| Notifications (B-BE-05) | None | Manual only | Live: 5 notification types received in the E1 loop | **None** |
| Campaign edit UI (B-ADMIN-01) | None | Manual only | Live: route + chunk + server PATCH verified | **None** |
| Payout controls UI (B-ADMIN-02) | None | Manual only | Live: `process-payout` approve → 200 | **None** |
| Campaign image fallback (U-HIGH-01) | **NEW** — `resolveCampaignImageUrl` + (implicitly) `CampaignImage` | Manual only | Live: URLs still 400; fallback in bundle | Helper only; render unproven |
| Suspense fallback (U-HIGH-02) | None | Manual only | Bundle strings only | **None** |
| Number formatting (U-MED-03) | **NEW** — `formatCompactNumber` | Manual only | Bundle + usage verified | Helper only; render unproven |
| Session revocation (E4) | None | Manual only | Tokens expired mid-audit (3600s) and refresh worked; revocation not re-tested | **None** |
| Brand application flow | None | Manual only | Role grant verified live; application approve → role path not run (no live application) | **None** |

**Bottom line, unchanged from the enterprise audit:** every Critical/High defect has zero automated coverage beyond pure helpers. The fix batch added 6 good unit tests, all at the same boundary. None of the 20 edge-function handlers is tested; no component, page, hook integration, RPC, RLS, browser, or E2E test exists. The suite would pass unchanged if E1, FIN-02, B-BE-01, B-BE-02, V2, or the F-NEW-01 regression were reintroduced — and F-NEW-01 proves the point: the scoping fix shipped with no test asserting its only UI caller passes a scope.

## 4. Test-quality notes (tests pass while live behavior is broken — new instances)

1. **`rateLimit` passes; V2 is broken live.** The helper is correct and tested; the verify functions now call it — but 86 live calls produced 0× 429 (even the 30/min fetch control). The test proves the bucket; nothing proves the bucket accumulates on the platform. The file itself documents the per-instance limitation.
2. **`qaFrontendFixes` passes; the dashboard button is broken live.** The new tests cover the helpers the fix touched, but nothing asserts that `AdminDashboard`'s refresh call supplies the `campaign_id` the function now requires. The regression shipped green.
3. **`rolePriority` (B-BE-03) passes; brand navigation is unproven.** The test asserts the role list and predicate; the route guards in `App.tsx`, the Dashboard redirect, and the sidebar branch are untested. Live API + bundle evidence covers them this time, but no regression net exists.
4. **`securitySql` passes; it never looks at the database.** Regex guards on migration *files* (including one under `pending-migrations/`) pass whether or not the migration was applied live. The live posture still rests entirely on manual probes.
5. **H-04 replay reproduced as a side effect:** submitting the same reel to a second campaign as the same creator → `process-submission` 409 "This clip has already been processed" (one (creator, clip URL) → one processed row, by design). No test pins this rule; it was discovered only because the FIN-02 probe needed a second clip.

## 5. Recommendations (sustainable testing architecture)

In priority order. Financial and permission workflows must have strong automated regression coverage before the next fix batch ships.

1. **Fix the red gate first (1-line class):** suppress or reconfigure the 3 deliberate `any`s in `supabase/functions/_shared/security.ts:8` so `npm run lint` passes and CI goes green. Until then every push is red and the pipeline's signal is unusable — the suite can be green while CI is red, which is how regressions ship unnoticed.
2. **Edge-function HTTP tests (highest value):** a Deno test harness that boots each handler with a mocked Supabase client (or a disposable project) and asserts status + body for: `process-submission` (E3 junk URLs, H-04 replay, rule enforcement), `request-payout` (E1 partial amounts, $10 minimum, FIN-01 global path), `review-final-submission` (B-BE-01 screenshot refusal, FIN-02 guard), `process-payout` (approve/paid/reject + idempotency), `update-all-views` (unscoped → 400, scoped → 200), `verify-*-bio` (rate-limit wiring — call the handler 11× and assert the 11th is 429 *in one process*, which also documents the per-isolate limit honestly).
3. **RPC/DB tests against a disposable project:** apply migrations, then assert `accounting_request_payout` honors amounts, `accounting_review_final` refuses screenshot-less finals, `complete_expired_campaigns` completes expired campaigns, the FIN-02 guards (the exact bug — a paid/pending global payout must NOT block another campaign's final), trigger behavior (B-BE-01/B-BE-02 gates, username normalization), and wallet reconciliation after a full loop. These are the tests that would have caught FIN-02 and E1.
4. **UI contract tests for the fixed flows:** at minimum, assert that every caller of a scoped edge function passes the scope (the F-NEW-01 class — a static grep test in the `securitySql` style would have caught it: "every `update-all-views` invoke supplies `campaign_id` or `user_id`"), that `CampaignDetail` passes `onStage`, that `/admin/edit-campaign/:id` is routed, and that payout buttons exist on the routed page. Cheap, no browser needed.
5. **One real browser E2E (happy path):** creator sign-up → verify → submit a real clip → admin approve → final → payout request → approve. This is the only thing that closes B-CRIT-01, B-MED-01, B-ADMIN-01/02 clicks, and brand navigation. Run it against a disposable project or a staging environment, not production. **There is still no staging environment** — full load testing and destructive tests (last-admin guard, global refresh, expiry completion) remain un-runnable for the same reason the enterprise audit gave.
6. **Make the rate limiter honest or replace it:** either accept the per-instance bucket as a best-effort layer and say so in the product (and stop claiming V2 fixed), or move to a DB-backed counter (the fix the code comment already names). A test that only exercises the in-memory helper will keep passing while the live behavior stays unthrottled.
7. **Commit discipline:** the update-views cron deletion is uncommitted, so the dead scheduler is still live on main. Deletions that change scheduled behavior must land in the same commit as the code that assumes them (the scoping fix assumes no unscoped caller — the cron and the dashboard button were both unscoped callers, and only the cron was even addressed, uncommitted).

## 6. New bugs found (this workstream — test automation)

| ID | Severity | Title | Evidence |
|---|---|---|---|
| F-NEW-07 | Medium | No test covers the `update-all-views` caller contract — the F-NEW-01 regression shipped with a green suite | `grep` over `tests/`: zero references to `update-all-views`. The only UI caller passes no scope. A one-line static assertion would have caught it. (Same root cause as F-NEW-01; filed here as the coverage gap.) |
| F-NEW-08 | Low | CI has been red at HEAD across two audits for the same 3 lint errors — the pipeline's signal is unusable and nobody fixed the gate | Local runs: lint exit 1, same 3 errors, on the committed tree. `ci.yml` runs lint after test/typecheck, so every push fails at that step. |

## 7. Confirmed vs suspected vs blocked

- **Confirmed (ran in this session):** `npm test` 48/48 pass (9 files, 5.65s); `tsc -b` 0 errors; `eslint .` FAIL, exit 1, 3 errors in `security.ts:8`; `npm run build` pass, 15.53s, output byte-identical to the live bundle; `ci.yml` gates test → typecheck → lint → build (CI red by inference from the local lint failure); coverage map as in §3 (read from `tests/` + `src/` + live probes in C-FEATURE-COVERAGE.md).
- **Suspected:** nothing in this section is suspected — every run result above was executed. The CI-red verdict is inferred (no authenticated `gh` CLI to read Actions history), stated as such.
- **Blocked:** GitHub Actions run history (no auth); any test that needs a live browser, a staging environment, or a disposable Supabase project (none exists); `pg_proc`/`pg_cron` verification (no Management API token). No branches created, no tests added (not authorized by the task).
