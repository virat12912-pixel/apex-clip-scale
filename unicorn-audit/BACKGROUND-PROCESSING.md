# Division 10 — Background Processing & Event Architecture

- **Date:** 2026-12-03 (IST)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`, repo ~/workspace/apex-site-fix at HEAD `3ce059f`, live bundle `index-BaEeOZYw.js`
- **Method:** code inspection at HEAD + live Management API checks (functions list, SQL query endpoint). No jobs were run, no data modified, no `update-all-views` invocation.
- **Headline:** there is no background-processing architecture. There is one batch function, one cron file that points at the wrong project (and is deleted in the dirty working tree), zero queues, zero job tables, zero workers, and zero in-DB scheduling. Everything else runs synchronously inside the user's HTTP request. The system works at its current ~112-submission scale precisely because the load is tiny — and the failure modes are all silent.

## 0. Version anchors

Same as B-ARCHITECTURE-ASSESSMENT.md: HEAD `3ce059f`; bundle `index-BaEeOZYw.js` (1,428,138 bytes, md5 `f43608d7…`) unchanged start→end of this audit; edge functions redeployed mid-audit 2026-12-03 06:13:48–06:14:20 UTC (`update-all-views` now v4, `process-submission` v4, `fetch-tiktok-views` v6). Live DB: `cron` schema does not exist; no `supabase_migrations` schema; 18 public tables.

## 1. Synchronous vs asynchronous — workload inventory

| Workload | Today | Sync or async? | Evidence |
|---|---|---|---|
| View refresh (all submissions) | `update-all-views` — one HTTP invocation, sequential per-row fetch loop | **Synchronous, single request** | `supabase/functions/update-all-views/index.ts:363-436` — `for (const sub of submissions)` with `await fetch…` per row, 250 ms sleep, 8-min `RUN_TIMEOUT_MS` guard, then threshold reversal + campaign completion in the same request |
| View refresh (single clip) | `refresh-views` (admin button) | Synchronous HTTP → sibling fetch fn over HTTP → `accounting_clip refresh` | `refresh-views/index.ts:84-104` |
| Earnings calc | Inside `accounting_clip` RPC, called synchronously from approve/refresh | Synchronous, transactional (correct — money must be atomic) | `accounting-handler.ts` → RPC |
| Submission processing | `process-submission` — assertion verify, caption check, bio-link scraper read (up to 60 s), DB update, then HTTP `create-notification` | **Synchronous, long** — the creator's submit request waits for the scraper read + notification invoke | `process-submission/index.ts:228` (60 s scraper deadline), `:336` (notification invoke after update) |
| Metric fetch (on-demand) | `fetch-{tiktok,instagram,youtube}-views` | Synchronous HTTP; IG path polls async scraper endpoint up to 150 s *inside* the request | `_shared/scraper-api.ts` (`POLL_DEADLINE_MS = 150_000`); `fetch-instagram-views/index.ts` (882 lines, 45 s client abort) |
| Social verification | `verify-*-bio` | Synchronous HTTP; scraper bio read inside request | `verify-*-bio/index.ts` |
| Notifications | In-app rows; written (a) inside accounting RPC transactions, (b) via HTTP `create-notification` invokes | **Mixed** — (a) is atomic with the money write; (b) is a separate non-atomic HTTP call after the fact | `process-submission/index.ts:336`; `AdminFinalReviews.tsx:105` |
| Analytics aggregation | None server-side; client-side `useCampaignAnalytics` / `useLeaderboard` / `useStats` aggregate on read | Synchronous on read, in the browser | §4.3 of B-ARCHITECTURE-ASSESSMENT.md |
| Scheduled campaign ops | Campaign completion, threshold reversal | **Supposed to be scheduled; effectively manual/absent** | Only triggers: dead GH cron + incidental side effect of `update-all-views` (§2) |
| Payout processing | `process-payout` RPC, admin-clicked | Synchronous, transactional; the actual money movement is manual/out-of-band (§1.4 of B doc) | `accounting_process_payout` |
| Reconciliation | None — no scheduled or on-demand reconciliation job | **Does not exist** | No function, RPC, or UI performs a ledger-vs-wallet or payout-vs-external-record check; enterprise audit did it by hand |

**Nothing in the system is a queue, worker, or scheduled job.** There is no `jobs` / `job_runs` / `outbox` / `dead_letter` table, no `pg_cron` job, no Edge Function scheduled trigger (Supabase has no native cron for functions — the GH Actions workflow was the scheduler), and no webhook consumer. "Background processing" currently means "a long HTTP request that the user or the cron fires and hopes finishes."

## 2. The scheduler — what exists, and its state

### 2.1 The only scheduler is dead (or indeterminate)

- **GitHub Actions workflow** `.github/workflows/update-views-cron.yml` at HEAD: daily `0 6 * * *`, up to 3 attempts with 30 s backoff, POSTs `update-all-views` with `x-update-views-token` to **`https://htkcortbngtlkjkmgbca.supabase.co`** — the old project. If it still runs on GitHub, it refreshes views on a dead project (harmless but useless) and the live project's views never refresh. If it doesn't run, nothing refreshes them either.
- **Working tree:** the file is **deleted, uncommitted** (fix agent, mid-audit). A local deletion does not stop GitHub — the workflow runs from the default branch on github.com, whose state was **not verifiable from this workstream** (no GitHub access used). So the scheduler's true state is indeterminate: old-project cron possibly still firing, new-project cron nonexistent, local file gone.
- **In-DB scheduling: none.** Live SQL check: `select count(*) from cron.job` → `42P01: relation "cron.job" does not exist`. The `pg_cron` extension is not installed (extension list: `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` only).
- **Supabase scheduled functions: none.** No cron trigger exists for edge functions in this project.
- **Fallback trigger: a human.** `AdminDashboard.tsx:114` has a "Refresh views" button invoking `update-all-views` from the admin's browser. That is the only *certain* trigger left.

