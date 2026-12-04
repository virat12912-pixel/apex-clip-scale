# Backend + Database QA — Amplify Clipping Site (amplifyclipping.lovable.app)

- Date: 2026-12-03 (IST), ~10:19–11:20 IST
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`, repo ~/workspace/apex-site-fix
- Scope: live API/DB tests only — the gaps the user-side audit (AUDIT-USER-SIDE.md), admin-side audit (AUDIT-ADMIN-SIDE.md) and E2E report (E2E-TEST-REPORT.md) left. Their findings are NOT repeated except where this audit re-tests them live and the verdict changed (see "Prior findings re-tested").
- Rule: audit only — no code fixed, no code/DB deployed, no real user's data modified. Test data was created and is left in place for authorized cleanup (inventory at the end).

## Version anchor — READ FIRST

- **Bundle at audit start:** `index-DBjbrHEB.js`, md5 `beca60198165a0167c4dbb3a562fc32f` — matches the task anchor.
- **Bundle at audit end:** `index-DqlwB46V.js`, md5 `ce0db237c4a73e6f7318edd383d12b3e` (1,418,646 bytes vs 1,418,390 at start). **A deploy happened mid-audit.** All findings below are API/DB-level (PostgREST + edge functions + live RPC/trigger/constraint definitions read from the DB), so they do not depend on the frontend bundle; but any UI-behavior statement read from repo code may lag the newly deployed bundle.
- **Edge functions at audit start (all ACTIVE):** v2 — create-campaign, delete-submission, admin-update-user, calculate-earnings, fetch-instagram-views, verify-youtube-bio, fetch-social-profile, create-notification, admin-change-role. v1 — all others (process-submission, request-payout, process-payout, reject-submission, review-final-submission, update-all-views, verify-tiktok-bio, verify-instagram-bio, fetch-tiktok-views, fetch-youtube-views, refresh-views). The task anchor said "verify-youtube-bio v2, all others v1" — that was already stale when this audit started (a deploy had landed before 10:19 IST).
- **Baseline counts at audit start (verified by me):** campaigns 6, submissions 23, payouts 4, social_accounts 28, final_submissions 4, final_reviews 4, profiles 26, user_roles 26, wallets 26, notifications 84, admin_logs 16, auth.users 26 — matches the task baseline.
- **Counts at audit end:** campaigns 28, submissions 53, payouts 9, social_accounts 51, final_submissions 13, final_reviews 13, profiles 41, auth.users 41, notifications 97, admin_logs 47, brand_applications 2, campaign_assignments 1. **The drift is NOT mine alone: a parallel QA audit (browser + API agents) ran on the same project for the whole window.** My own rows are all prefixed `QA-BE` and every finding below is anchored to a named row ID, not to global counts. Do not use global counts from this window as a baseline.

## The 26th user

- `qa-creator-test-20261203@example.com`, id `f253a977-3a56-47b5-9490-c6fade0d364b`, created 2026-12-03 04:48:11 UTC, role `creator`, full_name "QA Creator Test", wallet all $0.00, no social accounts / submissions / payouts of its own at check time.
- **Not a real signup: a leftover test account from the parallel browser-QA agent** (it registered via the live form during that agent's run). Flag for the authorized cleanup, not a product bug.

## Test users (mine — DO NOT delete until authorized cleanup)

All `@example.com`, created via GoTrue Admin API, email pre-confirmed. Password is a throwaway test password, not recorded here.

| Tag | Email | ID |
|---|---|---|
| QA-BE admin | qa-be-admin-be0312a@example.com | `e4e170b1-7e94-4b63-a5bc-1eb8a7af60ef` (roles: creator + admin) |
| QA-BE creator | qa-be-creator-be0312a@example.com | `8742ff9e-12ef-4bf7-a395-d46127d0fb77` (creator) |
| QA-BE creator2 | qa-be-creator2-be0312a@example.com | `f0e8dd68-e269-4a89-8696-edf41bc02ad3` (creator) |
| QA-BE brand | qa-be-brand-be0312a@example.com | `34a27400-da68-4f75-9b41-06b2f229bd31` (creator → brand → **client_admin**; see T-BE-07d) |

Profiles + wallets auto-created for all four (verified). Campaigns created by the admin user are listed per test below.

## Verdict up front

- **32 tests run: 22 PASS, 10 FAIL (bugs).**
- **Confirmed bugs: 5 HIGH, 3 MEDIUM, 2 LOW** (details in "Bugs found"). The four the parent asked about specifically:
  1. **Demographics — CONFIRMED (HIGH).** Finals with NULL demographics and/or NULL analytics screenshots insert (201) AND get admin-approved (200). Enforcement is form-only.
  2. **end_date — CONFIRMED (HIGH).** No trigger/cron auto-completes on end_date; a past-end_date campaign stays `active`; submits still process into it (with a $100 pending estimate); only the approve path refuses it. The only end_date completion path (inside `update-all-views`) never runs on this project — its GitHub cron still points at the OLD project.
  3. **Duplicate submission (H-04) — NOT a bug; HOLDS live.** Direct dup insert blocked by partial unique index (409); cross-campaign dup blocked by process-submission (409); bound-assertion replay blocked (403).
  4. **Idempotency — HOLDS live.** Double approve / reject / final-review / request-payout (sequential AND concurrent) / process-approve / process-paid / process-reject all fail safely or no-op; wallets unchanged; no double credit, no duplicate notification or admin log.
- **Prior findings now FIXED live (re-tested, do not re-file):** A2 (admin money actions now write admin_logs), A7 (auto-reject now sets `auto_rejected=true`), F24 (Ramon's wallet now shows paid $600, reconciles).
- **New reconciliation break:** harvishreddy4's wallet is over-credited by $1,006.07 (MEDIUM).

---

## Test log

### 1. Demographics enforcement

**T-BE-01A — final with BOTH screenshots NULL: insert + admin review-approve — FAIL (bug)**
- Campaign `QA-BE DEMO-A` (`8412b7f1-1fcf-418f-92b8-89ce279c05e9`, TikTok-only, $1/1,000, budget $100).
- Insert as clipper: HTTP 201, final `8fba6760-5b7b-4f75-b897-34b994a046b1`, `demographics_screenshot: null`, `account_analytics_screenshot: null`.
- `review-final-submission` as admin (verified_views 5000): HTTP 200 `{"success":true,"baseline":0,"earnings":0,"capped_to_baseline":true}`.
- Row after review: `status: approved`, `final_earnings: 0`, both screenshots still `null`.
- Expected: insert and/or review rejects a final missing required screenshots. Actual: both accept it.
- Code/DB grounding: `demographics_screenshot` and `account_analytics_screenshot` are NULLABLE with no CHECK; live `accounting_review_final` (read from `pg_get_functiondef`) never references either column; `guard_final_submission_insert` only blocks approved/paid status, non-zero earnings, verified_views, `client_payment_received`; the requirement exists only in `FinalSubmissionForm.tsx:216` (client toast) and as display-only in `AdminFinalReviews.tsx` (no gate in `handleApprove` — only verified views required).

**T-BE-01B — demographics SET, analytics NULL — FAIL (bug)**
- Campaign `QA-BE DEMO-B` (`f973eca4-3225-4ab3-b0c0-b329f3c97e22`). Final `9b07f6d6-aa99-4f5e-a3a8-b81eade0b0f0`: insert 201, review-approve 200, status approved, analytics still `null`.

**T-BE-01C — demographics NULL, analytics SET — FAIL (bug)**
- Campaign `QA-BE DEMO-C` (`b09a529d-a003-48e4-a396-5f09d937d0e9`). Final `1c16840f-cef6-44f3-8538-82d7658b3fe3`: insert 201, review-approve 200, status approved, demographics still `null`.
- Together 01A–C prove each screenshot is independently unchecked at both insert and review. A creator can submit — and an admin can approve — a final with zero verification artifacts, and the payout then flows on views alone.

### 2. Campaign end_date

**T-BE-03 — campaign with end_date in the past auto-completes — FAIL (bug)**
- Campaign `QA-BE ENDDATE` (`6f48f343-346e-4972-815d-a2af65692f51`, created with 30-day duration). Admin set `end_date` to `2026-12-01T00:00:00+00:00` via PostgREST (200). Re-read 30 s later: `status: active`, `end_date: 2026-12-01T00:00:00+00:00`. Still active at end of audit.
- DB grounding: no trigger on `campaigns` references `end_date` (only `trg_auto_reject_pending_on_campaign_complete`, which fires on the status transition to `completed`); `cron.job` does not exist (no pg_cron schema); no function named `*end_date*`/`*expir*` exists; `.github/workflows/update-views-cron.yml` (the only scheduler in the repo) POSTs to the **OLD** project `https://htkcortbngtlkjkmgbca.supabase.co/functions/v1/update-all-views` — so the new project has no scheduled run at all. The only end_date completion code lives inside `update-all-views` (marks `active`→`completed` when `end_date` passed), which therefore never executes on this project unless an admin taps it manually.

