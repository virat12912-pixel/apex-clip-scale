# G — Performance & Scalability (Division 7) — Unicorn Audit, Workstream D

- **Date:** 2026-12-03, ~06:28–06:38 UTC (11:58–12:08 IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- **Workstream:** Division 7 (Scale & Performance, SAFETY-SCOPED) — scaled-down probing + architecture reasoning. Audit only — nothing fixed, deployed, or deleted; no production data modified; no real payouts triggered.
- **Prior work read first, not redone:** `QA-AUDIT-REPORT.md` §9 (E5), `QA-EDGE-CASES.md` (E5), `enterprise-qa/G-PERFORMANCE-SCALABILITY.md` (the scaled-down baseline this report extends). This workstream re-measures the fetch ladder (E5) against the new fix batch, re-runs the 10-way concurrency probe, adds a mixed-burst probe, measures edge-function execution times on test data, and re-checks pagination live. It does NOT re-run the enterprise audit's page-load/auth medians as a baseline — it takes fresh samples and compares.

## 0. Scope statement — what was NOT tested (read first)

**Full-scale load testing was NOT run and requires a staging environment.** There is no staging environment; the live site is production. No uncontrolled load was applied: no 1,000/10,000/50,000/100,000 test creators, no 100–2,000 concurrent users, no 100 simultaneous submissions, no global `update-all-views` run, no real payouts triggered. **Maximum concurrency used in any probe was 12 simultaneous operations** (the verify rate-limit burst; the read probes used 10). All edge-function calls were single calls or small bursts against isolated test data (`UNI-D` campaigns, test accounts only). All timings below are small-sample probes (n = 3–12 per operation), not load-test results; every breaking-point figure in §7 is a **reasoned estimate labeled as such**, not a measured breaking point. P50/P95 values are computed from these small samples and are reported with their sample sizes — with n=5, P95 is effectively the max, and it is labeled that way.

## Version anchoring

| Checkpoint | git HEAD | Live bundle | Notes |
|---|---|---|---|
| Workstream start | `3ce059f` | `index-BaEeOZYw.js` (md5 `f43608d709526f8394cb98dda65e6002`, 1,428,138 B) | Public scraper healthy; local scraper down (see H-RELIABILITY.md §1.7) |
| Workstream end | `3ce059f` | `index-BaEeOZYw.js` (md5 identical, 1,428,138 B) | **No deploy landed during this workstream** |

The bundle changed from the enterprise audit's `index-DqlwB46V.js` before this workstream started. The working tree contains further uncommitted fix-batch changes (bounded ladder, verify rate limits, scoped refresh, submit timeouts); **every timing below is measured live**, not read from the diff. Counts moved during the audit (parallel QA activity): campaigns 84 → 101, submissions 112 → 181. Raw log: `/tmp/unicorn-d/results.jsonl`.

## 1. Page load (plain curl, no auth headers, 3 runs each)

The SPA shell is 11,771 B for every route (client-rendered; `/dashboard` unauthenticated returns 200 + shell and redirects in JS).

| Operation | Run 1 (TTFB / total) | Run 2 | Run 3 | Median total | Status |
|---|---|---|---|---|---|
| GET `/` (landing) | 1.55s / 1.57s | 1.23s / 1.30s | 0.69s / 0.75s | **1.30s** | 200 |
| GET `/auth` | 1.12s / 1.12s | 0.92s / 0.92s | 0.59s / 0.59s | **0.92s** | 200 |
| GET `/dashboard` (unauth) | 1.06s / 1.07s | 1.17s / 1.19s | 0.69s / 0.70s | **1.07s** | 200 |
| GET `/campaigns` | 0.98s / 1.04s | 0.72s / 0.77s | 0.63s / 0.68s | **0.77s** | 200 |
| GET `/admin` | 0.69s / 0.69s | 0.78s / 0.88s | 0.57s / 0.57s | **0.69s** | 200 |
| GET `/assets/index-BaEeOZYw.js` (bundle) | 0.96s / 1.52s | 0.56s / 1.22s | 0.66s / 1.46s | **1.46s** | 200, 1,428,138 B |

Notes: shell TTFB is 0.6–1.6s with visible cold-start spread on first run; the bundle (1.43 MB, up slightly from 1.42 MB) still dominates first paint at ~1.2–1.5s on this VM's link. No code-splitting evidence was checked. A probe run with a Supabase `apikey` header attached returned 403 from the Lovable host on every route — an artifact of that header, not a site defect (plain curl returns 200).

## 2. Auth + list APIs (sequential, 5 runs each, test accounts)

| Operation | Runs (s) | P50 | P95* | Max | Rows | Bytes | Status |
|---|---|---|---|---|---|---|---|
| Sign-in (email+password, 4 accounts) | 0.80, 1.29, 1.28, 1.35 (+1.04 fresh) | ~1.29 | 1.35 | 1.35 | — | — | 200 |
| Profile fetch (own) | 0.91, 0.88, 0.88, 0.84, 0.68 | **0.88** | 0.91 | 0.91 | 1 | 573 | 200 |
| `campaigns` list (creator) | 1.27, 0.61, 0.83, 0.76, 0.79 | **0.79** | 1.27 | 1.27 | 84 | 59,885 | 200 |
| `submissions` list (own creator) | 0.83, 0.98, 0.99, 1.12, 1.05 | **0.99** | 1.12 | 1.12 | 1 | 544 | 200 |
| `submissions` ALL (admin, with campaign+profile joins) | 0.92, 1.11, 1.23, 2.07, 3.48 | **1.23** | 3.48 | 3.48 | 112 | 77,368 | 200 |
| `payouts` ALL (admin) | 0.94, 0.83, 0.82, 1.26, 1.36 | **0.94** | 1.36 | 1.36 | 24 | 9,486 | 200 |
| `final_submissions` ALL (admin) | 0.97, 0.62, 1.38, 1.30, 1.66 | **1.30** | 1.66 | 1.66 | 30 | 34,562 | 200 |
| `notifications` own (creator) | 1.38, 1.01, 0.67, 1.24, 1.27 | **1.24** | 1.38 | 1.38 | 0 | 2 | 200 |
| `wallets` own (creator) | 1.09, 0.65, 0.94, 0.86, 0.60 | **0.86** | 1.09 | 1.09 | 1 | 257 | 200 |
| `social_accounts` own (creator) | 0.73, 0.61, 0.61, 1.17, 0.87 | **0.73** | 1.17 | 1.17 | 1 | 386 | 200 |

\* With n=5, P95 is the 5th-highest value (effectively the max); it is shown as measured, not as a production percentile.

Notes: nothing is slow in isolation — every read lands in ~0.6–1.7s, matching both prior audits. Two observations: (a) the admin submissions list degraded across its own 5 sequential runs (0.92 → 3.48s) while other lists stayed flat — sequential-run degradation on the heaviest joined query, plausibly contention from parallel QA activity rather than the query itself; it is reported, not root-caused. (b) Campaigns grew 84 → 101 rows during the audit and the list still returned in <1.3s; payload grows linearly at ~0.7 KB/row.

## 3. Edge-function execution times (single calls, test data only)

| Operation | Wall time | HTTP | Result | Notes |
|---|---|---|---|---|
| `fetch-instagram-views` — real reel `DgLBIFYxY4O` (owned by verified `@instagram`) | **26.37s** | 200 | `success:true`, 107,957,240 views | Was 39.09s (first audit). Second run during the isolation probe: **25.09s**, 107,963,750 views. |
| `fetch-instagram-views` — nonexistent reel `ZZZZZZZZZZZ` | **28.27s** | 200 | `success:false`, `scrape_failed` | **Was 83.7s. Fixed.** |
| `fetch-tiktok-views` — real video `6768504823336815877` (owned by verified `@zachking`) | **3.47s** | 200 | `success:true`, 2,400,000,000 views | Was 10–12s. |
| `fetch-tiktok-views` — nonexistent video, owned account (`@zachking/video/9999999999999999999`) | **14.39s** | 200 | `success:false`, `scrape_failed` | **Was 37.6s. Fixed.** |
| `fetch-tiktok-views` — nonexistent video, unowned account | **1.70s** | 403 | Ownership rejection | Ownership now fast-fails before the ladder when the author resolves. |
| `fetch-tiktok-views` — real video, unowned account | **1.83s** | 403 | Ownership rejection | Same fast-fail. |
| `fetch-youtube-views` — nonexistent video `ZZZZZZZZZZZ` | **1.75s** | 200 | `success:false`, `VIDEO_NOT_FOUND` | **Was 116.1s. Fixed — 66× faster.** |
| `fetch-youtube-views` — real video `dQw4w9WgXcQ`, unowned account | **2.22s** | 403 | Ownership rejection | Fast-fail. |
| `refresh-views` — approved TikTok clip (admin) | **4.50s** | 200 | `success:true`, 67,900,000 views, earnings $5 → $100 (delta capped against remaining budget) | Was ~27s. |
| `process-submission` — IG reel with assertion (Reprocess recovery) | **2.76s** | 200 | `success:true`, 107,964,708 views, $100.00 estimate | Fast once the fetch is done; the fetch is the cost, not the processing. |
| `calculate-earnings` (approve) | 1.34–2.70s | 200/409 | Per-call | 8 calls measured across the reliability probes. |
| `review-final-submission` (approve) | 2.38–3.20s | 200/409 | Per-call | 3 calls measured. |
| `create-campaign` | 1.25–2.33s | 201/400 | Per-call | 10 calls measured. |
| `update-all-views` scoped to an empty campaign | **4.95s** | 200 | `total: 0, updated: 0` | The scoping gate itself is cheap; per-row refresh cost is the `refresh-views` cost above. |

**E5 re-measurement verdict: FIXED at the API level.** Worst-case fail is now IG nonexistent at 28.27s (was 116.1s YT); every other fail is ≤14.4s; real fetches run 3.5–26.4s. The mechanism is visible in the fix batch's working tree (parallel provider race with a hard ladder budget — IG `LADDER_BUDGET_MS = 40_000` — plus per-step deadlines and ownership fast-fail), and the live timings match that design. What is NOT fixed: IG is still the slowest path (26–28s both success and fail — the ladder budget is the floor, not the ceiling, for IG), and there is still no fast-fail for an IG video that exists but whose author cannot be resolved up front. The UI side of E5/B-CRIT-01 (60s per-attempt deadline, max 2 attempts, progress stages) is present in the live bundle but **not verified in a live browser** (blocked — subagents cannot drive a browser).

## 4. Concurrency probes (max 10 parallel reads; plus one 12-way edge burst)

Method: thread-pool bursts of identical calls; sequential baselines taken immediately before each burst. No writes in the read probes.

| Probe | n | Success | Latencies (s) | Median | P95 | Max | 429 / 500 |
|---|---|---|---|---|---|---|---|
| Profile read, sequential baseline | 1 | 200 | 0.92 | — | — | — | 0 / 0 |
| Profile read ×10 | 10 | 10/10 (200) | 2.92–3.37 | **3.14** | 3.37 | 3.37 | 0 / 0 |
| Campaigns list, sequential baseline | 1 | 200 | 0.91 | — | — | — | 0 / 0 |
| Campaigns list ×10 | 10 | 10/10 (200) | 2.98–3.90 | **3.43** | 3.70 | 3.90 | 0 / 0 |
| Admin submissions list, sequential baseline | 1 | 200 | 0.95 | — | — | — | 0 / 0 |
| Admin submissions list ×10 | 10 | 10/10 (200) | 3.42–4.31 | **3.83** | 4.31 | 4.31 | 0 / 0 |
| Mixed profile+campaigns ×10 | 10 | 10/10 (200) | 3.14–4.16 | **3.75** | — | 4.16 | 0 / 0 |
| `verify-tiktok-bio` fast-fail ×12 (edge burst) | 12 | 12/12 (400, expected fast-fail) | 4.87–5.66 | **~5.2** | 5.66 | 5.66 | **0×429** |

Findings:
- **No failures at 10-way concurrency: 40/40 reads returned 200, zero 429s, zero 500s.** Correctness under a small burst is fine — same as the enterprise audit.
- **Latency degrades ~3.5–4.5× under just 10 concurrent reads** (sequential ~0.9s → burst median 3.1–3.8s), tightly clustered per burst (all 10 slow together). This reproduces the enterprise audit's 4–5× finding on a different day with a different bundle — it is a stable property of the deployment, not a one-off. The mixed burst (different endpoints) degrades the same way, pointing at a shared server-side bottleneck (pooler / free-tier compute), not one slow query.
- **The degradation also hits edge functions:** the 12-way verify burst took 4.87–5.66s per call for a path that takes ~1s sequentially (UNI-D-04, Low). Under a burst even a rejected call costs ~5s of server time.
- **The verify rate limit did not trip** in the 12-way burst (0×429 against a 10/min/user cap) — see H-RELIABILITY.md UNI-D-01. The burst also shows the cap's per-instance design failing exactly where it matters.
- **Not measured:** anything above 12 concurrent, any concurrent writes beyond the reliability probes' 2-way races, any sustained load. The 10-way degradation is a warning sign for headroom, not a breaking point.

## 5. Pagination — re-checked live and in code

| Check | Result |
|---|---|
| Admin `submissions` list via PostgREST (admin token) | **181 rows in a single response**, `Content-Range: 0-180/*` (no total), no `limit`/`offset` in the request. Payload ~0.7 KB/row. |
| Admin `campaigns` list | 101 rows, ~60–72 KB, single response. |
| Code: `useAllSubmissions` / `useAllPayouts` / `useAllFinalSubmissions` | **Still no `.limit()` / `.range()`** in the working tree (grep across the three hooks + the three admin list pages: zero hits). The fix batch did not touch pagination. |
| Code: `useAllSubmissions` realtime subscription | Still invalidates the whole `["submissions", "all"]` query on **every** `UPDATE` to the `submissions` table — every status change anywhere triggers a full refetch of the entire list for every admin viewing it. |
| PostgREST default cap | Standard Supabase caps un-limited reads at **1,000 rows**. Past 1,000 submissions the admin list will silently show only the newest 1,000 with no error and no "showing 1,000 of N" indicator. At 181 rows today the cap is not yet hit, but the growth rate during audits alone (69 → 112 → 181 in one day, mostly test data) shows how fast the runway burns. |

**Verdict: pagination is still absent — the exact defect both prior audits filed, unchanged.** At current row counts the lists are fast (~1s); the defect is a correctness-at-scale cliff (silent truncation at 1,000), not a current latency problem. The repo's `pagination` UI primitive is still dead code (first audit §3).

## 6. Database-side (read-only; Management API re-check blocked)

The Management API SQL re-check was **blocked**: the `supabase` CLI surrogate token returns `Invalid access token format` from this shell, and the direct Management API call returns `JWT could not be decoded`. The enterprise audit's DB-side measurements therefore stand as the prior evidence (13 MB database, 55 users then; 23–25 connections at rest, unchanged during a 10-way burst — ruling out connection-count exhaustion as the cause of the §4 degradation at that scale). What this workstream adds live: row counts via PostgREST (campaigns 101, submissions 181, payouts 24, finals 30 at end of audit) and the Content-Range evidence in §5. No heavy SQL was run against production (no cross joins, no unindexed scans beyond the admin lists' own queries, which are the product's real read path).

## 7. Bottleneck analysis (ranked by measured cost × blast radius)

Every "degrades at" figure is a **reasoned estimate** from the measured numbers and the code — none is a measured breaking point.

### B-P1 — The scraper-backed fetch ladder is still the throughput ceiling, but the ceiling is now ~4× higher (was HIGH, now MEDIUM)

- **Evidence (measured):** worst fail 28.27s (IG), best fail 1.75s (YT); real fetches 3.47s (TikTok) – 26.37s (IG); `refresh-views` 4.50s. The fix batch parallelized the ladder and capped it (IG 40s budget). E5's 37–116s failure times are gone.
- **Estimate:** one creator submitting 1 IG clip still waits ~26s (TikTok ~3.5s); the UI's 2-attempt × 60s budget means one bad IG clip can still hold the form up to ~120s in the worst case, but with progress stages and a bounded outcome instead of an unbounded hang. 10 simultaneous IG submits ≈ 10 instances × ~26s of scraper burn — the system still has no queue and no concurrency cap on these calls, and the 30/min in-memory cap does not bind across instances (§4, UNI-D-01). At ~100 submissions/day the scraper quota and edge-function concurrency are still the gating cost, but the per-call cost is now roughly a third of what it was.
- **What changed vs the enterprise audit:** B-P1 drops from HIGH to MEDIUM because the ladder is bounded and parallelized. It remains the first bottleneck because it is the only path whose cost is measured in tens of seconds and whose failure mode (scraper down) has no monitoring (H-RELIABILITY.md UNI-D-05).

### B-P2 — Verify functions: rate limit exists in code, does not bind under burst (MEDIUM, unchanged in effect)

- **Evidence (measured + code):** 12 concurrent `verify-tiktok-bio` calls all ran, 0×429 (H-RELIABILITY.md D4); the cap is 10/min/user, per-instance in-memory (`_shared/rate-limit.ts` header says so). A single verify that actually runs the ladder still costs up to ~50s of scraper work (enterprise audit §3; not re-measured here — the burst used the fast-fail path deliberately to avoid burning quota).
- **Estimate:** unchanged from the enterprise audit — any authenticated account can fan verify calls across instances with no effective throttle. This is a quota-burn vector first, a latency vector second. Needs a DB-backed per-account cap if quota has a dollar cost.

### B-P3 — Unbounded admin lists + realtime refetch-all (MEDIUM, unchanged)

- **Evidence (code + live):** no `.limit()` on the three money lists; 181 rows returned in one 0–180/* response; realtime `UPDATE` subscription invalidates the whole list on every submission change (§5).
- **Estimate:** unchanged — at ~1,000 submissions the PostgREST cap silently truncates the admin list; before that, payload grows linearly (~0.7 KB/row + joins) and each realtime-triggered refetch moves the whole list. At ~10,000 submissions the admin pages are unusable as lists even though the data is fine. Fix is pagination (`.limit()` + keyset/range) plus scoping the realtime invalidation to the visible page.

### B-P4 — Plain reads degrade ~3.5–4.5× at only 10 concurrent requests (MEDIUM, re-confirmed)

- **Evidence (measured):** 10-way concurrent simple reads: median 3.14–3.83s vs ~0.9s sequential; 40/40 succeeded, 0 errors (§4). The enterprise audit measured the same shape (4–5×) and ruled out DB-connection exhaustion (23–25 conns, unchanged during a burst). This workstream adds: the degradation also hits mixed-endpoint bursts and edge-function fast-fail paths (UNI-D-04).
- **Estimate:** if 10 concurrent reads cost 4× latency, the headroom above idle is thin — likely free-tier pooler/compute contention. At ~50–100 concurrent dashboard loads (e.g. a campaign launch driving creators to the site at once), expect multi-second reads across the board and possible timeouts on the slowest paths, even before any scraper work. **This is an estimate, not a measurement** — the probe stopped at 10 by design and no degradation curve was mapped.

### B-P5 — `update-all-views` is now scoped, but still sequential with an 8-minute self-timeout (LOW-MEDIUM, reduced)

- **Evidence (code + measured):** unscoped calls now 400 (H-RELIABILITY.md D3); scoped empty run 200 in 4.95s; the function still loops rows sequentially (`supabase/functions/update-all-views/index.ts`) with `RUN_TIMEOUT_MS = 8 * 60 * 1000`; per-row refresh is now ~4.5s (TikTok) – ~26s (IG).
- **Estimate:** at ~13 slow IG refreshes a scoped run still hits its own 8-minute cap and stops; rows after the cutoff starve, in list order, every run. At the current 181 submissions a per-campaign run is fine (campaigns are small); at 500+ submissions in one campaign it is structurally incapable of finishing in one run. It must become per-campaign incremental + queued, or paginated with resume state. Severity drops from MEDIUM to LOW-MEDIUM because the dangerous part (global scope) is fixed; the throughput part remains.

### B-P6 — In-memory rate limit is not a quota guarantee (LOW-MEDIUM, re-confirmed with new evidence)

- **Evidence (code + measured):** the helper's own header says so; the 12-way verify burst (0×429) is now live evidence that the cap does not bind a concurrent burst, for the NEW verify cap as well as the old fetch cap.
- **Estimate:** the nominal cap is a speed bump, not a budget control. At low volume this does not matter; at any volume where scraper quota has a dollar cost, the cap cannot be relied on to bound spend.

### B-P7 — 1.42 MB JS bundle dominates first paint (LOW, unchanged)

- **Evidence (measured):** 1,428,138 B, ~1.22–1.52s download; shell TTFB 0.57–1.55s (§1).
- **Estimate:** on a slow mobile connection the bundle alone is a multi-second first paint before any data loads. Smallest bottleneck in this report; matters for creator acquisition (landing → sign-up), not system throughput.

## 8. Scale table — what the current numbers imply

Current live scale at audit end: ~101 campaigns, 181 submissions, 24 payouts, 30 finals (counts dominated by test data from parallel audits, not real usage). Projections below are **estimates** from the measured per-operation costs and the code properties, not measurements.

| Scale point | Admin lists | Views fetch / submit | `update-all-views` (scoped) | Plain reads |
|---|---|---|---|---|
| **Now** (~181 submissions) | Fine, ~1s; 181 rows/one response | IG 26s, TikTok 3.5s, YT ~2s; worst fail 28s | Fine per campaign; 0-row run 5s | ~1s sequential; 10-way already 3.5–4× slower (measured) |
| **~100 creators, ~500 submissions** | Lists ~500 joined rows per load; refetch on every update starts to sting | Same per-clip costs; 10 simultaneous IG submits = 10 × 26s scraper burn | Per-campaign runs OK if campaigns stay small; a 500-row campaign cannot finish in one 8-min run | Expect multi-second reads at modest concurrency (estimate) |
| **~1,000 creators, ~5,000 submissions** | **PostgREST 1,000-row cap silently truncates admin lists**; realtime refetch moves 1,000 rows per status change | Quota/concurrency cost dominates; verify abuse vector (B-P2) is the cheapest attack | Structurally incomplete per campaign; must be queued/incremental | Needs measured load testing against staging |
| **~10,000 submissions** | Admin lists unusable without pagination | Needs a queued/async fetch pipeline with fast-fail; sync 26s IG calls cannot be the submit path at volume | Must be replaced by per-campaign incremental refresh | Needs measured load testing against staging |

## 9. Verdict

**Performance today is adequate for the current scale on the read paths, and materially better than the last audit on every scraper-backed path — but the headroom is still thin and the scaling cliffs are unchanged.** Sign-in and list reads are ~1s; the page shell and bundle are acceptable on desktop. The fetch ladder — the system's defining bottleneck — is now bounded (worst fail 28.3s vs 116.1s; real TikTok fetch 3.5s vs 10–12s; refresh 4.5s vs ~27s) and `update-all-views` can no longer run globally. Those are genuine, measured improvements from the fix batch.

What has not moved: ten concurrent plain reads still cost 3.5–4.5× their sequential latency; the admin lists still have no pagination and will silently truncate at 1,000 rows; the rate limits (fetch and the new verify cap) still do not bind under a concurrent burst; the refresh job is still sequential with an 8-minute self-timeout; and there is still no staging environment in which to find the real knee of any of these curves. The first bottleneck is now the **shared read/compute contention (B-P4)** at low concurrency, followed closely by the **IG fetch ladder (B-P1)** at ~26s per clip and the **unbounded admin lists (B-P3)** as row counts grow.

**Full-scale load testing was NOT run** — there is no staging environment and the live site is production. The estimates in §7–§8 must be validated against staging before any launch-scale claim is made. Recommended next steps (for the parent, not taken here): provision staging; run a controlled ramp (10 → 50 → 100 concurrent reads; 10 → 50 concurrent submits against test campaigns) to find the real knee; paginate the three admin lists; make the rate limits DB-backed; queue the fetch/refresh work instead of running it synchronously in the submit path.

## 10. New bugs found (this workstream)

| ID | Severity | Title | Reproduction | Evidence |
|---|---|---|---|---|
| **UNI-D-01** | **Medium** | **Verify rate limit does not bind under a concurrent burst (0×429 on 12 simultaneous calls vs a 10/min cap)** | See H-RELIABILITY.md §4 (UNI-D-01) — 12 concurrent `verify-tiktok-bio` fast-fail calls, all 400, 0×429. The V2 fix's cap is per-instance in-memory and a burst spreads across instances. | H-RELIABILITY.md D4, 06:34:29 UTC. Performance impact: each verify that runs the ladder costs up to ~50s of scraper work, so an unthrottled burst is a quota-burn vector. |
| **UNI-D-04** | **Low** | **Concurrency degradation also hits fast-fail/validation paths** | 12-way verify burst: ~1s-sequential calls took 4.87–5.66s each. Extends B-P4 beyond reads. | §4 table. No errors — latency only. |
| **UNI-D-06** | **Low** | **Admin submissions list degrades across sequential runs (0.92s → 3.48s over 5 runs)** | §2 table: the admin submissions query (with joins) slowed monotonically across 5 sequential runs while all other lists stayed flat. Plausibly contention from parallel QA activity, not the query — reported as observed, not root-caused. If it reproduces on a quiet system, the joined admin query is the first read path to investigate. | §2, 06:29:10–06:29:18 UTC. |

## 11. Confirmed vs suspected vs blocked

**Confirmed (executed live):** E5 fixed at the API level — worst fail 28.27s (was 116.1s), all platforms re-measured (§3); B-BE-04 fixed — unscoped refresh refused, scoped run works (H-RELIABILITY.md D3); 10-way read degradation 3.5–4.5× re-confirmed on a different day/bundle (§4); pagination still absent live and in code (§5); page/API/edge timings in §1–§3 (n=3–12 per operation); failure isolation holds during a slow fetch (H-RELIABILITY.md D10.2).

**Suspected (not proven):** the shared bottleneck behind B-P4 is free-tier pooler/compute contention (same signature as the enterprise audit; connection exhaustion was ruled out by that audit's `pg_stat_activity`, not re-measured here — see below); the admin-list sequential degradation (UNI-D-06) is contention from parallel QA activity, not the query; the D4 burst spread across instances (inferred, not directly observed).

**Blocked / not run (and why):** full-scale load testing (no staging; live site is production; max 12 concurrent); concurrent writes beyond 2-way races; sustained load / degradation curve above 10-way; `update-all-views` scoped run against a campaign with live submissions (zero-row run proves the gate); Management API `pg_stat_activity` re-check (CLI surrogate token invalid from this shell; direct call `JWT could not be decoded`); live-browser verification of the submit-timeout UI (subagents cannot drive a browser — fix present in the live bundle, on-screen behavior unverified); mobile-viewport timings (desktop curl only).

## Appendix — measurement log (raw)

- Page loads: §1 (plain curl, 3 runs each; shell 11,771 B; bundle 1,428,138 B).
- Auth/lists: §2 (5 runs each; medians quoted; P95 = max at n=5).
- Edge functions: §3 (single calls; IG real 26.37s / 25.09s, IG fail 28.27s, TikTok real 3.47s, TikTok fail 14.39s, YT fail 1.75s, refresh 4.50s, process 2.76s).
- Concurrency: §4 (10-way probes ×4 incl. mixed; 40/40 200, 0× 429/500; 12-way verify burst 12/12 400, 0×429).
- Pagination: §5 (admin submissions 181 rows, `Content-Range: 0-180/*`; code grep: zero `.limit()`/`.range()` in the three money-list hooks + admin list pages).
- Raw per-call log: `/tmp/unicorn-d/results.jsonl` (221 records).
- Test data left in place: see H-RELIABILITY.md §6 (9 `UNI-D` campaigns, 8 submissions, 1 final; C1 wallet pending $231.00 / locked $10.00 / paid $10.00, reconciled exactly).