### 2.2 `complete_expired_campaigns()` — function without a caller

The RPC exists live (catalog-verified) and would complete past-`end_date` campaigns. **Zero callers** in `src/` or `supabase/functions/` (grep). The only completion path that can actually fire is the side effect at the end of `update-all-views` (`index.ts:462-482`: after the refresh loop, it queries `status=completed OR end_date <= now`, reverses sub-threshold earnings, and marks past-end campaigns completed). So campaign completion is coupled to the view-refresh job: if refresh stops, completion stops (B-BE-02 remainder, carried). There is also a trigger `trg_auto_reject_pending_on_campaign_complete` that auto-rejects pending clips when a campaign flips to completed — that part is event-driven and works, *if* the flip ever happens.

## 3. `update-all-views` — the batch job, dissected

This is the system's only batch workload, so its design deserves the detail.

**Flow** (`update-all-views/index.ts`, 498 lines):
1. Auth: cron secret (timing-safe compare) **or** admin JWT. (`:311-327`)
2. Load **all** pending/approved submissions across all platforms, no pagination, no batching, no ordering guarantee (`:334-340`).
3. Per row, sequentially: pick fetcher by platform → fetch (TikTok via TikWM free API + provider API; IG via HTTP call to `fetch-instagram-views`; YT via provider API) → on success call `accounting_clip` with `p_action="refresh"` (`:363-436`). 250 ms sleep between rows.
4. Classify each outcome (`_shared/refresh-counting.ts`): success / zero_views (counted as success) / skipped (no API key) / error. Response is 200 with warnings unless a *real* error occurred (`refreshRunFailed`).
5. Same request then does campaign-end cleanup: threshold reversals + completion (§2.2).
6. Returns `{ success, total, updated, skipped, errors, warnings, results[] }` — the **only** record of the run. Nothing persists it.