**T-BE-03b — submit/process a clip into the expired campaign — FAIL (bug)**
- Pending row `c73bb3e6-761e-4084-994d-429a9fecf05f` (TikTok @zachking video `7710636682755738893`, 5,300,000 views, on ENDDATE). `fetch-tiktok-views` 200, `process-submission` 200: `{"success":true,"views":5300000,"earnings":"100.00"}` — the clip earned a $100.00 pending estimate (capped at the $100 remaining budget) in a campaign that ended 2026-12-01.
- `process-submission` checks `campaign.status === "active"` only; it never checks `end_date`.

**T-BE-03c — approve a clip in the expired campaign — PASS**
- `calculate-earnings` as admin on the same row: HTTP 409 `{"error":"Campaign is closed or paused; pending clips cannot be approved"}`. Live `accounting_clip` checks `c.end_date <= now()` in the approve branch. So end_date IS enforced at approve, but NOT at submit — the asymmetry strands creators with pending estimates that can never pay out, and the clip then sits pending until someone completes the campaign manually.

**T-BE-03d / A7 — auto-reject on completion sets `auto_rejected` — PASS (A7 fixed live)**
- Set ENDDATE to `completed` (200). The pending clip auto-rejected: `status: rejected`, `earnings: 0`, `rejection_reason: "Campaign ended before review"`, **`auto_rejected: true`**. The live trigger function `auto_reject_pending_on_campaign_complete` (read from the DB) now sets the flag — the admin audit's A7 and the E2E's re-confirmation are both stale; the fix landed after them.

