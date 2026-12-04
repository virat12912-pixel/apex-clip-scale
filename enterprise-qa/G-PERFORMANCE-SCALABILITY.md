# Enterprise QA — G. Performance & Scalability

- **Workstream:** Performance & Scalability (scaled-down probing only)
- **Date:** 2026-12-03 (IST), audit run ~11:07–11:35 IST
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- **Repo:** ~/workspace/apex-site-fix
- **Auditor:** enterprise-QA performance subagent (audit only — no code fixed, nothing deployed)

## Version anchoring

| Checkpoint | git HEAD | Live bundle | Notes |
|---|---|---|---|
| Audit start | `3ce059f` | `index-DqlwB46V.js` | scraper healthy (per task brief) |
| Audit end | `3ce059f` | `index-DqlwB46V.js` | **No deploy landed during this workstream** |

## Scope statement — what was NOT tested

**Full-scale load testing was NOT run and requires a staging environment.** There is no staging environment; the live site is production. No uncontrolled load test was performed: no 1,000 test creators, no 100 concurrent users, no 100 simultaneous submissions, no global `update-all-views` run, no real payouts triggered. The only concurrency test was a small controlled probe of **10 parallel simple reads** (see §4), each a normal read. All edge-function calls were single calls against isolated test data. All timings below are small-sample probes, not load-test results; every breaking-point figure in §7 is a **reasoned estimate labeled as such**, not a measured breaking point.

## Prior work built on (not repeated)

- QA-AUDIT-REPORT.md §9 + QA-EDGE-CASES.md E5: fetch-ladder fail timings TikTok 37.6s, IG 83.7s, YouTube 116.1s; real IG reel 39.1s; refresh-views ~27s; TikTok real fetch ~10–12s.
- QA-SECURITY.md V2: verify functions have no rate limit; 10 concurrent `verify-tiktok-bio` calls ran 46–70s each, 0× 429.
- This workstream measured what those did **not**: page-load timings, sign-in/list-API medians, the `fetch-social-profile` success path, the IG ownership-rejection path, a 10-way read-concurrency probe with connection counts, DB-side query timings and row counts, and the code-level scaling properties of the admin lists, the rate limiter, and `update-all-views`.

## Test accounts (isolated, left in place — do NOT delete without the ID inventory)

| Account | User ID | Purpose |
|---|---|---|
| `ent-perf-1@example.com` | `64718d4c-4d72-4313-ac69-568613c09551` | Authenticated calls, social rows, edge-function calls |
| `ent-perf-2@example.com` | `7f12fa26-e82d-4dd8-ab5e-3ee878ae1097` | Created, unused spare |

Social rows created for `ent-perf-1` (via service_role, mirroring admin-verify):

| ID | Platform | Username | Verified |
|---|---|---|---|
| `c482b624-ca49-43c7-b6f6-cd76d90be7a8` | tiktok | `zachking` | false (for the verify call; code not in bio) |
| `44ebe1f3-7d05-42f7-9489-8af768d47dac` | instagram | `instagram` | true (admin-verify mirror, for the views fetch) |

No submissions were created. No payouts requested. No production rows modified.

---

## 1. Page load (curl, TTFB + total, 3 runs each)

All requests returned HTTP 200 with the same 11,771-byte SPA shell (the app is client-rendered; `/dashboard` unauthenticated also returns 200 + shell and redirects client-side).

| Operation | Run 1 TTFB / total | Run 2 TTFB / total | Run 3 TTFB / total | Median total | Size | Status |
|---|---|---|---|---|---|---|
| GET `/` (landing) | 2.83s / 2.88s | 0.73s / 0.77s | 0.56s / 0.58s | **0.77s** | 11,771 B | 200 |
| GET `/auth` | 0.70s / 0.77s | 0.80s / 0.82s | 0.77s / 0.77s | **0.77s** | 11,771 B | 200 |
| GET `/dashboard` (unauthenticated) | 0.89s / 0.89s | 0.65s / 0.70s | 0.89s / 0.89s | **0.89s** | 11,771 B | 200 |
| GET `/assets/index-DqlwB46V.js` (bundle) | 0.71s / 1.44s | 0.73s / 1.46s | 0.68s / 1.33s | **1.44s** | **1,418,646 B (~1.35 MiB)** | 200 |