**Measured scale context:** 112 submissions live. At ~10 s per TikTok fetch (enterprise audit measured 10.2–11.2 s for successful fetches, 153.7 s for a `WORKER_RESOURCE_LIMIT` failure) and 15–90 s per IG fetch, a full run is minutes to tens of minutes — already near the 8-minute guard. The guard's behaviour on expiry is to mark remaining rows "skipped" and finish with success-if-no-real-errors — i.e. **a partial run reports success** as long as the rows it did touch didn't error. Nobody is paged; the skipped rows simply wait for tomorrow's run (if one exists).

## 4. What should use queues/workers — and what should not

Rule applied: propose a queue only where there is a concrete failure mode today, not for architectural fashion.

| Workload | Queue/worker needed? | Concrete need (evidence) |
|---|---|---|
| **View refresh (batch)** | **Yes — highest priority.** Persistent job-per-submission (or per-campaign) table + a worker that claims rows, with per-row retry, resume, and a run record. | Single 8-minute synchronous request cannot finish at scale; tail is silently skipped; no resume; no run history; one IG slow-fetch (150 s) stalls every submission behind it (head-of-line blocking in a sequential loop); a cold-start/timeout loses the whole run's progress except what was already committed row-by-row. |
| **Submission processing (`process-submission`)** | **Yes, second priority — decouple the slow steps.** Insert → return immediately; verify metrics / check bio-links / notify asynchronously. | Today the creator's submit HTTP request waits on a 60 s scraper bio read (B-CRIT-01's hang lives here — the submit path has no client timeout in `useSubmissions.ts`: grep for `timeout|AbortController` returns nothing). A scraper stall = a hung submit UI. Async processing also gives a natural retry for transient scraper failures instead of "processing_failed" terminal state. |
| **Notifications (HTTP invokes)** | **Yes, via transactional outbox — cheap version of a queue.** | `process-submission` notifies *after* the DB commit over HTTP; if that invoke fails, the clip is processed and nobody is told, with no retry and no record (see A-BG-02). Writing the notification intent into an `outbox` table inside the same transaction and having a small worker drain it fixes both the loss and the duplicate risk. |
| **Payout processing** | **No — keep synchronous.** | Money state changes must be atomic with the admin's decision; `accounting_process_payout` is already transactional. What it needs is not a queue but an external payment reference + reconciliation (B-ARCH-05). |
| **Earnings calc / approve / reject** | **No — keep synchronous.** | Same reason: atomic money writes. Async would create windows where wallet and submission disagree. |
| **Analytics aggregation** | **No queue — needs a server aggregate, not a worker.** | Replace client-side aggregation with one RPC reading `submissions` (or a materialized aggregate refreshed by the batch worker). A queue adds nothing. |
| **Campaign completion / threshold reversal** | **Fold into the batch worker, not a separate scheduler.** | These are already (accidentally) coupled to `update-all-views`; make the coupling explicit: the worker's end-of-run step, with its own run record, rather than a second cron. |
| **Email (if ever added)** | **Yes, when it exists.** | No email exists today; if notifications ever gain an email channel, sending must not block the request. Do not build it until the channel exists. |

**What a minimal queue looks like here (deliberately small):** one `background_jobs` table (`id, kind, payload, status, attempts, next_run_at, last_error, created_at, updated_at`) + one edge function worker invoked on a schedule (GH Actions against the *new* project, or pg_cron if enabled) that claims a bounded batch with `SELECT … FOR UPDATE SKIP LOCKED`. No new infrastructure (no Redis/RabbitMQ/SQS) is justified at this scale; Postgres *is* the queue. The key properties are persistence, claim-and-retry, and observability — all three are absent today.

## 5. Delivery semantics — duplicates, ordering, retries, recovery