### 3. Duplicate submission (H-04)

Setup: TikTok @zachking linked to the QA-BE creator (social row `317190e2-736e-42e4-a376-ba522c6fe4c6`) and admin-verified; video A = `https://www.tiktok.com/@zachking/video/7714348533188463902` (3,700,000 views at fetch time). Campaigns `QA-BE IDEM` (`4f3f0c95-8df1-48ce-a3ee-885d5e2fa4b9`, $10/1,000, max $10/post, budget $100) and `QA-BE IDEM2` (`0f293663-0a9f-44b0-ad8e-4df5d7bdff7d`, same rules).

**T-BE-04a — direct duplicate insert, same clip + creator + campaign — PASS**
- Second `POST /submissions` with identical `campaign_id`/`creator_id`/`clip_url`: HTTP 409 `{"code":"23505","message":"duplicate key value violates unique constraint \"submissions_one_active_clip_per_creator\""}`. Enforced by partial unique index `(campaign_id, creator_id, clip_url) WHERE status <> 'rejected'`.

**T-BE-04base — first process of clip A on IDEM — PASS**
- Row `6c554c68-6328-45c1-a92f-2b653bcbc50f`, `process-submission` 200, views 3,700,000, earnings `$10.00` (capped).

**T-BE-04b1 — same clip inserted in a DIFFERENT campaign — PASS (by design)**
- Row `d546f791-52b6-408d-a7c6-73a67b0349b0` on IDEM2: insert 201. The DB index is per-campaign, so the DB allows it; the app layer must catch it at process (see 04b).

**T-BE-04c — replay S1's submission-bound assertion against S2 — PASS**
- `process-submission` with S1's assertion for S2: HTTP 403 `{"error":"Metrics could not be verified. Please fetch the clip details again."}`. Bound assertions do not transfer across submissions.

**T-BE-04b — process the same clip on the second campaign with a FRESH assertion — PASS**
- Fresh fetch bound to S2, then `process-submission`: HTTP 409 `{"error":"This clip has already been processed"}`. S2 stayed `pending`, views 0, earnings 0. H-04 holds live on all three layers (index, cross-campaign check, assertion binding/hash).
- Note for the browser QA's duplicate-submit finding: the raw Postgres constraint name IS what the API returns on 04a (`duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"`); the UI surfaces it verbatim. Same class as F10.

### 4. Idempotency / double-click

All on IDEM/IDEM2 ($10/post caps). Wallet snapshots are the QA-BE creator's wallet.

**T-BE-04d — approve clip B ($10) — PASS.** Clip `e2d90f6d-7605-4121-850f-f545df6c42d9` (217,600 views): approve 200 `{"success":true,"earnings":10}`, wallet pending $0.00 → $10.00.

**T-BE-05a — calculate-earnings approve TWICE on same clip — PASS.** Second call: HTTP 409 `{"error":"Only pending clips can be approved"}`, wallet unchanged ($10.00 pending).

**T-BE-05b — reject-submission TWICE on same clip — PASS.** Clip `2b274389-d16e-4ed3-a35f-b5c9eb9a037c` (5,300,000 views, processed $10.00): reject #1 200; reject #2 HTTP 409 `{"error":"Clip already reviewed"}`.

**T-BE-05c — review-final-submission approve TWICE (IDEM and IDEM2) — PASS.** Finals `9dc3aaed-74b1-4d68-b59d-b68d26d4a4ba` (IDEM) and `1a1e35e0-c9b3-4465-8f3e-c5c62a6e3590` (IDEM2): approve #1 200 `{"success":true,"baseline":10,"earnings":10,"capped_to_baseline":true}` each; approve #2 HTTP 409 `{"error":"Analytics already reviewed"}` each.

**T-BE-05d — request-payout TWICE sequentially, same campaign + amount — PASS.** IDEM $10: #1 200, payout `7d80b301-26a5-4e5a-b271-2a3ad546ede4` status pending, wallet pending $10.00 / locked $10.00. #2 HTTP 409 `{"error":"A payout already exists for this campaign or overlaps an active global request"}`, wallet unchanged. Backstop is both the RPC check and the `payouts_one_campaign` unique index.

**T-BE-05e — request-payout TWICE concurrently, same campaign + amount — PASS.** IDEM2 $10, two threads: exactly one 200 (payout `2679b74c-5498-4d7b-bbaf-ed0575475f4d`), one 409 (same message). One payout row exists for IDEM2; wallet locked $20.00 total (both campaigns), no double-lock.

**T-BE-05f — process-payout approve TWICE — PASS.** Payout `7d80b301…`: #1 200 `{"status":"approved"}`; #2 HTTP 409 `{"error":"Payout has already been processed or is not in the required status"}`, wallet unchanged.

