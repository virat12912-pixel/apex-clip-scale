# B — Architecture Assessment (Division 1: Product Intelligence & Dependency Map)

- **Date:** 2026-12-03 (IST, ~11:56–12:35 IST / 06:26–07:05 UTC)
- **Target:** live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr` ("7508338005@aA", ap-northeast-1)
- **Repo:** ~/workspace/apex-site-fix — **READ-ONLY for this audit. All code findings anchored to `git archive HEAD` (commit `3ce059f`), never the dirty working tree.** A parallel fix agent is actively editing the working tree (36 files changed at audit time); where the live bundle contains code absent from HEAD, that is flagged explicitly as a live-vs-HEAD divergence, not treated as HEAD code.
- **Prior audits read first, not redone:** `QA-AUDIT-REPORT.md`, `QA-CODE-INVENTORY.md`, `enterprise-qa/ENTERPRISE-QA-REPORT.md` (+ B/H). Enterprise verdict carried: NOT READY, 4.6/10.

## 0. Version anchors

| Anchor | Start | End | Change during this audit |
|---|---|---|---|
| git HEAD | `3ce059f` | `3ce059f` (unchanged) | none |
| Live bundle | `index-BaEeOZYw.js`, 1,428,138 bytes, md5 `f43608d7…` | same, unchanged | none during *this* audit — but it differs from the enterprise audit's `index-DqlwB46V.js`, so a fix deploy landed between audits |
| Edge functions (Management API) | all ACTIVE | all ACTIVE | **Redeployed 2026-12-03 06:13:48–06:14:20 UTC, mid-audit** (during this workstream): most v2→v3; `fetch-tiktok-views` v6, `process-submission` v4, `review-final-submission` v4, `verify-youtube-bio` v5, `fetch-instagram-views` v4, `fetch-youtube-views` v4. Enterprise audit baseline was v2/v3/v5. Findings about edge-function behaviour are therefore anchored to "post-06:14 UTC redeploy" unless stated as code-read from HEAD. |
| Live project | `ACTIVE_HEALTHY`, Postgres 17.12, created 2026-12-02 | same | — |
| Working tree | dirty (fix agent active) | dirty | `src/lib/campaignImage.ts` + `src/components/campaigns/CampaignImage.tsx` exist in the tree but **not in HEAD** — and the live bundle already contains their compiled output (see A-ARCH-01). |

**Consequence of the anchors:** the live site cannot currently be reproduced from HEAD. Any finding below marked "live bundle" may not exist in the repo at HEAD, and any finding marked "HEAD code" may already be fixed live. This is itself the top architectural finding (A-ARCH-01).

## 1. System inventory (HEAD, verified live where noted)

### 1.1 Topology — one project, three external dependencies, no staging

```
Browser (Lovable-hosted SPA, React + Vite, single bundle)
  │ ① PostgREST / Auth / Storage / Realtime — hardcoded to ycvgjzbfsatzymqxbdpr
  │    (src/integrations/supabase/client.ts:14-15 — URL + publishable key
  │     hardcoded, Lovable env vars deliberately ignored)
  ├─▶ Supabase project ycvgjzbfsatzymqxbdpr (ap-northeast-1, Postgres 17)
  │     18 public tables · 28 public RPCs · ~34 triggers · 20 edge functions
  │     Auth (GoTrue) · Storage buckets: avatars, campaign-images, final-submissions
  │     Realtime channels (notifications, submissions, final_submissions)
  ├─▶ Views-scraper API (own service, SCRAPER_API_URL/KEY edge secrets)
  │     single-threaded server-side; yt-dlp + Scrapling + headless Chromium
  ├─▶ Paid fallbacks: Apify (IG), SocialCrawl, ReefAPI, TikTok API, YouTube Data API
  │     + unauthenticated free TikWM API (fetch path inside update-all-views)
  └─▶ Lovable Cloud auth broker (Google/Apple OAuth only — see §6.3)
        GitHub Actions (CI + the update-views cron — see §8)