| Concern | Current state | Evidence |
|---|---|---|
| **Duplicate event delivery** | No event bus, so no delivery duplicates *between* services. Duplicates arise from **retries of the same HTTP call**, handled unevenly (below). | — |
| **Idempotent consumers** | **Strong at the money layer, weak at the edges.** Money RPCs are idempotent by unique indexes + status guards: duplicate payout request → 409 (`payouts_one_campaign` / `payouts_one_open_global`); duplicate "paid" → `already_processed: true` (enterprise audit §6); duplicate clip processing → 409 via assertion-hash + cross-campaign dedup (`process-submission/index.ts:114-162`). **But:** `create-notification` has **no idempotency key** — a retried invoke inserts a second row. There is **no `idempotency_key` column anywhere** in the public schema (H audit §7). | H §7; `process-submission` hash checks; `create-notification/index.ts` (plain INSERT, no dedup). |
| **Out-of-order events** | Mostly a non-issue (no event stream). One real case: **`update-all-views` vs manual `refresh-views` vs `process-submission`** can all write `views`/`earnings` for the same submission concurrently; last-writer-wins on the row, with `accounting_clip`'s status guards as the only ordering protection. A stale fetch that lands after a newer one can move views *backwards* — there is no fetch-timestamp / monotonicity check on refresh (views are overwritten with whatever the fetch returned). | `accounting_clip` refresh path; no `fetched_at` comparison found in the refresh code. |
| **Retry behaviour** | **Cron (GH workflow):** 3 attempts, 30 s backoff — but against the wrong project. **Inside `update-all-views`:** no per-row retry; a failed fetch is recorded and the loop moves on. **Fetch ladder:** per-platform backoff on 429s inside fetchers; scraper async-poll retries internally up to 150 s. **`process-submission`:** no retry; failure = `processing_failed` per-clip outcome, creator must re-trigger. **Edge runtime:** no configured retries on inter-function HTTP calls (`refresh-views` → fetch fn, `update-all-views` → `fetch-instagram-views`, `process-submission` → `create-notification` are single-attempt `fetch`/`invoke`). | Workflow file; `update-all-views/index.ts:377-396` (try/catch → result=null → next row); `useSubmissions.ts` per-clip failure handling. |
| **Failed-job recovery** | **None.** No job table, so there is nothing to resume. A failed `update-all-views` run leaves: rows it touched (committed individually), rows it didn't (untouched, indistinguishable from "not yet due"), and a response body that only the invoker saw. A failed `process-submission` leaves a pending row the creator must manually reprocess. A failed notification invoke leaves no trace at all (only a `console.warn` in `AdminFinalReviews`, a `console.error` in the function log). | §3 step 6; `AdminFinalReviews.tsx:105-109`. |
| **Dead-letter handling** | **Does not exist.** No DLQ table, no poison-row quarantine, no alert. A submission whose clip URL permanently fails fetching will fail every daily run forever, counted in `errors` each time, with no escalation and no way to distinguish it from a transient failure except by reading the response `results[]` — which nobody stores. | No DLQ object in code or live catalog. |
| **Job observability** | **None.** The only record of a run is: the HTTP response (ephemeral), `console.log` JSON lines in the Supabase function logs (retention-limited, no alerting — see OBSERVABILITY.md), and GH Actions run history (if the workflow still runs). There is no run-id, no start/finish rows, no duration metric, no per-row attempt history. You cannot answer "did last night's refresh run, and which clips did it skip?" from any persisted state. | `logger.ts` (stdout only); no job tables. |
| **Concurrency control** | **Two refresh paths can overlap with no lock.** The GH cron, the admin button, and a manual `refresh-views` can run simultaneously; `accounting_clip` serialises per-row via row locks, but two full `update-all-views` runs would double-fetch every row (wasted paid quota) and could interleave threshold reversals with refreshes. No advisory lock, no "run in progress" flag. | No lock in `update-all-views/index.ts`; enterprise audit's 10-way concurrency probe only covered reads/approvals, not overlapping batch runs. |
| **Timeouts** | **Inconsistent.** `update-all-views`: 8-min guard. IG fetch: 45 s client abort / 40 s Apify timeout. Scraper async poll: 150 s deadline. `process-submission` bio read: 60 s. `fetch-tiktok-views` once took 153.7 s and returned HTTP 546 `WORKER_RESOURCE_LIMIT` (enterprise audit §6). **The creator submit path has no client-side timeout at all** (`useSubmissions.ts` has no `AbortController`/timeout) — the B-CRIT-01 hang. Edge functions have no documented platform timeout configured in repo. | Greps cited in-line. |