**T-BE-05g — process-payout paid TWICE — PASS.** #1 200 `{"status":"paid"}`; wallet pending $0 / locked $10 / paid $10. #2 HTTP 200 `{"status":"paid","success":true,"already_processed":true}`, wallet identical, no second `payout_paid` notification and no second admin log (the RPC early-returns before the inserts — verified in the live function body and in the notification/admin-log tallies).

**T-BE-05h — process-payout reject TWICE — PASS.** Payout `2679b74c…` (IDEM2, pending $10): #1 200 `{"status":"rejected"}`; wallet locked $10.00 → $0.00, paid stays $10.00; side effects verified: approved clip `e2d90f6d…` → `rejected`, $0.00; final `1a1e35e0…` → `rejected`, `final_earnings: 0`; `campaign_disqualifications` row created (creator disqualified from IDEM2). #2 200 `{"status":"rejected","already_processed":true}`, wallet unchanged.

**T-BE-05i — re-request a payout after rejection — FAIL (dead end, LOW/MEDIUM)**
- `request-payout` IDEM2 $10 after the rejection: HTTP 409 `{"error":"A payout already exists for this campaign or overlaps an active global request"}`. Cause: `payouts_one_campaign` is `UNIQUE (user_id, campaign_id) WHERE status IN ('pending','approved','paid','rejected')` — `rejected` is included, so one rejected payout permanently blocks any future payout request for that user+campaign. Consistent with the disqualification design (earnings are zeroed anyway), but there is no reversal/recourse path: a mistaken admin reject ends the creator's campaign permanently.

### 5. update-all-views

**T-BE-06a — creator gate — PASS.** As creator and creator2: HTTP 403 `{"success":false,"error":"Forbidden"}` (no side effects; the role check precedes all work).

**T-BE-06b — admin invocation on a disposable campaign — NOT RUN (blocked on safety grounds; the design makes scoping impossible)**
- The function takes no campaign parameter: it refreshes **every** `pending`/`approved` submission (currently 18 real ones: 12 pending + 6 approved) and runs the ended-campaign cleanup over **every** completed or end_date-passed campaign. It cannot be scoped to one test campaign, so "invoke it on a disposable campaign" would have been a global run.
- Quantified blast radius from the live DB before deciding: campaign **"Hh"** (paused, `end_date` 2026-10-02, `min_payout_views` 10,000) has approved submissions below threshold with **$102.23** at risk of `threshold` reversal by the cleanup loop (it selects campaigns with `status = completed OR end_date <= now()` and reverses approved clips with views < min_payout_views and earnings > 0). Clip Gen's approved clip is above threshold ($0 at risk); Wrizz's is $0 at risk. A global run would also re-fetch views for all 18 live pending/approved submissions (changing real rows) and complete any active campaign whose end_date passed.
- Invocation paths found: (1) AdminDashboard "Refresh Views" button (`AdminDashboard.tsx:114`, invokes with no body, no confirmation, toast says "All submission views have been updated"); (2) the GitHub cron `.github/workflows/update-views-cron.yml` (`0 6 * * *`) — which POSTs to the **OLD** project `htkcortbngtlkjkmgbca.supabase.co`, so the new project gets no scheduled run; (3) direct admin API call. No pg_cron job exists in the DB. The accounting guard is respected by the function (it routes refreshes/reversals through `accounting_clip` with `p_actor` null for cron / admin id for manual runs), and the end_date completion + threshold reversal code is present and correct in the repo — it simply never executes on this project.
- Verdict: FAIL by design — unscoped global run + dead scheduler. Any future invocation needs a campaign filter (or a dry-run) before it is safe to run in production; and the cron URL must be repointed to `ycvgjzbfsatzymqxbdpr` or end_date completion stays dead (see T-BE-03).

### 6. Brand + client flows

**T-BE-07a — brand application submit, twice by the same user — FAIL (no dedup, LOW)**
- `POST /brand_applications` as the brand user: #1 201 `bfc7d2b6-9896-49b4-a7e7-fff0b98d7089` ("QA-BE Brand Co"); #2 201 `43627c45-1872-46c4-889e-2b192ad545d5` ("QA-BE Brand Co 2"). No unique constraint on `user_id` (only `PRIMARY KEY (id)` + status CHECK) and no app-level check — a user can file unlimited pending applications. (The UI's `useMyBrandApplication` presumably shows the first; the admin queue shows both.)

**T-BE-07b — admin approves application → brand role — PASS**
- Admin `PATCH /brand_applications` status → `approved` (200), then `admin-change-role` `{user_id, new_role:"brand"}`: 200 `{"success":true,"old_role":"creator","new_role":"brand"}`. The approve path works exactly as `useBrandApplications.ts` implements it.