Notes:
- Landing run 1 (2.88s) looks like a cold edge/CDN miss; runs 2–3 settle at 0.58–0.77s. First-visit TTFB is therefore variable, ~0.6–2.9s in this probe.
- The JS bundle is 1.42 MB uncompressed and takes ~1.3–1.5s to download on this VM's link; it dominates first paint. No code-splitting evidence was checked (out of scope for this probe).
- `/dashboard` unauthenticated does not redirect at the HTTP layer (200 + shell); the redirect happens in JS after the bundle loads, so an unauthenticated visitor pays the full bundle download before being bounced to `/auth`.

## 2. Auth + list APIs (3 runs each, test account `ent-perf-1`)

| Operation | Run 1 | Run 2 | Run 3 | Median | Max | Rows | Status |
|---|---|---|---|---|---|---|---|
| Sign-in (email+password) | 1.33s | 1.28s | 1.66s | **1.33s** | 1.66s | — | 200 |
| Profile fetch (`profiles`, own id) | 1.66s | 1.25s | 0.78s | **1.25s** | 1.66s | 1 | 200 |
| `social_accounts` list (own) | 1.38s | 1.07s | 0.90s | **1.07s** | 1.38s | 0 → 2 after setup | 200 |
| `campaigns` list (authenticated) | 0.89s | 1.08s | 1.20s | **1.08s** | 1.20s | 21 | 200 |
| `submissions` list (own) | 1.38s | 0.83s | 0.93s | **0.93s** | 1.38s | 0 | 200 |
| `campaigns` list (anonymous, anon key) | 0.81s | 1.27s | 1.49s | **1.27s** | 1.49s | 21 | 200 |

Notes:
- Nothing here is slow in isolation: every auth/list call lands in ~0.8–1.7s. This matches the first audit (§9: "Sign-in / list fetches: fast").
- The anonymous campaigns read (V1, first audit) still returns all rows — 21 rows at probe time via the anon key, same as authenticated. (Campaign count via PostgREST was 21; the SQL count later showed 48 — see §5 note on parallel QA activity creating test campaigns between probes.)
- Sequential baseline is noisy: individual reads ranged 0.78–3.19s across the session (see §4). Single-number medians above hide ~±1s jitter.

## 3. Edge-function timings (single calls, test data only)