## 6. Failure scenarios — what happens today

| Scenario | What happens | Detectable? |
|---|---|---|
| Scraper API down during submit | Required-links check **fails open** (submission allowed with warning, by design); metric fetch falls back to paid providers; if those also fail, clip stays `processing_failed` | Creator sees it; nobody else does |
| Scraper down during nightly refresh | Every row errors or is skipped; run returns 500 (if real errors) — to a GH Actions log nobody watches, or to the admin's browser toast | No (no alerting) |
| `update-all-views` hits 8-min guard | Tail rows skipped, run reports success if no real errors | No — skipped rows are only in the ephemeral response |
| Two refresh runs overlap | Double fetching, double paid-API spend, interleaved reversals | No |
| `process-submission` succeeds but notification invoke fails | Clip processed, creator never notified | No |
| `create-notification` invoked twice (retry) | Duplicate notification rows | Only by noticing duplicates in the bell |
| Stale fetch overwrites fresh views | Views move backwards; earnings recompute down | Only by manual ledger inspection |
| Cron secret rotated / workflow disabled | Refresh silently stops; earnings freeze; campaigns never complete | No — nothing monitors freshness |
| Edge function deploy breaks `accounting_clip` | Approvals/payouts fail with generic 409; money operations halt | Only when an admin tries and fails |

## 7. Recommendations (ordered)