**T-BE-07c/d — approved brand user on the /client routes — FAIL (disconnected flow, HIGH)**
- As-approved, the brand user holds only the `brand` role. `/client*` routes are guarded by `ProtectedRoute allowedRoles={CLIENT_ROLES}` where `CLIENT_ROLES = [client_admin, client_manager, client_viewer]` — **`brand` is not in the list**. `ProtectedRoute` checks the single primary `role` from `useAuth`, which is `pickPrimaryRole(all roles)`; `ROLE_PRIORITY` ranks `brand` ABOVE all client roles, so even holding a client role as well, a brand user's primary role stays `brand` and `/client` bounces to `/dashboard`.
- `isBrandRole` (roles.ts) has **zero callers** anywhere in `src/`; the sidebar shows client links only when `isClient` (client roles), so a `brand` user sees the plain creator nav (`/dashboard` home). The `brand` role unlocks no route, no nav section, and no data access beyond a normal creator.
- What DOES work, after manual repair: `admin-change-role` **replaces** the role rather than adding (old_role `brand` → new_role `client_admin`; roles list afterwards is `["client_admin"]` only), and an admin `POST /campaign_assignments` (201, id `96807170-7dc3-4497-b287-cd277e5327cd`, campaign `QA-BE DEMO-A` → brand user) then lets that user read their assignments (200, `[{campaign_id: 8412b7f1…}]`), the assigned campaign (200), and its submissions (200, `[]` — DEMO-A has none) via the exact queries `useMyAssignedCampaigns` runs. So the client data layer is real and works (ClientDashboard/ClientSubmissions read `campaign_assignments` → campaigns → submissions; empty state "No campaigns assigned" is honest), but the brand-approval flow never delivers a user into it: approval grants a dead-end role, and reaching /client requires a separate manual role swap that discards the brand role. Also note `create-campaign` as a brand user was not re-tested here (A18 already proved brands cannot create campaigns).

### 7. Notifications

Live tally for the QA-BE creator after all tests (notifications table): `submission_pending` ×4, `payout_approve` ×1, `payout_paid` ×1, `payout_reject` ×1. **Zero** `submission_approved`, `submission_rejected`, `final_submission_approved`, `final_submission_rejected`, `payout_requested`, campaign-complete notifications.

| Event | Creates a notification? | Evidence |
|---|---|---|
| Clip submitted (process-submission) | YES — `submission_pending` | process-submission invokes create-notification; 4 observed (S1, SB, SC, ENDDATE clip) |
| Clip approved (calculate-earnings) | **NO** | T-BE-08a FAIL: notifications before/after approve identical (`submission_pending` ×2). Live `accounting_clip` has no notification insert. `create-notification` supports `submission_approved` but **nothing in `src/` or `supabase/functions/` ever invokes it** for clips. |
| Clip rejected (reject-submission) | **NO** | T-BE-08b FAIL: before/after identical. Same cause as approve. |
| Final review approve/reject via API | **NO** | T-BE-08c FAIL (both campaigns): before/after identical. The ONLY sender is `AdminFinalReviews.tsx:105` (`notifyClipper`, browser-only, best-effort with a toast warning on failure). Any API/automated review notifies nobody. |
| Payout requested | **NO** | `accounting_request_payout` has no notification insert; `useRequestPayout` (`useWallet.ts`) never calls create-notification. The `payout_requested` type is supported by create-notification but unreachable. |
| Payout approved / paid | YES — `payout_approve` / `payout_paid` | T-BE-08d PASS: exactly one each; second `paid` call created no duplicate. Inserted directly by live `accounting_process_payout`. |
| Payout rejected | YES — but as type **`payout_reject`** | RPC inserts `'payout_' || p_action` → `payout_reject`. The Bell (`NotificationBell.tsx`) has a case for `payout_rejected` (never written by the RPC) and NO case for `payout_reject` (falls through to the default 📢 icon). `create-notification` also validates `payout_rejected`, not `payout_reject`. Cosmetic type mismatch (LOW). |
| Campaign completed / auto-reject | **NO** | No `campaign_*` notification type exists anywhere; the auto-reject trigger only updates the submission row (no notification insert). Creators of auto-rejected clips are never told. |
| Final review via the admin UI | YES (browser only) | `AdminFinalReviews.tsx` only — see above. |

### 8. Wallet reconciliation (all users)

Invariant checked: `pending + locked + paid` == Σ per-campaign accepted earnings, where accepted = `final_earnings` if a final is `approved`/`paid`, else 0 if the final is `rejected`, else Σ approved/paid clip earnings. (Same definition as `campaign_accepted_spend`.)

- **39 wallets checked. 38 reconcile. 1 does not:**
  - **harvishreddy4@gmail.com** (`6c17f717-64f3-400b-9427-5f76ddb33c82`): wallet pending **$1,506.07** (locked $0, paid $0) vs accepted **$500.00** — **over-credited by $1,006.07**. Detail: Wrizz campaign only — approved clips $0.00 (2,646 views) + $500.00 (678,242 views); no final submission, no payouts ever. Two same-video clips exist (678,242 views approved $500 in Wrizz; 678,279 views rejected $0 in She Viral; a second 678,242-view clip in Wrizz rejected $0). Wrizz rate is $1.00/1,000, so neither rejected clip's views explain $1,006.07 at current rates — the excess is historical (Oct 2026, pre-atomic-accounting), most plausibly a double-credit or an unreversed rejection from the old sequential-write era. It cannot be paid out as-is (any payout requires an approved final, and none exists), so the $1,506.07 sits as a misleading pending balance on the Earnings page. MEDIUM.