| Operation | Wall time | HTTP | Result | Notes |
|---|---|---|---|---|
| `fetch-social-profile` — Instagram `@instagram` (own verified account) | **35.03s** | 200 | `success:true`, followers 684,221,018 | **NEW: not cheap.** The first audit only measured the 403 fast-fail for non-owned handles (1.26s / 2.38s, E10). The success path runs scraper-first, then Apify (60s client abort, 55s actor timeout) — see code §6. |
| `fetch-instagram-views` — real reel `https://www.instagram.com/reel/DdJtD6nPUdh/` (not owned by the caller's verified account) | **36.10s** | 403 | `success:false`, "The video must belong to one of your verified Instagram accounts" | **NEW: ownership rejection comes AFTER the full fetch.** The oEmbed pre-check (M-25) only fast-fails when oEmbed resolves the author; here it evidently did not, so ~36s of ladder ran before the 403. |
| `fetch-instagram-views` — real reel `https://www.instagram.com/reel/DgLBIFYxY4O/` (owned by verified `@instagram`) | **35.86s** | 200 | `success:true`, 107,904,640 views | Control run confirming the success path: consistent with the first audit's 39.09s (T-EDGE-81). |
| `verify-tiktok-bio` — TikTok `@zachking`, code not in bio | **50.11s** | 200 | `success:true`, `verified:false`, "Code … not found in bio" | Single call. Consistent with the first audit's 46–70s concurrent range (V2). Scraper-first, then ReefAPI, sequential, no visible timeout in the ladder code. |

What this adds to E5: the slow path is not limited to the views fetch. **Every** scraper-backed call costs 35–50s when it actually runs — profile fetch (35s), views fetch (36s), bio verify (50s). The only fast paths are validation failures (malformed URL ~1.3–2.1s) and the ownership 403 when oEmbed happens to resolve the author. A creator submitting one clip therefore waits ~36–50s per clip *per attempt*, and the UI retry loop in `useSubmissions.ts` multiplies that on failure (retries with backoff — see §6).

## 4. Concurrency probe — the ONLY concurrency test (max 10 parallel)

Method: 10 simultaneous identical GETs via a thread pool; each probe run once, plus one repeat of the profile probe and one burst with a simultaneous `pg_stat_activity` observation. No writes, no edge-function calls, no submissions.

| Probe | n | Success | Latencies (s) | Median | p95 | Max | 429 / 500 |
|---|---|---|---|---|---|---|---|
| Anonymous `campaigns` list ×10 | 10 | 10/10 (200) | 5.10–5.90 | **5.38s** | 5.81s | 5.90s | 0 / 0 |
| Authenticated profile read ×10 | 10 | 10/10 (200) | 4.47–5.18 | **4.54s** | 4.96s | 5.18s | 0 / 0 |
| Repeat: authenticated profile read ×10 | 10 | 10/10 (200) | 5.37–6.00 | **5.68s** | 6.00s | 6.00s | 0 / 0 |
| Burst + connection observation: authenticated profile read ×10 | 10 | 10/10 (200) | 3.53–4.53 | **~3.8s** | 4.53s | 4.53s | 0 / 0 |
| Sequential baseline (same call, between probes) | 1 | 200 | 3.19s, 0.95s | ~1.1s (from §2) | — | 3.19s | 0 / 0 |

Findings:
- **No failures at 10-way concurrency: 40/40 reads returned 200, zero 429s, zero 500s.** Correctness under a small burst is fine.
- **But latency degrades ~4–5× under just 10 concurrent reads.** Sequential median for the same calls is ~1.0–1.3s; under 10-way concurrency the median is 3.8–5.7s across three runs, tightly clustered (all 10 requests slow together, e.g. 5.37–6.00s). That clustering points at a shared server-side bottleneck (pooler / free-tier compute), not per-request variance.
- **It is NOT database-connection exhaustion.** `pg_stat_activity` observed *during* the burst showed 24 total connections (2 active, 14 idle, 8 null-state) vs 23 at rest (2 active, 13 idle, 8 null-state) — essentially unchanged. PostgREST/pooler multiplexed the 10 reads without opening 10 new connections.
- Caveat: the sequential baseline is itself noisy (0.78–3.19s), so the exact multiplier is approximate; the direction (concurrent ≫ sequential, reproducibly, three runs) is solid.
- **Not measured:** anything above 10 concurrent, any concurrent writes, any concurrent edge-function calls, any sustained load. The 10-way degradation is a warning sign for headroom, not a breaking point.

## 5. Database-side (Management API SQL endpoint, read-only)

**Timing caveat:** every SQL call below went through the Supabase Management API, which adds ~1.5–2s of round-trip overhead per call. The figures are *end-to-end call times, not pure query times*; the DB itself is 13 MB and the queries are trivial. Do not quote these as query latencies.

| Query | End-to-end time | Result |
|---|---|---|
| Row counts, all 19 public tables | 2.09s | See table below |
| `auth.users` count | 2.39s | 55 users |
| Campaign list (48 rows, 5 cols) | 2.94s | 48 rows |
| Submission list with joins (`LIMIT 50`) | 2.17s | 50 rows |
| Wallet lookup (single user) | 3.87s | 1 row |
| `pg_stat_activity` grouped by state | 2.10s / 5.57s (two calls) | 23–24 conns (see below) |
| Database size | 4.82s | **13 MB** |
| Largest tables | 1.60s | `users` 280 kB, `refresh_tokens` 160 kB, `submissions` 160 kB, `admin_logs` 104 kB, `notifications` 104 kB |

### Row counts (2026-12-03, ~11:20 IST)

| Table | Rows | Table | Rows |
|---|---|---|---|
| campaigns | 48 | payouts | 9 |
| submissions | 69 | final_submissions | 16 |
| profiles | 55 | final_submission_reviews | 16 |
| auth.users | 55 | notifications | 97 |
| social_accounts | 58 | admin_logs | 61 |
| wallets | 55 | user_roles | 66 |
| brand_applications | 2 | campaign_assignments | 1 |
| campaign_disqualifications | 1 | account_deletion_requests | 0 |
| campaign_analytics | 0 | clipper_stats | 0 |
| referrals | 0 | | |

Note on counts: the project is small (69 submissions, 48 campaigns, 55 users) but counts moved *during* this audit — campaigns went 21 (PostgREST probe, §2) → 48 (SQL count, §5) within ~20 minutes, and most of the 48 are `ENT-*` test campaigns from parallel QA work. The database is currently dominated by test data, not real usage. Scale estimates in §7 use the live counts as the starting point.

### Connection counts (`pg_stat_activity`)

| When | Active | Idle | Null-state | Total |
|---|---|---|---|---|
| At rest (call 1) | 3 | 13 | 8 | 24 |
| At rest (call 2) | 2 | 13 | 8 | 23 |
| During 10-concurrent read burst | 2 | 14 | 8 | 24 |
| After burst | 4 | 13 | 8 | 25 |

~23–25 connections sit open at rest on a 13 MB database with 55 users — most are idle pooler/dashboard connections, not user traffic. The burst did not move the total, which rules out connection-count exhaustion as the cause of the §4 latency degradation at this scale.

### Code check: admin lists use no `.limit()`

Confirmed in code (first audit's claim re-verified against HEAD `3ce059f`):

| Hook | Query | `.limit()`? |
|---|---|---|
| `useAllSubmissions` (`src/hooks/useSubmissions.ts:132`) | `select(*, campaign join, creator_profile join).order(created_at desc)` | **No** |
| `useAllPayouts` (`src/hooks/useWallet.ts:72`) | `select(*, user_profile join).order(created_at desc)` | **No** |
| `useAllFinalSubmissions` (`src/hooks/useFinalSubmissions.ts:131`) | `select(*, campaign join, creator_profile join).order(submitted_at desc)` | **No** |

For contrast, the hooks that *do* bound themselves: `useAdminLogs` `.limit(100)`, `useClientBalance` `.limit(50)`, `useNotifications` `.limit(50)`. Only the three money lists are unbounded.

Two compounding details:
1. **`useAllSubmissions` also subscribes to realtime `UPDATE` on the whole `submissions` table** and invalidates the entire `["submissions", "all"]` query on *every* update — so every status change anywhere triggers a full refetch of the entire list for every admin viewing it.
2. **PostgREST silently caps un-limited reads at its default max-rows (1,000 on standard Supabase).** The lists therefore do not grow without bound in bytes — they get silently truncated at 1,000 rows (newest 1,000, given the `desc` ordering). Past 1,000 submissions, the admin list will quietly stop showing older submissions with no error and no "showing 1,000 of N" indicator. That is a correctness-at-scale defect, not just a performance one.

## 6. Code evidence for the bottlenecks

### 6.1 Views-fetch ladder — 9 sequential rungs, 55s budget (IG)

`supabase/functions/fetch-instagram-views/index.ts`:
- Order: views-scraper (20s deadline) → Apify (45s client abort, 40s actor timeout) → SocialCrawl → Embed → GraphQL → Mobile API → HTML scrape → Jina proxy → Instagram120 → RapidAPI.
- `LADDER_BUDGET_MS = 55_000` gates the later rungs, but the early rungs can still consume most of it; measured success 35.9s, prior-audit failure 83.7s (pre-budget shape — the 55s budget appears to post-date that measurement, so the current worst case is likely ~55s + overhead, not 84s; **not re-measured** — the nonexistent-video fail timing was deliberately not repeated).
- Ownership pre-check (M-25) uses free oEmbed *before* paid calls, but falls back to checking the fetched author *afterwards* when oEmbed cannot resolve the author — measured: 36.1s then 403 (§3).
- `useSubmissions.ts` retries the fetch with backoff (`maxRetries`, exponential `retryDelayMs`), so one bad clip can cost 2–3× the single-call time in the browser flow — the mechanism behind B-CRIT-01's hang shape.

### 6.2 Verify functions — no rate limit, scraper-first ladder

- `grep checkRateLimit` hits only `fetch-instagram-views`, `fetch-tiktok-views`, `fetch-youtube-views` (+ the shared helper). **No `verify-*` function calls it; no `rate` reference exists in any verify function.** V2 (first audit) is confirmed still open in code at HEAD `3ce059f`.
- `verify-tiktok-bio`: scraper-first (`fetchProfileBioViaViewsScraper`), then ReefAPI `tiktok/v1/user_profile`, sequential. Measured single call: 50.11s.
- `fetch-social-profile`: scraper-first, then Apify profile scraper (60s abort, 55s actor timeout). Measured success path: 35.03s.

### 6.3 Rate limiter — in-memory, per-instance, self-described as non-guarantee

`supabase/functions/_shared/rate-limit.ts` (30 req/min/user/function):
> "this is an in-memory token bucket per function instance. It resets on cold start / redeploy and is NOT shared across instances, so a determined caller can exceed the nominal cap by spreading requests across instances or waiting out the window. … Do not present this as a hard quota guarantee."

The cap bounds a single instance, not a user. A caller fanning requests across instances (or a burst that lands on several warm instances) exceeds 30/min. The verify functions are not covered at all (§6.2).

### 6.4 `update-all-views` — global, sequential, 8-minute self-timeout, dead scheduler

- Takes **no campaign parameter** (no `req.json` / `campaign_id` input anywhere in the function) — every run selects *all* pending/approved submissions across *all* campaigns (`supabase/functions/update-all-views/index.ts:333-340`) and refreshes them in a **sequential** `for (const sub of submissions)` loop (line 363), calling the per-platform fetch per row (IG rows go through `fetch-instagram-views` internally).
- Self-timeout: `RUN_TIMEOUT_MS = 8 * 60 * 1000` (line ~356). At the measured ~36s per IG fetch, one run can complete at most ~13 slow IG refreshes before its own timeout stops it — and it processes in list order, so later rows starve first.
- Scheduler is dead: `.github/workflows/update-views-cron.yml:30` still posts to the **old** project `https://htkcortbngtlkjkmgbca.supabase.co/functions/v1/update-all-views`. The only live trigger is the AdminDashboard button (B-BE-04, first audit).
- Current blast radius if run: 69 submissions (all pending/approved subset), including real Hh earnings the first audit quantified at $102.23 reversible. Not invoked in this audit.

## 7. Bottleneck analysis

Ranked by (measured cost × blast radius). Every "degrades at" figure is a **reasoned estimate** from the measured numbers and the code, clearly labeled — none is a measured breaking point.

### B-P1 — The scraper-backed fetch ladder is the system's throughput ceiling (HIGH)

- **Evidence (measured):** success paths 35–50s per call — IG views 35.86s, IG profile 35.03s, TikTok verify 50.11s (§3); prior audit: IG fail 83.7s, YouTube fail 116.1s, refresh ~27s (E5). One call occupies one edge-function instance for ~40s and burns one paid-scraper attempt (Apify/Reef/SocialCrawl/RapidAPI) per rung tried.
- **Estimate:** a single creator submitting 1 clip waits ~36–50s; a creator submitting the UI's multi-clip form (the form now supports "Add Another") waits that *per clip, sequentially* through the hook's retry loop. 10 creators submitting at once ≈ 10 instances × ~40s of scraper burn — the system has no queue, no concurrency cap on these calls, and the 30/min in-memory cap does not bind across instances (§6.3). At ~100 submissions/day the scraper quota and edge-function concurrency become the gating cost; at ~100 *simultaneous* submits the ladder's per-call cost means the UI's 60s+ hang (B-CRIT-01) reproduces for every submitter at once.
- **Worst sub-case:** ownership rejection after a full fetch (§3, 36.1s → 403) burns the whole ladder for a request that could have failed in ~1s if the author were resolvable up front — and the oEmbed pre-check only works when oEmbed answers.

### B-P2 — Verify functions are unrate-limited and each costs ~50s of scraper work (MEDIUM, security-adjacent)

- **Evidence (measured + code):** single `verify-tiktok-bio` 50.11s (§3); first audit: 10 concurrent calls all ran, 46–70s each, 0× 429 (V2); code: no `checkRateLimit` in any verify function (§6.2).
- **Estimate:** any authenticated account can fire unlimited concurrent verify calls; 10 concurrent verifies ≈ 10 × ~50s of scraper/ReefAPI work with no throttle anywhere in the path. This is a quota-burn vector first and a latency vector second — it needs a per-account cap (the fetch functions' 30/min, DB-backed if quota cost matters), not more instances.

### B-P3 — Unbounded admin lists + realtime refetch-all (MEDIUM, grows with every submission)

- **Evidence (code + counts):** no `.limit()` on the three money lists (§5); `select(*)` + 2 joins; realtime `UPDATE` subscription invalidates the whole list on every submission change; current rows are tiny (69 submissions, 9 payouts, 16 finals) so nothing is slow *yet*.
- **Estimate:** at ~1,000 submissions the PostgREST default cap silently truncates the admin list (newest 1,000 only, older rows invisible, no indicator). Before that, payload grows linearly — at 1,000 submissions × full row + campaign + profile join, each admin page load and each realtime-triggered refetch moves ~1,000 joined rows. At ~10,000 submissions the admin pages become unusable as lists (truncated, slow, refetching on every status change) even though the underlying data is fine. Fix is pagination (`.limit()` + keyset/range) — the repo's `pagination` UI primitive is dead code (first audit §3), so this needs both the query and the UI.

### B-P4 — Plain reads degrade ~4–5× at only 10 concurrent requests (MEDIUM, headroom warning)

- **Evidence (measured):** 10-way concurrent simple reads: median 3.8–5.7s vs ~1.1s sequential; 40/40 succeeded, 0 errors (§4). Not caused by DB connections (24 vs 23 total during the burst, §5).
- **Estimate:** if 10 concurrent *reads* cost 5× latency, the headroom above idle is thin — likely free-tier pooler/compute contention. At ~50–100 concurrent dashboard loads (e.g. a campaign launch driving creators to the site at once), expect multi-second reads across the board and possible timeouts on the slowest paths, even before any scraper work is involved. **This is an estimate, not a measurement** — the probe stopped at 10 by design and no degradation curve was mapped.

### B-P5 — `update-all-views` cannot complete at scale and is unsafe to run (MEDIUM)

- **Evidence (code + measured per-call cost):** global scope, sequential loop, 8-minute self-timeout (§6.4); per-IG-fetch cost ~36s (§3).
- **Estimate:** at ~13 slow IG refreshes the run hits its own 8-minute cap and stops; rows after the cutoff are never refreshed in that run, and the run order means the same tail starves every time. At the current 69 submissions the job is already marginal if many are IG; at 500+ submissions it is structurally incapable of finishing in one run. It also remains unscoped (any run touches every campaign, including real earnings) and its scheduler points at the old project, so the only trigger is a manual button.

### B-P6 — In-memory rate limit is not a quota guarantee (LOW-MEDIUM)

- **Evidence (code):** the helper's own header says so (§6.3). 30/min/user/function, per instance, resets on cold start/redeploy.
- **Estimate:** the nominal cap is a speed bump, not a budget control. A burst spread across instances (or a redeploy mid-burst) exceeds it freely. At low volume this does not matter; at any volume where scraper quota has a dollar cost, the cap cannot be relied on to bound spend.

### B-P7 — 1.42 MB JS bundle dominates first paint (LOW)

- **Evidence (measured):** 1,418,646 B, ~1.33–1.46s download; landing TTFB 0.56–2.83s (§1).
- **Estimate:** on a slow mobile connection the bundle alone is a multi-second first paint before any data loads. This is the smallest bottleneck in this report; it matters for creator acquisition (landing → sign-up) rather than for system throughput.

## 8. Scale table — what the current numbers imply

Current live scale: 55 users, 48 campaigns, 69 submissions, 9 payouts, 16 finals, 13 MB database. Projections below are **estimates** from the measured per-operation costs and the code properties, not measurements.

| Scale point | Admin lists | Views fetch / submit | `update-all-views` | Plain reads |
|---|---|---|---|---|
| **Now** (69 submissions) | Fine, <1s queries | 36–50s per clip; UI hangs (B-CRIT-01) | Marginal: ~13 slow IG refreshes per 8-min run | ~1s sequential |
| **~100 creators, ~500 submissions** | Lists ~500 joined rows per load; refetch on every update starts to sting | Same 36–50s per clip; 10 simultaneous submits = 10 × 40s scraper burn | Cannot finish in one run; tail starves every run | 10-way concurrency already 4–5× slower (measured) |
| **~1,000 creators, ~5,000 submissions** | **PostgREST 1,000-row cap silently truncates admin lists**; realtime refetch moves 1,000 rows per status change | Quota/concurrency cost dominates; verify abuse vector (B-P2) is the cheapest attack | Structurally incomplete; must be per-campaign + queued | Expect multi-second reads at modest concurrency (estimate) |
| **~10,000 submissions** | Admin lists unusable without pagination | Needs a queued/async fetch pipeline with fast-fail; sync 40s calls cannot be the submit path | Must be replaced by per-campaign incremental refresh | Needs measured load testing against staging |

## 9. Verdict

**Performance today is adequate for the current scale (55 users, 69 submissions) on the read paths, and inadequate on every scraper-backed path.** Sign-in and list reads are ~1s; the page shell and bundle are acceptable on desktop. But every operation that touches the scraper — submitting a clip, refreshing views, verifying a bio, fetching a profile — costs 35–50s per call, has no fast-fail when its pre-check cannot resolve, and (for verify) no rate limit at all. Ten concurrent plain reads already cost 4–5× their sequential latency. The admin lists and the global refresh job are both built in ways that break silently as row counts grow (1,000-row truncation; 8-minute self-timeout).

**Full-scale load testing was NOT run** — there is no staging environment and the live site is production. The estimates in §7–§8 must be validated against staging before any launch-scale claim is made. Recommended next steps (for the parent, not taken here): provision staging; run a controlled ramp (10 → 50 → 100 concurrent reads; 10 → 50 concurrent submits against test campaigns) to find the real knee; bound the fetch ladder with a hard deadline and a fast ownership fail; rate-limit verify-*; paginate the three admin lists; scope `update-all-views` per campaign.

## Appendix — measurement log (raw)

- Page loads: §1 (curl `-w`, 3 runs each; landing run 1 cold 2.88s).
- Auth/lists: §2 (3 runs each; medians quoted).
- Edge functions: §3 (single calls; `fetch-social-profile` 35.03s, `fetch-instagram-views` 36.10s → 403 and 35.86s → 200, `verify-tiktok-bio` 50.11s).
- Concurrency: §4 (10-way probes ×4 runs incl. repeat; 40/40 200, 0× 429/500).
- DB: §5 (Management API SQL; counts 2026-12-03 ~11:20 IST; connections 23–25 total).
- Code refs: `src/hooks/useSubmissions.ts:132`, `src/hooks/useWallet.ts:72`, `src/hooks/useFinalSubmissions.ts:131`, `supabase/functions/_shared/rate-limit.ts`, `supabase/functions/fetch-instagram-views/index.ts` (ladder, `LADDER_BUDGET_MS = 55_000`, M-25 oEmbed check), `supabase/functions/verify-tiktok-bio/index.ts`, `supabase/functions/update-all-views/index.ts:333-363`, `.github/workflows/update-views-cron.yml:30`.
- Test data left in place: accounts `ent-perf-1@example.com` (`64718d4c…`), `ent-perf-2@example.com` (`7f12fa26…`); social rows `c482b624…` (TikTok @zachking, unverified), `44ebe1f3…` (Instagram @instagram, verified). No submissions, payouts, or production rows created or modified.