1. **(P0) Fix the scheduler first, before any queue.** Re-point (or replace) the daily refresh at the *new* project, give it an owner, and record every run somewhere durable — even a `job_runs` table with one row per run (`started_at, finished_at, total, updated, skipped, errors`) written by `update-all-views` itself is a 20-line change that converts "did it run?" from unanswerable to a SQL query. Add a freshness alert (see OBSERVABILITY.md): no successful run in 26 hours = page someone.
2. **(P0) Add a run lock to `update-all-views`.** A Postgres advisory lock (`pg_try_advisory_lock`) or a `job_runs` "in progress" row, so overlapping cron + manual-button runs can't double-spend fetch quota.
3. **(P1) Persistent per-submission job queue** for refresh (table + `SKIP LOCKED` claiming + per-row attempts + DLQ after N failures). This is the actual queue need; it also gives resume-after-timeout for free (unfinished rows stay `pending` in the queue).
4. **(P1) Transactional outbox for notifications.** Replace the post-commit HTTP invoke from `process-submission` with an outbox row written in the same transaction; a tiny drainer (folded into the refresh worker's loop, or its own 1-minute schedule) delivers them with dedup on `(type, related_id)` — which also fixes the duplicate-notification risk.
5. **(P1) Decouple submit from the slow path.** Return from submit after the insert; process metrics/bio-links asynchronously (same job table, `kind='process_submission'`). This is the structural fix for B-CRIT-01's hang class; the enterprise audit's timeout fix is a bandage on a synchronous design.
6. **(P2) Monotonic refresh.** Store `metrics_fetched_at` on the submission and ignore refresh results older than the stored timestamp, so a slow stale fetch can't move views backwards.
7. **(P2) Per-row retry with backoff inside the worker** (transient fetch failures retried 2–3× minutes apart; permanent failures to DLQ with the clip URL + error preserved for an admin to act on).
8. **(P2) Idempotency keys on `create-notification`** — unique index on `(user_id, type, related_id)` for the notification types the RPCs emit, so retried invokes can't double-insert. (Check first that legitimate duplicates of the same type+related_id never occur — e.g. two `submission_approved` rows for one submission should be impossible anyway.)

## 8. New bugs found (this workstream)

| ID | Sev | Title | Evidence / reproduction |
|---|---|---|---|
| **A-BG-01** | **High** | **Batch refresh has no persistence, no resume, and reports partial success.** `update-all-views` skips its tail on the 8-min guard and still returns success when no *real* error occurred; the skipped list exists only in the ephemeral HTTP response; nothing records the run. At 112 submissions the run is already minutes long; at 1,000+ it cannot complete. Combined with A-ARCH-03 (no scheduler), freshness now depends on a human clicking a button and hoping the request finishes. | `update-all-views/index.ts:363-436` (guard + skip), `:462-498` (response only); no job tables live. |
| **A-BG-02** | **High** | **Notification delivery is non-atomic and lossy, with no retry.** `process-submission` updates the submission, *then* HTTP-invokes `create-notification` once; failure means a processed clip with no notification and no record. `AdminFinalReviews` only `console.warn`s. Conversely `create-notification` has no idempotency, so a retry double-inserts. | `process-submission/index.ts:336`; `AdminFinalReviews.tsx:105-109`; `create-notification/index.ts` (plain INSERT). |
| **A-BG-03** | Medium | **Overlapping refresh runs are unguarded — double fetch spend + interleaved reversals.** Cron, admin button, and manual refresh can run concurrently with no lock or in-progress flag. | No lock in `update-all-views/index.ts`; no job table. |
| **A-BG-04** | Medium | **Stale fetches can move views backwards.** Refresh overwrites `views` with whatever the fetch returned; no `fetched_at` monotonicity check. A slow response from an earlier run landing after a newer one reduces views/earnings. | Refresh path in `update-all-views` / `refresh-views` → `accounting_clip refresh`; no timestamp comparison found. |
| **A-BG-05** | Medium | **No dead-letter handling: permanently failing clips fail silently forever.** A clip whose URL can never be fetched errors on every run with no quarantine, no escalation, and no admin-visible list. | No DLQ object in code or live catalog; per-row errors only in ephemeral response. |
| **A-BG-06** | Low | **Two refresh triggers use different auth, one of them broken by design.** GH cron uses a shared secret header; the admin button uses the admin's JWT (`p_actor` = admin vs `null` for cron). The audit trail (`admin_logs`) therefore attributes cron refreshes to nobody and manual refreshes to whoever clicked — inconsistent provenance for the same mutation. | `update-all-views/index.ts:311-327`, `:404` (`p_actor: trustedCron ? null : auth?.user.id`). |

## 9. Top 3 architectural risks (Division 10)

1. **Silent staleness (A-BG-01 + A-ARCH-03).** The only freshness mechanism is an un-owned, possibly dead cron driving a single synchronous request that silently drops its tail. When it stops, earnings freeze and campaigns never complete, and nothing detects it.
2. **The submit path is a synchronous chain of slow external calls (A-BG-02, B-CRIT-01 class).** Scraper reads (60 s), metric fetches (up to 150 s), and a notification invoke all happen inside the user's request with no client timeout. Any slow dependency hangs the core user journey.
3. **No record of background work exists.** No job table, no run history, no DLQ. Every background failure mode in §6 is undetectable after the fact — the system cannot tell you what it did, what it skipped, or what it failed at. Any queue design that doesn't start with persistence repeats the same mistake.

## 10. What was blocked / not verified

- **GitHub Actions state** (does the cron still run, against which project): not verifiable from this workstream — needs a GitHub check.
- **Actual `update-all-views` runtime**: deliberately not invoked (unscoped — would recompute real earnings). All timing claims are from code + the enterprise audit's measurements.
- **Scraper service internals** (queue depth, single-threadedness under load): taken from `_shared/scraper-api.ts` comments and prior audits; not independently probed.
- **Edge-function platform timeout**: no configured value found in repo; the 546 `WORKER_RESOURCE_LIMIT` observation is from the enterprise audit, not re-measured here.