- **Reconcile exactly:** heythorfin ($4,037.40 = locked $2,620.73 + paid $1,416.67), johanlibert107 ($750 paid), **ramonnn5788@gmail.com ($600 paid = $600 accepted — F24 is FIXED; the wallet backfill landed since the user-side audit)**, qa-edge-creator ($236), qa-sec-a ($50), QA-BE creator ($10 paid after the IDEM payout; IDEM2 disqualified to $0 — reconciles after the reject test).
- **Hh spent vs budget:** stored `spent_budget` **$2,620.73** vs `total_budget` **$1,000.00** — still 2.6x overspent (A3's $3,019.52 figure has itself changed since the admin audit; the stored value was recomputed to $2,620.73, which now equals `campaign_accepted_spend`, i.e. the approved final of $2,620.73). Historical, pre-atomic data — the current `accounting_clip` caps correctly (verified in A8 and here via the $10 caps).
- **Stored `spent_budget` is stale on 3 of 6 real campaigns** vs live `campaign_accepted_spend` (the helper the RPCs actually use): She Viral stored $642.51 vs accepted $750.00 (under $107.49); cs2 stored $500.00 vs accepted $1,416.67 (under $916.67 — stored value is the old budget cap, never updated when the $1,416.67 final was approved/paid); Clip Gen stored $701.91 vs accepted $600.00 (over $101.91 = the $100 approved clip + the $1.91 pending clip double-counted alongside the $600 final). Hh ($2,620.73), Wrizz ($500), Eclipse ($0) match. Impact is display-only for money gating — live `accounting_clip` reads spend through `campaign_accepted_spend`, not the stored column — but the Admin Dashboard / campaign list shows wrong spent/budget figures for half the real campaigns. MEDIUM (display), LOW for gating.

### 9. RLS / constraints

**T-BE-10a — creator UPDATE another creator's profile — PASS.** `PATCH /profiles?id=eq.<creator2>` as creator: HTTP 200, 0 rows. Policy `Users can update own profile` (`auth.uid() = id`) holds.

**T-BE-10b — creator INSERT a payout row directly — PASS (blocked).** HTTP 400 `{"code":"P0001","message":"Payout accounting must use transactional RPC"}` — blocked by the `accounting_payout_guard` trigger, not by RLS (there is no INSERT policy on `payouts` at all, which alone would deny it; the trigger fires first with the clearer error). Either way, no row is created.

**T-BE-10c — creator UPDATE a campaign row (raise budget) — PASS.** `PATCH /campaigns?id=eq.<QA-BE DEMO-A>` as creator: HTTP 200, 0 rows (RLS; confirmed on a live QA campaign, matching E2E step 24).

**T-BE-10d — duplicate social account with different casing — FAIL (bug, MEDIUM — F11 at the DB level).** As the creator: `POST /social_accounts` tiktok `QA-BE-CaseTest` → 201 (row `?`, see inventory); tiktok `qa-be-casetest` → **201** as well. The unique constraint `social_accounts_user_id_platform_username_key` compares raw strings, so casing variants are distinct rows for the same account. No normalization trigger exists. (User-side audit F11 found the same with `@`/whitespace; this proves casing too.)

**T-BE-10e — duplicate final submission per campaign+user — PASS.** Second insert, same campaign+user: HTTP 409 `{"code":"23505","message":"duplicate key value violates unique constraint \"final_submissions_campaign_id_user_id_key\""}`. DB-enforced via `UNIQUE (campaign_id, user_id)`.

**Other constraint gaps noted (from the live constraint/index inventory, not all live-fired):**
- `submissions` has NO unique constraint on `(creator_id, clip_url)` across campaigns — cross-campaign dedup rests entirely on `process-submission`'s app-level check (which held in T-BE-04b). A future direct-insert path or a second submit path would bypass it.
- `social_accounts.user_id` has NO foreign key (only PK + uniques) — an orphan row would not be cascade-deleted with the user (the E2E cleanup had to delete social rows explicitly by SQL for exactly this reason).
- `brand_applications` has no unique on `user_id` (see T-BE-07a).
- `campaign_accepted_spend` only counts creators who have submissions in the campaign — a creator with a final but no submissions is invisible to spend (edge case, no live instance).

### 10. Error handling / rollback

**T-BE-11a — calculate-earnings, invalid (random UUID) submission id — PASS.** HTTP 409 `{"error":"Submission not found"}` (safe allow-list message from `accounting-handler`). Creator wallet identical before/after.

**T-BE-11b — calculate-earnings, malformed UUID — PASS.** HTTP 400 `{"error":"Invalid request fields"}` (Zod).

**T-BE-11c — request-payout, invalid (random UUID) campaign id — PASS.** HTTP 409 `{"error":"Final analytics approval required before payout"}`. No payout row created (creator payouts list still `[]`).

**T-BE-11d — process-payout, invalid payout id — PASS.** HTTP 409 `{"error":"Payout not found"}`.

**T-BE-11e — process-payout, malformed UUID — PASS.** HTTP 400 `{"error":"Invalid request fields"}`.

Atomicity: the double-call tests in §4 are the live atomicity proof — every failing second call left wallet, submissions, finals, payouts, notifications and admin_logs exactly as the first call left them (verified by before/after snapshots in each test). The RPCs are single transactions (`SECURITY DEFINER`, `FOR UPDATE` row locks; the concurrent double request-payout in T-BE-05e resolved to exactly one winner). Note the A5 observation is partly stale: the handler now returns safe SPECIFIC messages for known RPC errors (allow-list in `_shared/accounting-handler.ts`), e.g. "Campaign is closed or paused…" and "Only pending clips can be approved" — the generic "Accounting operation failed" only appears for unlisted errors.

---

## Bugs found

| # | Severity | Title | Evidence |
|---|---|---|---|
| B-BE-01 | **HIGH** | **Demographics/analytics screenshots not enforced anywhere server-side** — final submits and approves with both NULL | T-BE-01A/B/C: finals `8fba6760…`, `9b07f6d6…`, `1c16840f…` inserted 201 + review-approved 200; columns nullable, no CHECK, no mention in `accounting_review_final` or `guard_final_submission_insert`; form-only requirement |
| B-BE-02 | **HIGH** | **Campaign `end_date` never completes a campaign; expired campaigns keep accepting submits** | T-BE-03/03b: campaign `6f48f343…` stayed `active` with past end_date; clip processed into it for a $100 estimate. No trigger, no pg_cron, GitHub cron points at the old project, only completion path is inside `update-all-views` which never runs here |
| B-BE-03 | **HIGH** | **Brand approval grants a dead-end role; brand → client flow is disconnected** | T-BE-07c/d: `brand` ∉ CLIENT_ROLES; ProtectedRoute checks primary role; `brand` outranks client roles in priority; `isBrandRole` has zero callers; reaching /client needs a manual role swap that discards `brand` |
| B-BE-04 | **HIGH** | **`update-all-views` is unscoped and its scheduler is dead** — any run is global; would reverse $102.23 of real Hh earnings | T-BE-06b: no campaign parameter; Hh at-risk $102.23 quantified; cron URL = old project `htkcortbngtlkjkmgbca`; no pg_cron; only trigger is the AdminDashboard button |
| B-BE-05 | **MEDIUM** | **No notification on clip approve / clip reject / API final review / campaign completion** | T-BE-08a/b/c: notification tallies identical before/after each action; only `submission_pending`, `payout_*` are server-sent; `submission_approved`/`final_submission_*` senders don't exist server-side |
| B-BE-06 | **MEDIUM** | **harvishreddy4 wallet over-credited by $1,006.07** ($1,506.07 pending vs $500 accepted) | T-BE-09: user `6c17f717…`, Wrizz only, no final, no payouts; historical pre-atomic over-credit |
| B-BE-07 | **MEDIUM** | **Stored `spent_budget` stale on 3 of 6 real campaigns** (She Viral −$107.49, cs2 −$916.67, Clip Gen +$101.91 vs `campaign_accepted_spend`) | T-BE-09: display wrong; gating unaffected (RPCs recompute via helper) |
| B-BE-08 | **MEDIUM** | **Social-account usernames not normalized: casing variants create duplicate rows** | T-BE-10d: `QA-BE-CaseTest` + `qa-be-casetest` both 201 for the same creator/platform |
| B-BE-09 | **LOW** | **Duplicate brand applications allowed (no dedup per user)** | T-BE-07a: two pending applications `bfc7d2b6…`, `43627c45…` for one user |
| B-BE-10 | **LOW** | **Notification type mismatch: RPC writes `payout_reject`, UI expects `payout_rejected`** | §7: Bell has no `payout_reject` case (default icon); `create-notification` validates `payout_rejected` |
| B-BE-11 | **LOW/MEDIUM** | **A rejected campaign payout can never be re-requested** (unique index includes `rejected`) | T-BE-05i: re-request after reject → 409; no reversal path |

## Prior findings re-tested (verdict changed — do not re-file)

- **A2 FIXED:** live `accounting_clip`, `accounting_review_final` and `accounting_process_payout` now insert into `admin_logs`. Test admin's log tally: `approve_submission` ×2, `reject_submission` ×1, `review_final_approve` ×5, `process_payout_approve` ×1, `process_payout_paid` ×1, `process_payout_reject` ×1, `change_role` ×2. (Request-payout still logs nothing — it is a user action, not an admin one. Admin `delete-submission` logging not live-tested.)
- **A7 FIXED:** `auto_reject_pending_on_campaign_complete` now sets `auto_rejected = true` (verified live in T-BE-03d).
- **F24 FIXED:** Ramon (`ramonnn5788@gmail.com`) wallet now `paid_balance $600.00`, reconciling exactly with his $600 paid payout / $600 final.
- **A5 PARTLY STALE:** the accounting handler now returns safe specific messages for known errors (e.g. "Campaign is closed or paused…", "Only pending clips can be approved"); generic "Accounting operation failed" is now only the fallback.
- **A3 UPDATED:** Hh spent is now $2,620.73 (was $3,019.52 at the admin audit) — still 2.6x the $1,000 budget, historical.
- **H-04 / idempotency (E2E "not exercised"):** now exercised live — both hold (see §3–§4).

## Not tested / limitations

- `update-all-views` as admin: deliberately not invoked (see T-BE-06b). Its per-submission refresh behavior on live TikTok/Instagram URLs and its threshold-reversal path were verified from code + DB only.
- Live browser UI: no browser control in this environment. Route-guard and form-gate statements (ProtectedRoute, FinalSubmissionForm, AdminFinalReviews) are from repo code, which may lag the bundle deployed mid-audit (`index-DqlwB46V.js`).
- `delete-submission` as admin (incl. its admin-log write): not live-tested. Last-admin guard: not live-tested. `refresh-views` on a real clip: not live-tested (covered by prior audits' gate checks).
- `fetch-youtube-views` positive path: no verified YouTube account for the test creator (same blocker as F7).
- Global (non-campaign) payout flow end-to-end: not run (campaign payouts cover the same RPC paths; global path differs only in the eligibility branch).
- The parallel QA agents' rows are not mine and were not touched; global counts in this window are contaminated by their activity — all findings above are row-anchored.

## Test data inventory (for authorized cleanup — DO NOT delete yet)

Users: `e4e170b1-7e94-4b63-a5bc-1eb8a7af60ef` (admin), `8742ff9e-12ef-4bf7-a395-d46127d0fb77` (creator), `f0e8dd68-e269-4a89-8696-edf41bc02ad3` (creator2), `34a27400-da68-4f75-9b41-06b2f229bd31` (brand→client_admin).
Campaigns (all `QA-BE *`, created_by the test admin): IDEM `4f3f0c95-8df1-48ce-a3ee-885d5e2fa4b9`, IDEM2 `0f293663-0a9f-44b0-ad8e-4df5d7bdff7d`, DEMO-A `8412b7f1-1fcf-418f-92b8-89ce279c05e9`, DEMO-B `f973eca4-3225-4ab3-b0c0-b329f3c97e22`, DEMO-C `b09a529d-a003-48e4-a396-5f09d937d0e9`, ENDDATE `6f48f343-346e-4972-815d-a2af65692f51` (now `completed`).
Submissions (creator): S1 `6c554c68-6328-45c1-a92f-2b653bcbc50f` (IDEM, approved→paid via payout), S2 `d546f791-52b6-408d-a7c6-73a67b0349b0` (IDEM2, pending zeroed, dup-rejected), SB `e2d90f6d-7605-4121-850f-f545df6c42d9` (IDEM2, approved→rejected by payout reject), SC `2b274389-d16e-4ed3-a35f-b5c9eb9a037c` (IDEM2, rejected), ENDDATE clip `c73bb3e6-761e-4084-994d-429a9fecf05f` (auto-rejected).
Final submissions: DEMO-A `8fba6760-5b7b-4f75-b897-34b994a046b1`, DEMO-B `9b07f6d6-aa99-4f5e-a3a8-b81eade0b0f0`, DEMO-C `1c16840f-cef6-44f3-8538-82d7658b3fe3` (all approved $0), IDEM `9dc3aaed-74b1-4d68-b59d-b68d26d4a4ba` (paid $10), IDEM2 `1a1e35e0-c9b3-4465-8f3e-c5c62a6e3590` (rejected $0). Final reviews: 5 (one per final above).
Payouts: IDEM `7d80b301-26a5-4e5a-b271-2a3ad546ede4` ($10, paid), IDEM2 `2679b74c-5498-4d7b-bbaf-ed0575475f4d` ($10, rejected; creator disqualified from IDEM2).
Social accounts (creator): TikTok `zachking` `317190e2-736e-42e4-a376-ba522c6fe4c6` (verified), TikTok `QA-BE-CaseTest` `09453b27-f03a-425b-888e-51c88c7e97cf` + `qa-be-casetest` `cb880962-b7ae-4e84-a28c-ed80d9cce5fe` (casing pair).
Brand applications: `bfc7d2b6-9896-49b4-a7e7-fff0b98d7089` (approved), `43627c45-1872-46c4-889e-2b192ad545d5` (pending).
Campaign assignment: `96807170-7dc3-4497-b287-cd277e5327cd` (DEMO-A → brand user).
Notifications created for the test creator: `submission_pending` ×4, `payout_approve` ×1, `payout_paid` ×1, `payout_reject` ×1. Admin logs created for the test admin: 13 (see §"Prior findings re-tested" tally).
Note: deleting the test users via the Admin API will cascade profiles/wallets/roles/notifications/admin_logs; campaigns + submissions + finals + payouts + social rows + brand applications + the assignment need explicit deletion (social rows have no FK cascade; payouts/finals cascade off campaign delete per FKs — verify at cleanup time). The parallel agents' `QA-EDGE`/`QA-SEC`/`qa-creator-test` rows are NOT mine and are NOT in this inventory.