```

There is **no staging environment, no second Supabase project in use, no queue, no worker, no cache layer, no CDN in front of the API** (Lovable serves the static bundle). Every layer is a single instance / single project. The README itself states this (`README.md:17`: one deployed frontend, no staging project).

### 1.2 Frontend — 35 routes, 20 hooks, 11 lib modules (HEAD)

Routes (`src/App.tsx:70-212`): 7 public (`/`, `/auth`, `/terms`, `/privacy`, `/contact`, `/reset-password`, `/brand-application`), 8 creator (`/dashboard`, `/campaigns`, `/campaigns/:id`, `/profile`, `/earnings`, `/my-submissions`, `/my-submissions/:campaignId`, `/social-accounts`, `/settings`), 11 admin (`/admin` + submissions ×3, payouts ×3, brands, social-accounts, users, create-campaign, assign-campaigns, final-reviews), 4 client (`/client` + submissions ×3), `*` → NotFound. Role gating is in `src/lib/roles.ts` (roles: `creator`, `clipper`, `brand`, `admin`, `platform_admin`, `client_admin`, `client_manager`, `client_viewer`) + `ProtectedRoute.tsx`.

Hooks (`src/hooks/`): `useAuth`, `useCampaigns`, `useSubmissions`, `useFinalSubmissions`, `useWallet`, `useSocialAccounts`, `useNotifications`, `useCampaignAnalytics`, `useCampaignAssignments`, `useCampaignActions`, `useClientSubmissions`, `useClientBalance`, `useBrandApplications`, `useAdminUsers`, `useAdminLogs`, `useLeaderboard`, `useStats`, `use-mobile`, `use-toast`, `useScrollReveal`.

Lib (`src/lib/`): `earnings.ts`, `roles.ts`, `errorMapping.ts`, `validation.ts`, `urlValidation.ts`, `uploadValidation.ts`, `campaignRequirements.ts`, `payoutValidation.ts`, `notifications.ts`, `authPause.ts`, `utils.ts`.

### 1.3 Backend — 20 edge functions, 28 RPCs, 18 tables (live-verified)

Edge functions (Management API, all ACTIVE, `verify_jwt=false` except `request-payout=true`):

| Function | Version (live, post-redeploy) | Role |
|---|---|---|
| `calculate-earnings`, `reject-submission`, `delete-submission`, `process-payout`, `request-payout`, `review-final-submission` | v3, v3, v3, v3, v3, v4 | 3-line shims over `_shared/accounting-handler.ts` → `accounting_*` RPCs |
| `create-campaign` | v3 | admin-only campaign insert |
| `create-notification` | v3 | notification insert w/ preference filter |
| `admin-change-role`, `admin-update-user` | v3, v3 | role / ban / delete user |
| `fetch-tiktok-views` v6, `fetch-instagram-views` v4, `fetch-youtube-views` v4, `fetch-social-profile` v3 | — | metric fetch ladder (scraper-first) |
| `process-submission` v4 | — | assertion verify → metrics → required-links → notify |
| `refresh-views` v3 | — | admin single-submission re-fetch → `accounting_clip refresh` |
| `update-all-views` v4 | — | daily batch refresh + threshold reversal + campaign completion |
| `verify-tiktok-bio` v4, `verify-instagram-bio` v4, `verify-youtube-bio` v5 | — | social verification via scraper/profile bio |

Public RPCs (live catalog, `pg_proc`, 28): `accounting_clip`, `accounting_process_payout`, `accounting_request_payout`, `accounting_review_final`, `accounting_reviewer`, `auto_reject_pending_on_campaign_complete`, `campaign_accepted_spend`, `complete_expired_campaigns`, `contains_html_payload`, `ensure_user_setup`, `get_user_role`, `guard_*` (8), `handle_new_user`, `has_role`, `normalize_social_username`, `reject_stored_xss`, `sync_campaign_spent`, `update_updated_at_column`, `upgrade_user_role`.

Tables (live catalog, 18) with row counts at ~06:35 UTC 2026-12-03:

| Table | Rows | Table | Rows |
|---|---|---|---|
| submissions | 112 | campaigns | 84 |
| payouts | 24 | wallets / profiles | 66 / 66 |
| notifications | 171 | admin_logs | 123 |
| social_accounts | 74 | final_submissions | 30 |
| final_submission_reviews | — | campaign_assignments | — |
| campaign_disqualifications | — | brand_applications | — |
| account_deletion_requests | — | user_roles | — |
| **campaign_analytics** | **0** | **clipper_stats** | **0** |
| **referrals** | **0** | | |

**Confirmed:** the three zero-row tables are dead in practice (see §5). Counts include QA test data left by prior audits; they are scale indicators only (a ~100-row system).

### 1.4 The money core — one funnel, one choke point (strength)

All money movement goes through exactly four RPCs in `supabase/pending-migrations/20261108020000_atomic_accounting.sql` (the file is still named "pending" in the repo although its contents are live — see §8):

`accounting_clip` (approve / reject / delete / refresh / threshold) → `accounting_review_final` (final approve/reject) → `accounting_request_payout` → `accounting_process_payout` (approve / paid / reject). Each RPC is transactional: wallet + campaign `spent_budget` + status + notification + admin_log change together. The enterprise audit verified the full flow reconciles to the cent ($10.00 end-to-end, zero drift). The six money edge functions are thin shims over a single shared handler (`_shared/accounting-handler.ts`, 125 lines, zod-validated, safe-error allowlist). **This funnel design is the architecture's main strength** — there is one place money logic lives, and the guard triggers (`guard_accounting_write`, `guard_direct_money_write`, `guard_campaign_money_fields`) block direct PostgREST writes around it (with the known H-DB-01 hole for pending-row metrics via service_role).

**But:** the "paid" step is a status flag only. There is **no payment-provider integration anywhere** — no PayPal/Stripe/USDC API call in `src/` or `supabase/functions/` (grep for paypal/stripe/send-money: only the `payout_method` enum `paypal|usdc_solana` and a destination email/address string). Actual money leaves the platform by a human admin paying out-of-band and then clicking "paid". There is no reconciliation of the flag against any external payment record. Any "paid" row is an admin's assertion, not a verified transfer. (Confirmed by code search; severity Medium — see A-ARCH-07.)

## 2. Action → backend path table (complete, HEAD + live)

"Entry" is the frontend call site; "Server" is the edge function / RPC / trigger chain; "Tables" are read/written.

| # | User action | Entry | Server path | Tables (R/W) |
|---|---|---|---|---|
| 1 | Sign up / sign in (email) | `Auth.tsx` → `supabase.auth` | GoTrue directly; `on_auth_user_created` trigger → `handle_new_user` → `ensure_user_setup` | profiles, wallets, user_roles (INSERT) |
| 2 | Sign in (Google/Apple) | `Auth.tsx` → `lovable.auth.signInWithOAuth` → `supabase.auth.setSession(result.tokens)` | **Lovable broker issues tokens** (`src/integrations/lovable/index.ts`), then set into the new-project client — see §6.3 | auth.users (Lovable project, not this one) |
| 3 | View campaigns | `useCampaigns` → PostgREST | RLS SELECT only (`public_campaigns` view for anon) | campaigns (R) |
| 4 | Create campaign | `useCampaigns:171` → `create-campaign` | `authenticateRequest` + admin role → direct insert (service_role) | campaigns (W) |
| 5 | Edit/delete campaign | `useCampaignActions` / Admin pages → PostgREST UPDATE/DELETE | RLS + `guard_campaign_lifecycle` / `guard_campaign_money_fields` triggers; delete path must first delete each submission via `delete-submission` RPC | campaigns, submissions |
| 6 | Submit clip (insert) | `useSubmissions` → PostgREST `submissions` INSERT | RLS INSERT policies + `guard_submission_campaign_open` + `reject_stored_xss` triggers | submissions (W) |
| 7 | Fetch clip metrics + process | `useSubmissions:518,546` → `fetch-social-profile`, then `process-submission` | `process-submission`: verify metrics assertion (hash, single-use, submission-bound) → caption check → required-links bio check via scraper (fail-open on scraper outage) → UPDATE submission → HTTP invoke `create-notification` | submissions (W), notifications (W) |
| 8 | Approve clip (admin/client) | `CampaignDetail:253`, `AdminUserSubmissions:78`, `ClientUserSubmissions:84` → `calculate-earnings` | `accountingHandler("approve")` → `accounting_clip` (service_role, `p_actor`) | submissions, wallets, campaigns (`spent_budget` via `sync_campaign_spent` trigger), notifications, admin_logs |
| 9 | Reject clip | same 3 call sites → `reject-submission` | `accounting_clip` reject | submissions, notifications, admin_logs |
| 10 | Refresh one clip's views | `AdminUserSubmissions:49` → `refresh-views` (admin only) | HTTP fetch sibling `fetch-*-views` → `accounting_clip refresh` | submissions (W) |
| 11 | Refresh ALL views | `AdminDashboard:114` button → `update-all-views`; GH cron (see §8) | sequential per-row fetch (TikWM/Apify/scraper) → `accounting_clip refresh` per row → threshold reversals → campaign completion | submissions, campaigns |
| 12 | Submit final analytics | `useFinalSubmissions` → PostgREST `final_submissions` INSERT + Storage `final-submissions` upload | RLS + `guard_final_submission_insert/resubmit` + `trg_final_screenshots_required` | final_submissions (W), storage |
| 13 | Review final (approve/reject) | `AdminFinalReviews:73` → `review-final-submission` | `accounting_review_final` **as the caller's own JWT** (only RPC called as user, not service_role) | final_submissions, wallets, campaigns, final_submission_reviews, notifications, admin_logs |
| 14 | Request payout | `useWallet:116` → `request-payout` (`verify_jwt=true`) | `accounting_request_payout` | payouts (W), wallets (pending→locked), notifications |
| 15 | Process payout (approve/paid/reject) | `AdminUserDetail:195` → `process-payout`; **dead** `AdminPayouts.tsx:35` uses raw `fetch()` to the functions URL instead | `accounting_process_payout` | payouts, wallets (locked→paid), final_submissions (→paid), notifications, admin_logs, campaign_disqualifications |
| 16 | Verify social account | `useSocialAccounts:161` → `verify-{tiktok,instagram,youtube}-bio` | scraper profile-bio read → code check → `social_accounts.verified` | social_accounts (W) |
| 17 | Link social / fetch profile | `useSocialAccounts`, `useSubmissions:518` → `fetch-social-profile` | scraper-first ladder | social_accounts (R) |
| 18 | Fetch views (single, on demand) | `useSubmissions` → `fetch-{tiktok,instagram,youtube}-views` | scraper-first → Apify/SocialCrawl/ReefAPI/YT-API fallback; in-memory rate limit 30/min/user/fn | (none — returns metrics + signed assertion) |
| 19 | Change role / ban / delete user | `AdminUsers:161` → `admin-update-user`; role via `admin-change-role` | in-code admin check, last-admin guard, self-change guard → `upgrade_user_role` RPC / GoTrue admin delete | user_roles, profiles, admin_logs, auth.users |
| 20 | Brand application | `BrandApplication.tsx` → PostgREST `brand_applications` INSERT; `AdminBrands` reviews | RLS + unique partial index (1 pending/user); **no edge function — approval path is direct PostgREST update; role grant on approval is B-BE-03 (open)** | brand_applications (W) |
| 21 | Notifications | `useNotifications` → PostgREST + Realtime channel `notifications-realtime`; `create-notification` fn | direct inserts from RPCs (inside accounting transactions) + HTTP invokes from `process-submission` and `AdminFinalReviews` | notifications |
| 22 | Admin logs (read) | `useAdminLogs` → PostgREST SELECT | RLS admin-only read | admin_logs (R) |
| 23 | Admin logs (write) | RPCs insert server-side; **also** `useAdminLogs.ts:60-80` inserts from the **frontend** via PostgREST | `Admins can insert logs` policy — any admin can fabricate rows (H-DB-02, carried) | admin_logs (W) |
| 24 | Leaderboard / stats / analytics | `useLeaderboard`, `useStats`, `useCampaignAnalytics` → PostgREST SELECT on `submissions` | **client-side aggregation** (see §4.3); `campaign_analytics` table never read or written | submissions (R) |
| 25 | Account deletion request | PostgREST `account_deletion_requests` INSERT | **no processor** — no edge function, cron, or admin UI action consumes the table (see §5) | account_deletion_requests (W only) |
| 26 | Referral | `profiles.referred_by` / `referral_code` set at signup | **no code reads them after signup**; `referrals` table 0 rows | — (dead) |
| 27 | Campaign completion on end_date | **no caller** (see §8) | `complete_expired_campaigns()` RPC exists; `update-all-views` also marks past-end campaigns completed as a side effect *when it runs* | campaigns (W) |
| 28 | Avatar upload | `Profile.tsx:119` → Storage `avatars` | Storage policies only; no server validation (V-SEC-1 SVG stored-XSS carried) | storage |
| 29 | Campaign image upload | `AdminCreateCampaign.tsx:307` → Storage `campaign-images` | Storage policies; URL stored in `campaigns.image_url` — **many rows still point at the old project host** (see §6.2) | storage, campaigns |

**Missing functionality (from the path table):** #20 brand-approval→role-grant has no backend step; #25 deletion requests have no processor; #27 completion has no scheduler; #21 email delivery does not exist at all (no SMTP/Resend/SendGrid anywhere — notifications are in-app only, so password-reset email delivery F2 and any payout email are unproven/unsent by this codebase); #15's "paid" has no payment verification (§1.4).

## 3. Data-flow dependency map

```
auth.users ──trigger──▶ profiles ──┬──▶ wallets (1:1, money)
                                   ├──▶ user_roles (authz — every check reads this)
                                   ├──▶ social_accounts (verification gate for #7)
                                   └──▶ submissions ──▶ final_submissions ──▶ payouts
                                                              │                    │
campaigns ──────────────┬───────────────────┴────────────────────┘
  │ rate/min_views/     │  spent_budget ◀── sync_campaign_spent trigger (on both
  │ budget/caps         │  submissions + final_submissions changes)
  │                     ▼
  │              accounting_* RPCs (sole money writers)
  │                     │  write notifications + admin_logs in same txn
  ▼                     ▼
campaign_assignments (who may review which campaign)
campaign_disqualifications (blocks approve/payout per user+campaign)
notifications ◀── RPCs (transactional) + HTTP invokes (non-transactional, #7/#13-fallback)
admin_logs ◀── RPCs (transactional) + frontend inserts (untrusted, #23)
```

**Derived-data fan-out (all client-side, no server aggregation):** `submissions` is the single source of truth for views/earnings; at least four separate client aggregators re-derive totals from it (§4.3). `campaigns.spent_budget` is the only server-maintained aggregate, kept in sync by trigger — and the enterprise audit found it drifted before the mid-audit trigger fix (B-BE-07, now fixed).

**Hidden dependencies (not visible in the path table):**
- **H1 — Old Supabase project `htkcortbngtlkjkmgbca` still serves production data.** Campaign `image_url` rows point at its Storage; the live bundle rewrites those URLs to the new host at render time (`campaignImage.ts`, uncommitted fix-agent code — see A-ARCH-01). The old project must stay alive or images break; the rewrite only works if the object was actually copied to the new project, and the fix agent's own comment records the Eclipse campaign object 400s on *both* hosts.
- **H2 — Lovable Cloud auth broker.** Google/Apple sign-in tokens come from Lovable's project, not `ycvgjzbfsatzymqxbdpr`. The client calls `setSession()` with broker tokens against the new project.
- **H3 — Views-scraper API.** Single-threaded, single host; every fetch/verify path funnels through it first. Its outage = the whole metric pipeline falls back to paid providers or fails open (#7 required-links check explicitly allows submission when the scraper is down).
- **H4 — Free TikWM API** (`https://www.tikwm.com/api/…`, no key) is called directly from `update-all-views` for TikTok — an unauthenticated third-party dependency inside the money-adjacent refresh path.
- **H5 — GitHub Actions** is the only scheduler (and possibly a dead one — §8).
- **H6 — `SUPABASE_SERVICE_ROLE_KEY` in every edge function's env.** The money guards assume service_role writes go through the `app.accounting_rpc` flag; H-DB-01 shows the `auth.uid() IS NULL` escape lets service_role mutate pending submissions directly.
- **H7 — Realtime.** Three channels (`notifications-realtime`, `my-submissions-realtime`, `all-submissions-realtime`, `final-submission-*`) — UI freshness depends on Supabase Realtime; no polling fallback was found in the hooks (a dropped socket leaves stale dashboards until refetch).

## 4. Findings

### 4.1 Missing functionality (confirmed)

- **M1.** Brand approval dead-ends (B-BE-03, carried): no code path grants the `brand`/`client_*` role or links an approved application to a campaign. `AdminBrands` can flip status; nothing follows.
- **M2.** Account-deletion requests are write-only: table exists (migration `20261201000000`), PostgREST insert works, zero consumers. A user who requests deletion gets no processing, no confirmation path, no admin queue action.
- **M3.** No email delivery at all: no SMTP/Resend/SendGrid code, no email edge function. Password-reset (F2) and any payout/approval email depend on Supabase Auth's built-in mailer, whose configuration was not verifiable from this workstream (sb_api key rejected — see §9).
- **M4.** No campaign auto-completion scheduler (§8); `complete_expired_campaigns()` has zero callers in repo or live (only `update-all-views` incidentally completes campaigns, when it runs).
- **M5.** No payout execution: "paid" is a manual flag (§1.4). No PayPal/USDC transfer, no payout-file export, no reconciliation import.

### 4.2 Incomplete implementations (confirmed)

- **I1.** Referral system is schema-only: `profiles.referral_code`/`referred_by` + `referrals` table (0 rows) + FKs, but no UI, no credit, no code path reads them after signup.
- **I2.** `campaign_analytics` / `clipper_stats` tables exist with RLS + FKs but zero rows and zero readers/writers outside generated types — the analytics the UI shows are computed live from `submissions` instead (§4.3).
- **I3.** Notification preferences exist as columns (migration `20261121020001`) and are honoured in `create-notification`, but there is no email channel for them to gate — the preference only filters in-app rows.
- **I4.** `public_campaigns` view (B-16 fix) hides budget/spend from anon, but the live bundle still ships the old-project rewrite shim for image URLs, i.e. the data migration it was meant to accompany is incomplete (Eclipse object missing on both hosts).

### 4.3 Duplicate logic (confirmed)

- **D1 — Earnings aggregation implemented 4× client-side, each with its own approved-only rule:** `src/lib/earnings.ts` (canonical, unit-tested), `src/hooks/useLeaderboard.ts:48-71` (sums *all* statuses? — it sums `views`/`earnings` per creator without a status filter in the excerpt, while `useCampaignAnalytics` and `lib/earnings.ts` restrict to approved|paid — **inconsistent**), `src/hooks/useCampaignAnalytics.ts` (approved|paid only), `src/hooks/useStats.ts` + `AdminDashboard.tsx:approvedOnlyTotals`. Four aggregators over the same rows with at least two different inclusion rules = the leaderboard can disagree with the dashboard for the same campaign. The server (`accounting_clip` + `campaign_accepted_spend`) is the only authoritative calculator; the clients re-derive instead of reading it.
- **D2 — Approve/reject invoked from 3 call sites** (`CampaignDetail`, `AdminUserSubmissions`, `ClientUserSubmissions`) with copy-pasted invoke blocks — same RPC, three UX flows; a future rule change must be made in three places.
- **D3 — Two payout-processing UIs:** live `AdminCampaignPayouts` (routed) vs dead `AdminPayouts.tsx` which additionally uses raw `fetch()` with a hardcoded functions URL instead of `supabase.functions.invoke` — two auth/transport patterns for the same operation.
- **D4 — Earnings math exists in three layers:** SQL (`accounting_clip`, `campaign_accepted_spend`, `sync_campaign_spent` trigger), edge (`_shared/accepted-budget.ts`), and client (`lib/earnings.ts`, `refresh-counting.ts`). The shared helper is the mitigation; the client copies are the risk.
- **D5 — Rate limiting re-implemented per function?** No — correctly shared (`_shared/rate-limit.ts`), but it is in-memory per instance (see §7).

### 4.4 Architectural inconsistencies (confirmed)

- **C1.** `verify_jwt=false` on 19/20 functions with in-code auth (`config.toml` header documents this as deliberate), while `request-payout` alone is `true` — defence-in-depth is applied to exactly one function, and the pattern's own comment warns a missing `authenticateRequest()` call = an unauthenticated function. Auth correctness depends on every future function author remembering the convention.
- **C2.** `review-final-submission` is called with the user's JWT; the other five accounting functions are called with service_role + `p_actor`. Two trust models inside one handler, distinguished only by a boolean (`useUserClient`).
- **C3.** Notifications are written transactionally inside accounting RPCs, but non-transactionally via HTTP invoke from `process-submission` and `AdminFinalReviews` (the latter even logs only a `console.warn` on failure). Same entity, two consistency guarantees.
- **C4.** Money writes are server-only, but `admin_logs` writes are allowed from the frontend (H-DB-02) — the audit trail is less protected than the data it audits.
- **C5.** Campaign images: stored URL points at old host, rewritten at render time in the client, with a gradient placeholder fallback — a data problem (wrong host in the row) fixed in the presentation layer.
- **C6.** `supabase/config.toml` + docs still reference the old project while the client hardcodes the new one (see §8 / A-ARCH-02).

### 4.5 Unused / disconnected components (extended dead-code list)

Confirmed at HEAD by import/reference search (no importer = dead; plus live 0-row tables):

| Item | Evidence |
|---|---|
| `src/pages/Launch.tsx` | No route in `App.tsx`; only references are its own imports (`useClientBalance`). Dead page. |
| `src/pages/AdminPayouts.tsx` | No route; superseded by `AdminCampaignPayouts` (routed at `/admin/payouts*`). Contains the only raw-`fetch()` edge call in the app. |
| `src/components/dashboard/ClientBalanceSection.tsx` | No importer. |
| `src/components/landing/LaunchCampaignSection.tsx` | No importer (landing section, unused). |
| `src/hooks/useClientBalance.ts` (+ `useBalanceTransactions`, `useRequestTopUp`) | Only used by the two dead components above. Serves the dropped `client_balances`/`balance_transactions` system. |
| `campaign_analytics` table | 0 rows live; no reader/writer outside generated `types.ts`. |
| `clipper_stats` table | 0 rows live; same. |
| `referrals` table + `profiles.referral_code`/`referred_by` | 0 rows; write-only at signup. |
| `account_deletion_requests` table | No consumer (M2). Row count not separately verified; no processor exists in code. |
| `ensure_client_balance_row`, `admin_adjust_balance`, `release_campaign_reservation` RPCs + related triggers | Referenced in repo migrations for the dropped `client_balances` system; tables dropped by `20261201120000`; functions' live presence not re-verified here (catalog lists 28 RPCs — these three names do **not** appear in the live list, confirming removal). |
| `useScrollReveal` | Live but cosmetic only; listed for completeness, not dead. |
| `src/lib/authPause.ts`, `src/lib/notifications.ts` | Low-use helpers; `notifications.ts` is a thin wrapper — verify before deleting (not confirmed dead). |

### 4.6 Single points of failure

1. **Supabase project itself** — one project, no replica/standby visible, PITR off (see OBSERVABILITY.md). A project-level incident or bad migration has no fallback.
2. **Views-scraper API** — single-threaded, single host; all metric reads start here. (Its 7th outage was restored the morning of the enterprise audit.)
3. **Lovable hosting + Lovable auth broker** — the site and OAuth both depend on Lovable; Lovable publish does not redeploy edge functions (client.ts comment), so frontend and backend deploy through different mechanisms with no atomic release.
4. **`_shared/security.ts` `authenticateRequest`** — the single auth choke point for 19 functions; one bug there = all functions.
5. **`update-all-views`** — the only batch refresh; when it doesn't run, pending earnings go stale for every creator at once (and campaign completion + threshold reversal silently stop too).
6. **Hardcoded publishable key in the bundle** — rotation requires a rebuild + republish; there is no env-based config in production.
7. **One human admin path for payouts** — "paid" requires a person; no automation, no second approver, no dual control.

### 4.7 Security boundaries (summary — detail in enterprise F)

- **Boundary 1 — RLS (PostgREST):** first line for all direct table access; 18/18 tables have RLS enabled (H audit). Known holes carried: H-DB-03 (banned can submit), H-DB-04 (paused/private submit via RLS-blind trigger), H-DB-05 (assignment grants cross-user reads).
- **Boundary 2 — In-code edge auth:** `authenticateRequest` (JWT → `getUser` → `is_banned` → role checks per function). No gateway enforcement on 19/20 functions.
- **Boundary 3 — Guard triggers:** last line for money tables; H-DB-01 hole (service_role pending-row metrics).
- **Boundary 4 — Storage policies:** buckets `avatars` (public, SVG XSS V-SEC-1), `campaign-images`, `final-submissions` (private, signed URLs 3600s). Client-side `uploadValidation.ts` only — no server-side file validation.
- **Boundary 5 — Service-role key:** held by every edge function; compromise = full DB bypass except guard triggers.
- **Boundary 6 — Cron secret:** `UPDATE_VIEWS_CRON_SECRET` header, timing-safe compare in `update-all-views` — but the only caller (GH workflow) points at the wrong project (§8), so the secret's live value/rotation state is unverified.

### 4.8 Financial data flows (summary — detail in enterprise E)

```
approve clip ──▶ accounting_clip ──▶ wallets.pending += earnings
                                     campaigns.spent_budget += earnings (trigger)
final approve ─▶ accounting_review_final ──▶ final_earnings replaces clip earnings
request payout ─▶ accounting_request_payout ──▶ wallets.pending→locked, payouts row (pending)
admin approve ─▶ accounting_process_payout ──▶ payouts approved (locked stays)
admin paid ────▶ accounting_process_payout ──▶ wallets.locked→paid, final → paid
admin reject ──▶ accounting_process_payout ──▶ locked→pending (funds released)
threshold ─────▶ accounting_clip "threshold" (update-all-views) ──▶ reverses sub-minimum earnings
```
Reconciliation anchors: `campaign_accepted_spend()` (accepted-only spend) vs stored `spent_budget`; enterprise audit verified $0.00 drift across all 69 campaigns at audit time. **No flow exists for:** refund/chargeback, payout reversal after "paid", campaign budget top-up (the `client_balances` top-up system was dropped), or dispute handling. A "paid" payout that was paid to the wrong address has no in-system correction path except manual wallet surgery via RPC — which does not exist as an admin tool.

### 4.9 Scaling bottlenecks (reasoned, not load-tested — no staging exists)

1. **`update-all-views` is O(n) sequential with per-row network fetches** (250 ms sleep + 10–150 s per IG fetch; 8-minute overall guard, then it silently skips the tail). At 112 submissions it is already slow; at 1,000+ it cannot finish in one invocation. See BACKGROUND-PROCESSING.md.
2. **Client-side aggregation over full `submissions` scans** (`useLeaderboard`, `useCampaignAnalytics`, `useStats`) — every dashboard load pulls all rows for a campaign/user and aggregates in the browser. No pagination was observed in those hooks; no server aggregate endpoint except `campaign_accepted_spend`.
3. **In-memory rate limit** (30/min/user/function, per edge instance, resets on cold start/redeploy) — not a real quota backstop; the paid-provider quota is the only hard limit (V-SEC-3 carried).
4. **Realtime fan-out** — `all-submissions-realtime` subscribes admins to every submission change; scales with admin count × submission volume on one Supabase project.
5. **Single-threaded scraper** — throughput ceiling for all metric reads; IG reads go async+poll with a 150 s deadline.
6. **No caching** — no React Query stale-time tuning noted, no CDN caching of campaign reads, no materialized aggregates; every page load re-reads base tables.

## 5. Recommended evolution (prioritised)

1. **Establish deploy provenance (P0):** make the live bundle reproducible from a git tag — deploy only from CI from a tagged commit; record bundle hash + edge-function versions + applied migrations in a `deploy_manifest` (or at minimum in the release notes). Until then, no audit can state what is live. (Fixes A-ARCH-01.)
2. **Single source of truth for environment (P0):** re-point `config.toml`, `docs/DEPLOY_CHECKLIST.md`, `README.md`, and the Lovable integration at `ycvgjzbfsatzymqxbdpr`; decide the fate of the two old projects in writing (keep `htkcortbngtlkjkmgbca` Storage read-only until image URLs are migrated, then decommission; confirm `okkdpeoykzkunkqiback` handling). Fix the image URLs in the data (re-upload/copy objects, update rows) and delete the render-time rewrite. (Fixes A-ARCH-02, C5, C6.)
3. **Restore a scheduler with an owner (P0):** re-create the daily view refresh as a scheduled job against the *new* project with run history, alerting on failure, and a defined resume/retry policy — or explicitly replace it with the manual button + an ops runbook. Never leave "no scheduler and no owner". (Fixes A-ARCH-03; detail in BACKGROUND-PROCESSING.md.)
4. **Server-side aggregation endpoint (P1):** one RPC (`campaign_totals`, `creator_totals`) replacing the four client aggregators; leaderboard/dashboard read it. Deletes D1 drift risk and the full-scan reads.
5. **Payout execution + reconciliation (P1):** record an external payment reference (PayPal payout-batch id / tx hash) on the payout row when marking paid; require it for `paid`; add a reconciliation report (paid flags without references). Until then the ledger is self-asserted.
6. **Delete the dead surface (P1):** remove `Launch.tsx`, `AdminPayouts.tsx`, `ClientBalanceSection`, `LaunchCampaignSection`, `useClientBalance`, and the three zero-row tables (or document them as reserved). Dead code is where the next wrong-import bug comes from — `AdminPayouts` already contains a live hardcoded URL to the functions endpoint.
7. **Queue the batch work (P2):** move per-submission refresh into a persistent job table + worker (see BACKGROUND-PROCESSING.md). Do not build this before (1)–(3).
8. **Harden the auth boundary (P2):** add a CI check that every function under `supabase/functions/*/index.ts` calls `authenticateRequest` (or is allow-listed); consider flipping `verify_jwt=true` per-function where callers allow it, starting with admin-only functions that only ever receive user JWTs.
9. **Kill the frontend admin-log insert (P2):** `useAdminLogs` insert path should be removed; only RPCs write `admin_logs` (fixes H-DB-02's enabler).

## 6. Authoritative-environment resolution

**Authoritative backend: `ycvgjzbfsatzymqxbdpr` (ap-northeast-1).** Confirmed by: Management API project record (`ACTIVE_HEALTHY`, created 2026-12-02); live bundle contains its URL ×2 and no other project URL as an API target; `src/integrations/supabase/client.ts:14` hardcodes it; `RECREATE-REPORT.md` documents the re-point.

**Conflicting references still present (all confirmed at HEAD unless noted):**

| Reference | Location | Points at | Status |
|---|---|---|---|
| `project_id` | `supabase/config.toml:1` | `htkcortbngtlkjkmgbca` (old) | **Wrong** — `supabase link` / `db push` would target the old project |
| Cron URL | `.github/workflows/update-views-cron.yml:30` (HEAD) | `https://htkcortbngtlkjkmgbca.supabase.co/functions/v1/update-all-views` | **Wrong project**; file deleted in the dirty working tree (uncommitted) — GitHub-side state unverified |
| Deploy docs | `docs/DEPLOY_CHECKLIST.md:57,111`, `README.md:17,69` | `htkcortbngtlkjkmgbca` | **Wrong** |
| Lovable integration | `src/integrations/supabase/client.ts:6-12` comment | Lovable still points at old project | **Wrong**; worked around by hardcoding |
| OAuth broker | `src/integrations/lovable/index.ts` | Lovable Cloud project tokens | Tokens are for Lovable's project, set into the new-project client |
| Old data project | `okkdpeoykzkunkqiback` (ap-southeast-2) | — | Still live with broken-auth data per `RECREATE-REPORT.md:109`; nothing points at it |
| Storage host in data | `campaigns.image_url` rows | `htkcortbngtlkjkmgbca.supabase.co/storage/...` | Live dependency; render-time rewrite in uncommitted `campaignImage.ts` |
| Migration history | live DB | — | **No `supabase_migrations` schema** (verified live); DB was built by direct application, incl. the "pending" `20261108020000_atomic_accounting.sql` whose contents are live |

**Net:** the runtime is unanimous (new project), but every *deployment* artifact (CLI config, CI cron, docs, Lovable link) still names the old project. The next person to run the documented deploy path will push to the wrong project. This is a live footgun, not a cosmetic inconsistency.

## 7. New bugs found (this workstream)

| ID | Sev | Title | Evidence / reproduction |
|---|---|---|---|
| **A-ARCH-01** | **High** | **Live bundle is not reproducible from HEAD — deployed code includes uncommitted files.** `index-BaEeOZYw.js` contains the `campaignImage` old→new host rewrite (`cT="htkcortbngtlkjkmgbca.supabase.co"`, `Mke="ycvgjzbfsatzymqxbdpr.supabase.co"`, `Dke(e){…replace…}`); `src/lib/campaignImage.ts` and `src/components/campaigns/CampaignImage.tsx` exist only in the dirty working tree, absent from `git archive HEAD`. Any audit or rollback anchored to HEAD does not describe the live site. | Bundle md5 `f43608d7…`, 1,428,138 bytes, fetched 2026-12-03 ~06:30 UTC; `grep` on bundle vs `git archive HEAD`. |
| **A-ARCH-02** | **High** | **Authoritative-environment conflict: all deploy artifacts still point at the old project.** `config.toml:1`, cron workflow, `docs/DEPLOY_CHECKLIST.md`, `README.md` name `htkcortbngtlkjkmgbca`; Lovable integration still linked there. A `supabase db push` / documented deploy / cron run targets the wrong project. | §6 table; HEAD grep. |
| **A-ARCH-03** | **High** | **Scheduler state is indeterminate; possibly no scheduler at all.** At HEAD the only scheduler is the GH cron pointing at the old project; in the working tree the file is deleted (uncommitted); there is no `pg_cron` extension/schema in the live DB (`cron.job` does not exist); `complete_expired_campaigns()` has zero callers. Whether GitHub still runs the old-project cron is unverified from this workstream. The only certain refresh trigger left is the manual `AdminDashboard` button. | HEAD workflow; live SQL `select … from cron.job` → `42P01 relation does not exist`; grep for callers = 0. |
| **A-ARCH-04** | Medium | **Leaderboard aggregation disagrees with the canonical rule.** `useLeaderboard.ts:48-71` sums `views`/`earnings` per creator with no status filter visible, while `lib/earnings.ts`, `useCampaignAnalytics.ts`, and `AdminDashboard` restrict to approved\|paid. Same campaign can show different totals in different places. Needs a live numeric comparison to confirm divergence on real data (suspected, not yet proven on live rows). | Code comparison at HEAD. |
| **A-ARCH-05** | Medium | **"Paid" payout is a self-asserted flag — no payment execution or external reference.** No PayPal/USDC/Stripe call exists in code; marking paid requires no transaction id. A wrong-address or never-sent payout is indistinguishable from a real one in the ledger. | Code search: `paypal\|stripe\|usdc` → only enum + email string. |
| **A-ARCH-06** | Medium | **Dead surface still ships live code paths with hardcoded URLs.** `AdminPayouts.tsx` (unrouted) contains a raw `fetch()` to `https://ycvgjzbfsatzymqxbdpr.supabase.co/functions/v1/process-payout` — a hardcoded production URL in dead code that will silently diverge if the project ever moves again (it already diverged once: the file was re-pointed in a prior fix). | `src/pages/AdminPayouts.tsx:35-36` at HEAD. |
| **A-ARCH-07** | Low | **`accounting_*` RPCs are live but their migration file is still called "pending".** `supabase/pending-migrations/20261108020000_atomic_accounting.sql` holds the entire money core; with no `supabase_migrations` history, a fresh clone cannot tell what is applied. | Live catalog shows all 4 RPCs; repo file location. |

## 8. Top 3 architectural risks (Division 1)

1. **No reproducible deployment (A-ARCH-01 + A-ARCH-02).** The live site is a mix of HEAD + uncommitted work + directly-applied DB changes, while every deploy document points at a decommissioned project. The next deploy, rollback, or audit cannot state with confidence what is running. Fix provenance before adding features.
2. **The money ledger is self-asserted at the boundary (A-ARCH-05 + H-DB-01/02 carried).** Inside the system the ledger reconciles to the cent; at the boundary — real money out, and the audit log itself — there is no external verification and the log is fabricable from the frontend. The first real payout dispute will have no independent evidence.
3. **One un-owned batch job carries all freshness (A-ARCH-03).** View refresh, earnings freshness, threshold reversal, and campaign completion all ride on `update-all-views`, whose only trigger is disputed/dead. If it stops, the platform silently goes stale — creators' earnings freeze, ended campaigns stay active, and nothing alerts anyone (see OBSERVABILITY.md).

## 9. What was blocked / not verified

- **PostgREST / Storage / Auth live reads via `sb_api.py`: BLOCKED.** The registered Supabase API key is rejected by this project (`/auth/v1/settings` → 401 Invalid API key; `/storage/v1/bucket` → 403). The key appears to belong to a different project. All live DB facts in this report therefore come from the Management API (project record, functions list, backups, SQL query endpoint), which worked. Storage bucket inventory and live RLS probes were not re-run here (covered by the enterprise audit instead).
- **GitHub Actions state: NOT VERIFIED.** Whether the update-views workflow still runs on GitHub (and against which project/secret) cannot be determined from the repo or the Management API. Needs a GitHub check by the parent agent.
- **A-ARCH-04 divergence: SUSPECTED, not live-proven.** The leaderboard-vs-canonical totals comparison needs live rows; flagged for a follow-up numeric check.
- **Row counts** include QA test data from parallel audits and are scale indicators only.
- **Live browser verification: NOT POSSIBLE** from this subagent (no live browser). UI-level claims are code-anchored only.
