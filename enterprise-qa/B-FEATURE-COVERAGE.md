# B — Feature Coverage: System Discovery + Feature Inventory (Phase 1)

- **Product:** Apex Clip Scale (Amplify Clipping) — https://amplifyclipping.lovable.app
- **Supabase project:** `ycvgjzbfsatzymqxbdpr`
- **Repo:** `~/workspace/apex-site-fix`
- **Date:** 2026-12-03 (IST)
- **Author:** Enterprise QA workstream B (audit only — no code fixed, nothing deployed, no data modified)
- **Built on (read first, not redone):** `QA-AUDIT-REPORT.md` + `QA-CODE-INVENTORY.md` (first audit, same day). Where this report repeats a first-audit count it re-verifies it at the new HEAD; where it differs, the delta is flagged `DELTA vs first audit`.
- **Method:** static code reading at git HEAD + the first audit's live-test results. No new live tests were run in this workstream (other workers own live testing), except: (a) the live bundle hash was fetched twice to anchor versions, (b) `npm test` was run once to confirm the suite passes at HEAD. Statuses below are therefore **code + first-audit evidence**, never a fresh live claim.

## Version anchors (start = end — no deploy landed during this workstream)

| Anchor | Start | End |
|---|---|---|
| git HEAD | `3ce059f539014f96c8ceeecfa449715690157359` ("Fix all admin-audit + E2E findings…") | same `3ce059f` |
| Live bundle | `assets/index-DqlwB46V.js` | same `index-DqlwB46V.js` |
| Working tree | dirty: `M QA-TEST-PLAN.md` + untracked audit files (fix subagent / parallel QA active) | same (the `M QA-TEST-PLAN.md` change is not mine) |

Note: the first audit started at HEAD `5789a69` / bundle `index-DBjbrHEB.js` and was mid-audit redeployed to `3ce059f` / `index-DqlwB46V.js`. This workstream starts and ends on the post-deploy version, so all findings below are anchored to `3ce059f` / `index-DqlwB46V.js`.

## Headline counts

| Inventory | Count |
|---|---|
| Features mapped (§2) | **49** (F-01–F-49) |
| Routes (§1) | 35 (34 paths + `*` catch-all) — unchanged from first audit |
| Pages | 35 files in `src/pages/` (36 at first-audit HEAD; `AdminBalances.tsx` deleted in `3ce059f` — see DELTA-1) |
| Components | 82 files (53 `ui/` + 29) — unchanged |
| Hooks | 20 files — unchanged |
| Edge functions | 20 (+ 8 `_shared` helpers) — unchanged |
| Lib modules | 12 in `src/lib/` — unchanged |
| Tables in generated types | **18** in `src/integrations/supabase/types.ts` (first audit said 19 — see DELTA-2) |
| DB tables defined in migrations | 16+ via `CREATE TABLE` grep; `account_deletion_requests` and `campaign_disqualifications` exist in SQL/code but are **absent from types.ts** (grep count 0) — stale generated types |
| RPCs in migrations | `ensure_user_setup`, `get_user_role`, `has_role`, `upgrade_user_role`, `accounting_clip`, `accounting_request_payout`, `accounting_process_payout`, `accounting_review_final`, `accounting_reviewer`, `campaign_accepted_spend`, `admin_adjust_balance`, `auto_reject_pending_on_campaign_complete`, `release_campaign_reservation`, `ensure_client_balance_row`, guard functions |
| Feature status (§2) | **18 working · 20 partial · 8 dead · 3 unproven** (by the status column; several "partial" features also contain unproven sub-paths, listed in §9) |

**DELTA-1 — AdminBalances is gone at this HEAD.** `git ls-tree -r HEAD` shows no `src/pages/AdminBalances.tsx`; the first audit recorded it as orphaned-but-present at `5789a69` and noted the fix agent was deleting it in the working tree. The deletion is now committed in `3ce059f`. Orphaned pages are therefore **2** (`Launch.tsx`, `AdminPayouts.tsx`), not 3. The dead top-up loop is unchanged (the page is gone; its tables/hooks callers remain dead).

**DELTA-2 — table count 18, not 19.** A regex over `src/integrations/supabase/types.ts` returns 18 table names: `admin_logs`, `balance_transactions`, `brand_applications`, `campaign_analytics`, `campaign_assignments`, `campaigns`, `client_balances`, `clipper_stats`, `final_submission_reviews`, `final_submissions`, `notifications`, `payouts`, `profiles`, `referrals`, `social_accounts`, `submissions`, `user_roles`, `wallets`. The first audit's list of 19 names actually enumerates 18. No table was added or removed; the "19" was a miscount.

---

## 1. Complete route table with guards

Source: `src/App.tsx` lines 70–212 (verified at HEAD `3ce059f`; no `App.tsx` change in `5789a69..3ce059f`). Guard model: `src/components/app/ProtectedRoute.tsx`; role sets in `src/lib/roles.ts`: `ADMIN_ROLES = ["admin", "platform_admin"]` (line 68), `CLIENT_ROLES = ["client_admin", "client_manager", "client_viewer"]` (line 34). Wrong role → silent redirect to `/dashboard` (no message). No session → `/auth`. `AUTH_PAUSED` (`src/lib/authPause.ts`) is `false` and inert.

| # | Route (`App.tsx` line) | Page | Guard | Status |
|---|---|---|---|---|
| 1 | `/` (70) | Index (landing) | public | Working |
| 2 | `/index` (71) | → redirect `/` | public | Working |
| 3 | `/auth` (72) | Auth | public | Working (email-confirm + Google per first audit; Discord unproven, F-02) |
| 4 | `/terms` (73) | Terms | public | Working (static; no acceptance recorded — partial, F-44) |
| 5 | `/privacy` (74) | Privacy | public | Working (static) |
| 6 | `/contact` (75) | Contact | public | Partial — no form, no mailto, no submit (F-43) |
| 7 | `/reset-password` (76) | ResetPassword | public + recovery session | Unproven live — inherits F2 (no SMTP on new project, so no recovery email); code wired correctly |
| 8 | `/brand-application` (77) | BrandApplication | any signed-in role | Working |
| 9 | `/dashboard` (82) | Dashboard | any signed-in role | Working (creator view / brand view) |
| 10 | `/campaigns` (87) | Campaigns | any signed-in role | Working |
| 11 | `/campaigns/:id` (92) | CampaignDetail | any signed-in role, in-page gating | Partial — Submit tab renders for all roles; submit form creator-gated inside (UX wart, not a hole; first audit §1 note 1) |
| 12 | `/profile` (97) | Profile | any signed-in role | Working |
| 13 | `/earnings` (102) | Earnings | any signed-in role | Working for creators; empty states for other roles |
| 14 | `/my-submissions` (107) | MySubmissions | any signed-in role | Partial — B-CRIT-01: browser submit hangs; reprocess hangs (first audit, live) |
| 15 | `/my-submissions/:campaignId` (112) | MySubmissionClips | any signed-in role | Working (API-verified delete; browser path via F-14) |
| 16 | `/social-accounts` (117) | SocialAccounts | any signed-in role | Partial — F7/F10/F11 (first audit) |
| 17 | `/settings` (122) | Settings | any signed-in role | Partial — delete request writes to a table nobody reads (F-24) |
| 18 | `/admin` (127) | AdminDashboard | ADMIN_ROLES | Working; refresh-all button unscoped (B-BE-04) |
| 19 | `/admin/submissions` (132) | AdminSubmissions | ADMIN_ROLES | Working |
| 20 | `/admin/submissions/:campaignId` (137) | AdminCampaignSubmissions | ADMIN_ROLES | Working |
| 21 | `/admin/submissions/:campaignId/user/:userId` (142) | AdminUserSubmissions | ADMIN_ROLES | Working |
| 22 | `/admin/payouts` (147) | AdminCampaignPayouts | ADMIN_ROLES | Working (list) |
| 23 | `/admin/payouts/campaign/:campaignId` (152) | AdminCampaignPayouts | ADMIN_ROLES | Working (participants) |
| 24 | `/admin/payouts/campaign/:campaignId/user/:userId` (157) | AdminUserDetail | ADMIN_ROLES | Working; only route to user detail (not linked from `/admin/users`) |
| 25 | `/admin/brands` (162) | AdminBrands | ADMIN_ROLES | Working (code-checked; live approve untested by first audit) |
| 26 | `/admin/social-accounts` (167) | AdminSocialAccounts | ADMIN_ROLES | Working |
| 27 | `/admin/users` (172) | AdminUsers | ADMIN_ROLES | Working |
| 28 | `/admin/create-campaign` (177) | AdminCreateCampaign | ADMIN_ROLES | Working |
| 29 | `/admin/assign-campaigns` (182) | AdminAssignCampaign | ADMIN_ROLES | Working (RLS-only gate; no edge function) |
| 30 | `/admin/final-reviews` (187) | AdminFinalReviews | ADMIN_ROLES | Working |
| 31 | `/client` (192) | ClientDashboard | CLIENT_ROLES | Partial — no error state (first audit §9); assignment check unproven server-side |
| 32 | `/client/submissions` (197) | ClientSubmissions | CLIENT_ROLES | Working (view) |
| 33 | `/client/submissions/:campaignId` (202) | ClientCampaignSubmissions | CLIENT_ROLES | Working (view) |
| 34 | `/client/submissions/:campaignId/user/:userId` (207) | ClientUserSubmissions | CLIENT_ROLES | Unproven — approve/reject server gate for client actors not determined statically; assignment not checked in page or hook (first audit §1 note 2, §7) |
| 35 | `*` (catch-all) | NotFound | public | Working |

**Routes that do not exist (gaps):** `/launch` (page exists, orphaned), `/admin/balances` (page deleted in `3ce059f`), `/admin/logs` (logs written, no viewer), `/admin/users/:userId` (detail only via payouts drill-down), `/onboarding` (no onboarding at all), `/notifications` (bell only, no page), `/admin/payouts` → `AdminPayouts.tsx` (a different, orphaned page exists with that name conceptually — the routed page is `AdminCampaignPayouts`).

**Role-priority trap (code, `src/lib/roles.ts:46-55`):** `ROLE_PRIORITY = [admin, platform_admin, brand, client_admin, client_manager, client_viewer, creator, clipper]`. A user holding both `brand` and a `client_*` role resolves to `brand`, loses client nav in the sidebar (home becomes `/dashboard`), though `/client` stays reachable by direct URL. Mirrored in SQL (`20261201080008_fix_b22_role_priority.sql`).

---

## 2. Feature inventory (45 features)

Status key — **Working**: proven live by the first audit (test IDs cited) or by the E2E report it builds on. **Partial**: works in part; a named defect or gap is open. **Dead**: no reachable path, or both ends disconnected; file evidence cited. **Unproven**: code exists but no live test in the first audit or E2E covers it; needs a live probe (do not assume working).

### 2A. Auth & identity

| # | Feature | Frontend entry | Backend | Dependencies | Status | Tested / evidence |
|---|---|---|---|---|---|---|
| F-01 | Email sign-up + confirmation | `src/pages/Auth.tsx` (sign-up form, role picker creator/brand/clipper) | Supabase Auth; `handle_new_user` trigger (`supabase/migrations/20251220173748_…sql:148,178`, default `creator` role per `20251220185906_…sql`); RPC `ensure_user_setup` via `src/hooks/useAuth.tsx:71` | Supabase Auth; SMTP (see F-02) | **Working** — sign-up works; confirmation email state handled (`Auth.tsx:96,144-151`, F-19) | First audit §5: sign-up → instant dashboard access; email-confirm flow present in code |
| F-02 | Email delivery (confirmation / recovery SMTP) | — (Supabase Auth) | Supabase Auth email templates on project `ycvgjzbfsatzymqxbdpr` | Supabase SMTP config (Lovable-managed, not in repo) | **Partial** — first audit F2: no SMTP on the new project, so confirmation/recovery emails do not send in practice; code handles the states correctly | First audit: F2 open; `ResetPassword.tsx` unreachable in practice |
| F-03 | Google sign-in | `Auth.tsx:302` via Lovable broker (`src/integrations/lovable/index.ts`, `createLovableAuth`, `@lovable.dev/cloud-auth-js`); role claim via `localStorage["amplify_pending_oauth_role"]` (`useAuth.tsx`) | Lovable cloud-auth broker → Supabase Auth | Lovable auth broker; `client.ts` hardcoded project override | **Working** — confirmed working by Ramon on the live site (first audit §5) | Live-confirmed by user |
| F-04 | Discord sign-in | `Auth.tsx:345-346` direct `supabase.auth.signInWithOAuth({provider:"discord"})` (comment: broker supports google/apple/microsoft only) | Supabase Auth Discord provider | Discord OAuth app client ID/secret enabled in Supabase | **Unproven** — button exists; provider enablement in the new project not verified by any audit; no live Discord sign-in test recorded | Needs live probe; code comment states the precondition |
| F-05 | Password reset | `Auth.tsx` forgot-password link → `ResetPassword.tsx` (`updateUser({password})`, Zod min-6) | Supabase Auth recovery | F-02 (SMTP) | **Partial** — page wired correctly given a recovery session; unreachable in practice without SMTP; no resend action | First audit §7; code `ResetPassword.tsx:177` |
| F-06 | Role resolution + user setup | `ProtectedRoute.tsx`, `AppSidebar.tsx`, `useAuth.tsx` | RPC `ensure_user_setup` (profile + wallet + default `creator` role); RPC `get_user_role` / `has_role`; `ROLE_PRIORITY` (`roles.ts:46-55`) | `profiles`, `user_roles`, `wallets` | **Working** | First audit §5; role priority B-22 fixed and tested (`tests/rolePriority.test.ts`, 3 tests pass) |
| F-07 | Sign-out / session persistence | `AppLayout`/`AppSidebar` sign-out; `client.ts` `persistSession: true, autoRefreshToken: true`, `brokeredPreviewStorage()` | Supabase Auth | — | **Working** | First audit §5: logout + login back in works |

### 2B. Creator journey

| # | Feature | Frontend entry | Backend | Dependencies | Status | Tested / evidence |
|---|---|---|---|---|---|---|
| F-08 | Browse campaigns | `Campaigns.tsx:283` (search, status tabs, category chips, `CampaignFiltersModal`) | PostgREST `campaigns` select (`useCampaigns.ts`) | — | **Working** | First audit §5 (campaign discovery via API); browser journey renders |
| F-09 | Campaign detail + submit clip | `CampaignDetail.tsx:992` (Submit / Leaderboard / Analytics tabs; submit form) | `useSubmissions.ts` → `fetch-{tiktok,instagram,youtube}-views` + `fetch-social-profile` + `process-submission` (H-04 signed assertion) | Scraper API (§4); verified `social_accounts` row; campaign rules (`campaignRequirements.ts`) | **Partial** — **B-CRIT-01 (Critical, live, browser): submit hangs forever on "Checking clip 0 of 1..."**; API path works (47s IG fetch in E2E). Rule gaps: platforms + `min_payout_views` unenforced server-side (E2E/B1); B1 TikTok bio links double-escaped | First audit §6.1; E2E §30; B1/B2/B3 re-verification pending per first audit §11 |
| F-10 | Leaderboard | `campaigns/CampaignLeaderboard.tsx` via `useLeaderboard.ts` (sorts `submissions.total_views` desc) | PostgREST `submissions` + `profiles` join | — | **Partial** — data correct; ranking rule open: bot ranks by payout, UI ranks by views (F18 — Ramon's call, undecided) | First audit §5 (leaderboard data correct), §3 (F18) |
| F-11 | Campaign analytics tab | `CampaignDetail.tsx` (owner/admin only) + `dashboard/ViewsChart.tsx` | `useCampaignAnalytics.ts` — aggregates `submissions` client-side; **does not read `campaign_analytics` table** | — | **Partial** — works for owner/admin; creators see no analytics for campaigns they join (tab hidden) | First audit §6/§7 |
| F-12 | My submissions + reprocess stalled | `MySubmissions.tsx:222` (grouped by campaign, reprocess button) → `useReprocessSubmission` → `process-submission` | `process-submission` | F-09 fetch ladder | **Partial** — B-CRIT-01: Reprocess also hangs in browser ("Reprocessing..." 30+s, still stalled after reload); API path works | First audit §6.1 (live) |
| F-13 | Delete clip | `MySubmissionClips.tsx:214` → `useDeleteSubmission` → `delete-submission` | `accountingHandler("delete")` → RPC `accounting_clip` | — | **Working** | First audit §5 (delete: row gone) |
| F-14 | Social accounts link + bio verify | `SocialAccounts.tsx:316` → `useSocialAccounts.ts` → `verify-{tiktok,instagram,youtube}-bio` | Verify functions (§4 ladder); `guard_social_account_verification` trigger; admin revoke/re-verify | Scraper API, Apify, SocialCrawl, ReefAPI, YouTube Data API | **Partial** — F7/F10/F11: no username normalization (`@`/spaces stored verbatim); duplicate raw error; admin verify/revoke works live | First audit §5/§6; T-BE social tests |
| F-15 | Profile edit (+ avatar) | `Profile.tsx:298` (name, PayPal email, Solana address, format validation; avatar upload `Profile.tsx:119` → `avatars` bucket) | PostgREST `profiles` update; `guard_profile_trust_fields` trigger; storage `avatars` bucket (migration, public, owner-scoped policies) | Storage buckets (§5) | **Working** — profile edit verified; avatar upload code exists (UI use unconfirmed in first audit) | First audit §5 (profile); avatar UI not live-tested |
| F-16 | Earnings / wallet / payout request | `Earnings.tsx:451` → `useWallet.ts` (`useRequestPayout` → `request-payout`, `verify_jwt=true`) | `accountingHandler("request")` → RPC `accounting_request_payout`; `wallets` (pending/locked/paid) | `payoutValidation.ts`; F-17/F-19 | **Partial** — **E1 (High): payout request amount silently ignored — $0.01 request created a $100.00 payout** (full final earnings); $10 minimum enforced; wallet reconciles exactly on approve→paid | First audit §6.2 E1; §5 (wallet reconcile exact) |
| F-17 | Final submission (completed campaigns) | `campaigns/FinalSubmissionForm.tsx` → `useFinalSubmissions.ts` (screenshot upload → `final-submissions` bucket; video links; followers/tracked views) | Storage upload; `review-final-submission` (admin); `guard_final_submission_insert` / `guard_final_submission_resubmit` triggers | Storage (§5); `uploadValidation.ts` | **Partial** — **B-BE-01 (High, live): demographics/analytics screenshots NOT enforced server-side** — NULL screenshots insert (201) and admin-approve (200); enforcement is form-only | First audit §6.2 B-BE-01 (T-BE-01A/B/C, 3 proofs) |
| F-18 | Dashboard / creator stats | `Dashboard.tsx:297` → `useStats.ts` (`useCreatorStats`, approved\|paid only), `useCampaignAnalytics` | PostgREST aggregates | — | **Working** | First audit §5 (browser journey renders) |
| F-19 | Settings: prefs + password + delete request | `Settings.tsx:294` (change password with reauth; 3 notification toggles; delete request inserts `account_deletion_requests`, signs out) | PostgREST `profiles` / `account_deletion_requests` (insert uses a `supabase.from.bind` cast workaround, `Settings.tsx:47-55` — smell: types lack the table) | F-24 (no reader); F-26 (notifications prefs) | **Partial** — password + toggles work; delete request is write-only (see F-24); no email-change UI, no session list, no export-my-data | First audit §7 |
| F-20 | CSV export | `campaigns/CampaignExportButton.tsx` → `lib/exportUtils.ts` (`downloadCSV`) | Client-side only | — | **Working** (code) | First audit lists export on Dashboard/CampaignDetail; no live export test recorded — treat as code-verified only |

### 2C. Money & admin operations

| # | Feature | Frontend entry | Backend | Dependencies | Status | Tested / evidence |
|---|---|---|---|---|---|---|
| F-21 | Admin campaign creation | `AdminCreateCampaign.tsx:924` → `useCreateCampaign` → `create-campaign` | `create-campaign` (Zod, admin-only); **no balance/funding touch** | Storage `campaign-images` bucket (`AdminCreateCampaign.tsx:285-316`) | **Working** | First audit §5/§6; client/server validation schemas maintained separately (drift risk, §9) |
| F-22 | Admin submissions review (approve/reject/refresh/delete) | `AdminSubmissions` → `AdminCampaignSubmissions` → `AdminUserSubmissions.tsx:364` | `calculate-earnings` / `reject-submission` / `delete-submission` / `refresh-views` → RPC `accounting_clip` | F-09 ladder; budget cap (`accepted-budget.ts`) | **Working** — approve/reject/delete/final-review/payout all correct with exact math; budget cap exact; min_views enforced at approve; idempotent under concurrency | First audit §5 (incl. concurrency: 5× process → 1×200 + 4×409) |
| F-23 | Admin final reviews | `AdminFinalReviews.tsx:382` → `review-final-submission` + `create-notification` | RPC `accounting_review_final` (admin check B-15); verified-views input; admin notes required on reject | F-17; F-26 | **Working** | First audit §5 (final baseline $10 → final_earnings $10, capped_to_baseline) |
| F-24 | Admin payouts processing | `AdminCampaignPayouts.tsx:276` → `AdminUserDetail.tsx:655` → `process-payout` | `accountingHandler("process")` → RPC `accounting_process_payout` (admin check in handler); payout notifications inserted **by the RPC itself** (`pending-migrations/20261108020000_atomic_accounting.sql:291`) | `wallets`, `payouts`; F-26 | **Working** — request→approve→paid reconciles exactly; concurrent double-request → 1 payout + 2×409 | First audit §5; E1 (amount bug) is on the request side, not processing |
| F-25 | Admin users (role change, ban/unban) | `AdminUsers.tsx:386` → `admin-change-role` / `admin-update-user` | Both functions log to `admin_logs`; last-admin guard in code; banned admin cannot unban self (B-14) | F-27 (logs write-only) | **Working** | First audit §5 (role change, ban/unban; banned clipper locked out of money ops, 403) |
| F-26 | Admin brands queue | `AdminBrands.tsx:194` → approve grants `brand` role via `admin-change-role` | `brand_applications` table; `admin-change-role` | F-30 (brand dead-end after approval) | **Partial** — code-checked; live approve → brand-role grant **not tested** by first audit (no live application) | First audit §4 (not exercised) |
| F-27 | Admin social accounts (verify/revoke) | `AdminSocialAccounts.tsx:265` → `useAdminLogs` (read) + `useCreateAdminLog` (write) | PostgREST `social_accounts` update + `admin_logs` insert | F-33 | **Working** | First audit §5 (admin social revoke/re-verify; creator self-change blocked by P0 trigger) |
| F-28 | Admin assign campaigns to clients | `AdminAssignCampaign.tsx:250` → `useCampaignAssignments.ts` (direct insert/delete, **no edge function**) | PostgREST `campaign_assignments`; RLS is the only gate | — | **Partial** — works via UI; no server-side assignment check on the client review path (see F-32); mutations have no role check in the hook | First audit §4/§7 |
| F-29 | Admin dashboard + refresh-all-views | `AdminDashboard.tsx:431` ("Refresh all views" button, `AdminDashboard.tsx:114`, no confirmation) → `update-all-views` | `update-all-views` (cron-secret **or** admin) | §3 scheduler; F-35 | **Partial** — **B-BE-04 (High): `update-all-views` is unscoped/global** — any run refreshes every submission (first audit: would reverse $102.23 of real Hh earnings); live invocation deliberately not run by first audit | First audit §6.2 B-BE-04; QA-BACKEND-DB T-BE (invocation paths) |
| F-30 | Admin audit trail (admin_logs) | **No viewer UI** — writes only (`useCreateAdminLog` from `AdminSocialAccounts`, `useAdminUsers`; `admin-change-role`, `admin-update-user`, `accounting_process_payout` RPC) | `admin_logs` table; `useAdminLogs.ts` read hook exists but has **no page caller** | — | **Partial** — write side works (A2 fix: money actions now logged per `3ce059f`); read side dead: nobody can read logs in-app | First audit §3/§6 (A2); §8 dead list |
| F-31 | Campaign pause / resume / complete (admin) | `CampaignDetail.tsx` (`canManage` = owner or admin; `useUpdateCampaign` status-only) | Direct `campaigns` UPDATE (money fields stripped client-side only; server guard is `guard_campaign_lifecycle` / `guard_campaign_money_fields` triggers, `20261201080003_fix_b09_campaign_update_guard.sql`) | F-34 (auto-reject on complete) | **Working** — complete triggers auto-reject of pending clips (live-verified by first audit: clip auto-rejected with `auto_rejected: true`) | QA-BACKEND-DB T-BE-03 (live) |

### 2D. Client & brand side

| # | Feature | Frontend entry | Backend | Dependencies | Status | Tested / evidence |
|---|---|---|---|---|---|---|
| F-32 | Client submissions review | `ClientSubmissions` → `ClientCampaignSubmissions` → `ClientUserSubmissions.tsx:354` (Approve via `calculate-earnings`, Reject via `reject-submission`; `canManage` hides buttons for `client_viewer`) | Same money RPCs as F-22 (`accounting_clip`); role gate lives in the RPC | `campaign_assignments` (read, not enforced) | **Unproven** — UI role split correct; **server-side gate for client actors not determinable statically**; page loads any campaign/user from URL params with no assignment check in hook or page. First audit: "needs one live probe: call `calculate-earnings` as `client_viewer`" + probe as client on an unassigned campaign | First audit §1 note 2, §7; QA-CODE-INVENTORY §8 |
| F-33 | Client dashboard / workspace | `ClientDashboard.tsx:70` → `client/ClientCampaignWorkspace.tsx` (assigned-campaign KPIs, ViewsChart, approved-only clips; view-only) | PostgREST `campaign_assignments` + `campaigns` + `submissions` | F-28 | **Partial** — view works; **no error state at all** (`ClientDashboard` — failed query is indistinguishable from "no campaigns assigned") | First audit §9 |
| F-34 | Brand application | `BrandApplication.tsx:214` (Zod form; status screen if application exists) | PostgREST `brand_applications` insert; `useMyBrandApplication` uses `.maybeSingle()` — errors if a user somehow has 2 rows; no duplicate guard in hook | — | **Working** (submit + status view) | First audit §6 (code-checked); live approve untested (F-26) |
| F-35 | Brand post-approval experience | `/dashboard` brand KPIs only (`createdBy: user.id`, spent/views/CPV) — **no `/brand/*` area, no brand sidebar section, no campaign-request flow, no billing UI** | — | F-34, F-36 (dead funding) | **Partial / effectively unbuilt** — an approved brand's only distinct UI is a different KPI row on the shared Dashboard; brands never create campaigns (by design — admin does) | First audit §7 |
| F-36 | Brand launch campaign (self-serve) | `src/pages/Launch.tsx:962` — **ORPHANED**: no route, no import | `useCreateCampaign` → `create-campaign` (admin-only → **server-rejects brands**); balance gate reads `client_balances` (pending deletion) | F-37 (dead funding) | **Dead** — triple-dead: unrouted + server-rejected for its intended user + built on a dropped model | QA-CODE-INVENTORY §2/§8; confirmed present-but-orphaned at HEAD `3ce059f` (`git ls-tree`) |
| F-37 | Client balances + top-up loop | **No reachable UI**: `components/dashboard/ClientBalanceSection.tsx` dead (zero importers); `AdminBalances.tsx` **deleted in `3ce059f`**; `useClientBalance.ts` (`useClientBalance`/`useBalanceTransactions`/`useRequestTopUp`) only called from dead/orphaned code | **No edge function**; tables `client_balances` / `balance_transactions` (+ RPC `admin_adjust_balance`, `ensure_client_balance_row` trigger) | Pending drop migration `supabase/migrations/20261201120000_drop_client_balances.sql` | **Dead** — by design: migration header (2026-12-01) states brands never fund campaigns on-site; money is handled off-site. Tables still exist live (migration header: "NOT applied live… blocked on the separate C-4 duplicate-submissions decision"); types still list them | QA-CODE-INVENTORY §2/§6/§8; this audit re-verified: only callers are `Launch.tsx:73` and `ClientBalanceSection.tsx:29,31` |

### 2E. Platform, lifecycle & content

| # | Feature | Frontend entry | Backend | Dependencies | Status | Tested / evidence |
|---|---|---|---|---|---|---|
| F-38 | Campaign lifecycle / end_date expiry | Admin complete button (F-31); `update-all-views` end_date block | **No trigger, no pg_cron, no live scheduler** (§3). The only completion code is inside `update-all-views` (`supabase/functions/update-all-views/index.ts:457-463`: `active`→`completed` when `end_date` passed; plus below-threshold reversal `:427-456`) — which never runs on this project | §3 (dead cron) | **Partial — B-BE-02 (High, live): campaign with past `end_date` stays `active` and keeps accepting submits** that accrue unpayable estimates; only the approve path refuses expired campaigns (409 "Campaign is closed or paused") | QA-BACKEND-DB T-BE-03/03b (live: ENDDATE campaign, $100 pending estimate, approve 409, manual complete → auto-reject) |
| F-39 | Auto-reject pending on campaign complete | (triggered by F-31/F-38 completion) | Trigger `trg_auto_reject_pending_on_campaign_complete` → `auto_reject_pending_on_campaign_complete()` (`pending-migrations/20261108020000_atomic_accounting.sql:430-431`); sets `auto_rejected: true` | — | **Working** — live-verified: pending clip auto-rejected on manual complete with reason "Campaign ended before review" | QA-BACKEND-DB T-BE-03 (live; corrects prior audits A7/E2E which predated the fix) |
| F-40 | Notifications (bell + realtime) | `notifications/NotificationBell.tsx` (AppLayout) → `useNotifications.ts` (limit 50, newest first; per-item + mark-all-read; realtime subscription; click → `destinationForNotification()`) | `create-notification` edge function; `notifications` table | F-26 (senders, §7) | **Partial** — bell/realtime/read work; senders cover only a subset of events (§7); `brand`-type destination routes to `/admin/brands` (non-admins bounce); no notifications page; no admin view (A6) | First audit §7; E2E §30; §7 below |
| F-41 | Referrals | **None** — no UI, no hook, no function | Table `referrals` (+ `profiles.referral_code`) — zero references outside `types.ts` | — | **Dead** — table with zero code references | QA-CODE-INVENTORY §6/§8; re-verified this audit (`grep referrals` → only `types.ts`) |
| F-42 | Campaign analytics table | **None** — `useCampaignAnalytics.ts` aggregates `submissions` instead | Table `campaign_analytics` — zero readers/writers in `src/` or functions | — | **Dead** — table with zero code references outside `types.ts` | QA-CODE-INVENTORY §6/§8; re-verified |
| F-43 | Clipper stats / tiers | `dashboard/ClipperTierBadge.tsx` displays `profiles.clipper_tier`; Dashboard/Profile show stats | Table `clipper_stats` — zero references in `src/` (only types); writer unknown | — | **Unproven** — badge renders from `profiles`; whether anything writes `clipper_stats` is unknown (no writer found in repo; check live DB writers) | QA-CODE-INVENTORY §6 |
| F-44 | Contact / Terms / Privacy / landing | `Contact.tsx:78`, `Terms.tsx:72`, `Privacy.tsx:77`, `Index.tsx:29` (8 of 11 landing sections live) | Static only | — | **Partial** — Contact has no form/mailto; Terms/Privacy have no version/date and sign-up records no acceptance; landing shows no live campaigns (preview section dead, F-45) | First audit §7 |
| F-45 | Landing sections (dead) | `landing/CampaignsPreviewSection.tsx`, `LaunchCampaignSection.tsx`, `MetricsSection.tsx` — **zero importers** | — | F-36 (Launch copy points at removed `/launch` flow) | **Dead** — never rendered by `Index.tsx` | QA-CODE-INVENTORY §3e; re-verified zero importers |
| F-46 | Onboarding | **None exists** — sign-up → `/dashboard` or `/brand-application`; no profile-completion step, no "link first social account" nudge, no checklist | `ensure_user_setup` runs silently on sign-in | F-14 | **Dead (missing)** — feature absent, not broken code | First audit §2/§7 |
| F-47 | Pagination | **None anywhere** — `components/ui/pagination.tsx` dead (zero importers); no `currentPage`/`pageSize` state in any page; `useAllSubmissions`/`useAllPayouts`/`useAllFinalSubmissions` have **no `.limit()`** (only `useNotifications` 50, `useBalanceTransactions` 50, `useAdminLogs` 100 cap) | — | — | **Partial (scaling cliff)** — fine at current scale (26→41 users); admin lists fetch unbounded rows as the platform grows | First audit §9; verified `.limit(` grep this audit |
| F-48 | Account-deletion processing (admin side) | **None** — Settings writes the request (F-19); no admin page lists or acts on them | Table `account_deletion_requests` — **absent from `types.ts`**; only reference is `Settings.tsx` | — | **Dead** — deletion requests land in a table nobody reads; no workflow, no SLA, no confirmation to the user | First audit §6/§7; re-verified (grep → only `Settings.tsx`) |
| F-49 | Admin-log viewing | **None** — see F-30 | `useAdminLogs.ts` read hook, no page caller | — | **Dead (read side)** — write-only | First audit §6/§8 |

> Status totals across F-01–F-49: **18 working, 20 partial, 8 dead, 3 unproven**. Dead = F-36, F-37, F-41, F-42, F-45, F-46, F-48, F-49. Unproven = F-04 (Discord), F-32 (client server-side gate), F-43 (`clipper_stats` writers). Several "partial" features also contain unproven sub-paths (brand-approve live, avatar UI, CSV export live) — see §9.

### Dead-code appendix (beyond the features above)

All re-verified at HEAD `3ce059f` (zero-importer greps); first audit §8 is the source list, deltas noted:

| Dead item | File | Evidence |
|---|---|---|
| Orphaned page | `src/pages/Launch.tsx` (962 lines) | No route (`App.tsx`), no import |
| Orphaned page | `src/pages/AdminPayouts.tsx` (168 lines) | No route, no import; raw `fetch` to hardcoded `https://ycvgjzbfsatzymqxbdpr.supabase.co/functions/v1/process-payout`; stale NOTE comment (useAllPayouts DOES select `solana_wallet_address`) |
| ~~Orphaned page~~ | ~~`src/pages/AdminBalances.tsx`~~ | **DELTA-1: deleted in `3ce059f`** — no longer present |
| Dead component | `src/components/dashboard/ClientBalanceSection.tsx` | Zero importers |
| Dead landing sections | `landing/CampaignsPreviewSection.tsx`, `LaunchCampaignSection.tsx`, `MetricsSection.tsx` | Zero importers |
| Dead UI primitives (20) | `ui/aspect-ratio, avatar, breadcrumb, calendar, carousel, chart, collapsible, command, context-menu, drawer, form, hover-card, input-otp, menubar, navigation-menu, pagination, radio-group, resizable, toggle-group, skeleton-card` | Zero importers; consequential: `pagination` (F-47), `form` (all forms hand-rolled `useState` + Zod), `calendar` (no date picker; duration is a number input), `table`/`chart` (pages hand-roll divs/charts) |
| Dead hook functions | `useUpdateFinalSubmission`, `useCreateFinalSubmissionReview` (`src/hooks/useFinalSubmissions.ts:247,269`) | Zero callers (reviews are created server-side by `review-final-submission`) |
| Dead hook | `useAdminLogs` read (`src/hooks/useAdminLogs.ts`) | No page caller; only `useCreateAdminLog` mutation used |
| Dead hooks | `useClientBalance` / `useBalanceTransactions` / `useRequestTopUp` (`src/hooks/useClientBalance.ts`) | Only callers dead/orphaned (`Launch.tsx:73`, `ClientBalanceSection.tsx:29,31`) |
| Dormant, not dead | `src/lib/authPause.ts` | Flag `false`, branch inert; kept deliberately as a one-line resume switch (in-file comment) |
| Duplicate import path | `src/components/ui/use-toast.ts` vs `src/hooks/use-toast.ts` | ui file re-exports hooks file; low risk, trap for editors |
| Stale correction | F20 (`useUpdateSubmission`) | Does not exist at any recent HEAD; closed as stale (first audit §10) |

---

## 3. Background jobs & schedulers — the full map

**Finding: there is exactly one scheduler in the repo, and it is dead for this project. There is no pg_cron, no Supabase scheduled function, and no Lovable scheduled task.**

| Scheduler | Definition | Target | Status |
|---|---|---|---|
| GitHub Actions — Daily View Updates | `.github/workflows/update-views-cron.yml:6` — `cron: '0 6 * * *'` (06:00 UTC daily) + `workflow_dispatch`; 3 attempts with backoff; exits 1 after 3 non-200s | **OLD project** — line 30: `https://htkcortbngtlkjkmgbca.supabase.co/functions/v1/update-all-views`, header `x-update-views-token: ${{ secrets.UPDATE_VIEWS_CRON_SECRET }}` (line 32) | **DEAD for `ycvgjzbfsatzymqxbdpr`.** Every scheduled run refreshes the old project's views and never touches this project. This is the root cause of B-BE-02 (no end_date completion) and of stale views on the live project. Fix is a one-line URL change + confirming the secret exists in this repo's Actions secrets — but that is a fix, not this audit. |
| pg_cron | **None.** `grep pg_cron\|cron.schedule` over `supabase/migrations/`, `supabase/pending-migrations/`, `src/`, `scripts/`, `.github/` returns no pg_cron definition; QA-BACKEND-DB confirms `cron.job` does not exist (no pg_cron schema in the DB); no `CREATE EXTENSION` for pg_cron in any migration | — | **Absent.** No in-DB scheduler exists at all. |
| Supabase scheduled / cron triggers | None in `supabase/config.toml` (only `[functions.*] verify_jwt` entries, lines 37–95); no `supabase/functions/*/cron` config | — | **Absent.** |
| Lovable scheduled tasks | None in repo. `.lovable/` contains only `north-star/north-star.md` and `plan/fix-instagram-bio-verification-and-view-tracking-with-apify-2026-09-02.md` (a dated plan doc, not a schedule). No Lovable schedule config file exists in the repo. | — | **None found in repo.** Whether a Lovable-side scheduled task exists in the Lovable dashboard cannot be determined from the repo — needs a dashboard check (flag for parent). |
| Manual trigger (admin button) | `AdminDashboard.tsx:114` — "Refresh all views" → `update-all-views` with no body, no confirmation, toast "All submission views have been updated" | Live project, **unscoped/global** | **Working but dangerous (B-BE-04).** The only live invocation path besides direct API calls. |
| Direct API invocation | Any admin bearer → `POST /functions/v1/update-all-views` | Live project | Working (code path; first audit deliberately did not invoke live) |
| `update-all-views` internal behaviour | `supabase/functions/update-all-views/index.ts`: selects **all** `pending`/`approved` submissions across TikTok/IG/YouTube (lines 337–339, no campaign filter); recomputes views/earnings via `accounting_clip`; reverses below-`min_payout_views` clips on ended/completed campaigns (lines 427–456); marks `active`→`completed` when `end_date` passed (lines 457–463); auth = cron secret **or** admin (`UPDATE_VIEWS_CRON_SECRET`, 2 refs) | — | Code present and correct; **never executes on this project** except via the manual button or direct call, because its only scheduler points at the old project. |

**What has no scheduler at all (and needs one or an explicit manual process):**
- Campaign `end_date` completion (B-BE-02) — only the dead cron's function would do it.
- Stalled-submission cleanup — none; reprocess is manual per-group (F-12) and hangs in browser.
- Notification digests / reminders — none; notifications are event-driven only (§7).
- Any retry/DLQ for failed fetches — none; `process-submission` failures surface as "stalled" with manual reprocess.
- No alerting on cron failure — README notes "There is no separate alerting yet (see audit H-35)"; a failed Actions run is only visible in the Actions tab.

**Background triggers (DB, not schedulers) — complete list from migrations:**

| Trigger | On | Purpose | Live? |
|---|---|---|---|
| `on_auth_user_created` | `auth.users` INSERT | `handle_new_user()` — profile + default `creator` role | Yes (first audit) |
| `update_*_updated_at` | `profiles`, `campaigns`, `submissions`, `wallets`, `brand_applications`, `social_accounts`, `client_balances`, `final_submissions` | `updated_at` maintenance | Yes |
| `guard_campaign_lifecycle` | `campaigns` UPDATE | Blocks non-admin reopen of completed campaigns; owner-transfer guard (`20261201080003_fix_b09_campaign_update_guard.sql:23-63`) | Yes |
| `guard_campaign_money_fields` | `campaigns` | Blocks direct money-field writes | Yes |
| `guard_direct_money_write` | `submissions`, `wallets`, `payouts`, `campaigns`, `final_submissions` | Accounting guard — money only via RPCs (`pending-migrations/20261108020000_atomic_accounting.sql:398-402`) | Yes |
| `guard_final_submission_insert` / `guard_final_submission_resubmit` | `final_submissions` | Resubmit guard (MAX attempts) | Yes |
| `guard_social_account_verification` | `social_accounts` | Blocks creator self-change of `verified` | Yes (P0, live-verified) |
| `guard_profile_trust_fields` | `profiles` | Blocks self-edit of trust fields (tier, email/referral) | Yes |
| `trg_auto_reject_pending_on_campaign_complete` | `campaigns` status → `completed` | Auto-rejects pending clips, `auto_rejected: true` (F-39) | Yes (live-verified) |
| `release_campaign_reservation_on_complete` / `_on_delete` | `campaigns` | Releases reserved budget (B-04) | Yes; slated for removal by drop migration |
| `ensure_client_balance_row` | `profiles` | Auto-creates `client_balances` row | Yes; slated for removal by drop migration |

**Repo-vs-live migration drift (flag, not a fix):** `supabase/pending-migrations/20261108020000_atomic_accounting.sql` defines the live accounting RPCs (`accounting_clip`, `accounting_request_payout`, `accounting_process_payout`, `accounting_review_final`, `campaign_accepted_spend`) and triggers that the first audit verified live — but the file still sits in `pending-migrations/`, so the repo's migration state does not reflect the live DB. A future `supabase db push` could re-apply or conflict. Separately, `supabase/migrations/20261201120000_drop_client_balances.sql` lives in `migrations/` yet its own header says "NOT applied live by this file… blocked on the separate C-4 duplicate-submissions decision" — and `types.ts` still lists both tables, consistent with not-applied. Both files' locations mislead about live state.

---

## 4. Third-party integrations — complete matrix

### 4A. Views / verification ladder (the money path)

All fetch/verify functions try **Amplify's own views-scraper API first**, then fall back to a provider API. Documented in `supabase/functions/_shared/scraper-api.ts` (header comments): scraper runs yt-dlp + Scrapling + headless Chromium; single-threaded server-side (one scrape at a time); IG jobs go async (`/scrape-async` + polling, 150s deadline — sync reply cut off at ~17s by the tunnel); IG views from the reels grid are **rounded display values** (`approximate: true`); YouTube channel bios cannot be served by the scraper (yt-dlp bot-blocked; Scrapling has no channel bios) — fails fast to YouTube Data API.

| Integration | Used by (edge function) | Secrets (Supabase dashboard, never in repo) | Fallback order | Status / notes |
|---|---|---|---|---|
| **Views-scraper API** (Amplify's own service) | `fetch-tiktok-views`, `fetch-instagram-views`, `fetch-youtube-views`, `fetch-social-profile`, `verify-tiktok-bio`, `verify-instagram-bio`, `verify-youtube-bio` (via `_shared/scraper-api.ts`) | `SCRAPER_API_URL`, `SCRAPER_API_KEY` (header `X-API-Key`) | First everywhere; missing config → helper returns null, caller falls through (must never break a fetch another method could serve) | **Working** — first audit: scraper healthy at audit start; E2E IG fetch 47s; 10/10 concurrent IG fetches 200 with real counts |
| **Apify** | `fetch-instagram-views` (fallback), `fetch-social-profile` (fallback), `verify-instagram-bio` (primary per code) | `APIFY_API_TOKEN` | After scraper | Working (code + first audit) |
| **SocialCrawl** | `fetch-instagram-views`, `verify-instagram-bio` | `SOCIALCRAWL_API_KEY` | After Apify/scraper | Working (code) |
| **ReefAPI** | `fetch-tiktok-views` (fallback), `fetch-social-profile`, `verify-tiktok-bio` (fallback) | `REEF_API_KEY` | After scraper | Working (code) |
| **YouTube Data API v3** | `fetch-youtube-views`, `fetch-social-profile`, `verify-youtube-bio` (fallback after scraper fails fast) | `YOUTUBE_API_KEY` (free quota) | After scraper | Working (code); quota exhaustion is an unmonitored failure mode (no alerting — see §3) |

Secret inventory (all `Deno.env.get` refs in `supabase/functions/`): `SUPABASE_URL` ×10, `SUPABASE_SERVICE_ROLE_KEY` ×9, `SUPABASE_ANON_KEY` ×5, `SUPABASE_PUBLISHABLE_KEY` ×3, `YOUTUBE_API_KEY` ×3, `REEF_API_KEY` ×3, `UPDATE_VIEWS_CRON_SECRET` ×2, `INSTAGRAM_API_KEY` ×2, `APIFY_API_TOKEN` ×2, `TIKTOK_API_KEY` ×1, `SOCIALCRAWL_API_KEY` ×1, `SCRAPER_API_URL` ×1, `SCRAPER_API_KEY` ×1, `METRICS_SIGNING_KEY` ×1 (H-04 assertion signing/verification, `_shared/security.ts`). Full per-secret breakage table: `docs/SECRETS.md` (incl. "degrade silent" vs "fail loud" per secret). `TIKTOK_API_KEY`/`INSTAGRAM_API_KEY` are referenced by `update-all-views` only (its TikTok/IG refresh paths) — the per-clip fetch functions use the scraper + provider tokens above, not these keys.

### 4B. Auth providers

| Provider | Entry | Backend | Status |
|---|---|---|---|
| Email + password | `Auth.tsx` | Supabase Auth (F-01/F-02) | Working, SMTP-limited |
| Google | `Auth.tsx:302` → Lovable broker `src/integrations/lovable/index.ts` (`@lovable.dev/cloud-auth-js`) | Lovable cloud-auth → Supabase Auth | Working (user-confirmed live) |
| Discord | `Auth.tsx:345` direct `supabase.auth.signInWithOAuth` | Supabase Auth Discord provider (needs Discord app client ID/secret enabled) | Unproven (F-04) |
| Apple | Broker supports it (`lovable/index.ts` types `google \| apple`) | Lovable broker | **Dead** — no Apple button in `Auth.tsx`; broker capability unused |
| Microsoft | Mentioned in Auth.tsx comment (broker supports google/apple/microsoft) | Lovable broker | **Dead** — no button; comment-only |

### 4C. Storage buckets

| Bucket | Defined in | Used by | Public? | Status |
|---|---|---|---|---|
| `avatars` | Migration (insert into `storage.buckets` + owner-scoped RLS policies) | `Profile.tsx:119-121` upload + `getPublicUrl` | Yes (public) | Working (code); UI use not live-tested |
| `campaign-images` | Migration | `AdminCreateCampaign.tsx:285-316` upload/remove; `Launch.tsx:289-320` (orphaned copy) | Yes | Working |
| `final-submissions` | Migration (`INSERT … VALUES ('final-submissions','final-submissions', true)`, owner-scoped insert, public select, admin ALL) | `useFinalSubmissions.ts:313` upload; `FinalSubmissionForm.tsx:29` signed URL; `AdminFinalReviews.tsx:183` signed URL (3600s) | Yes (public) | Working; **note:** screenshots are publicly readable by URL — by design for admin review, but combined with B-BE-01 (no server enforcement) the verification asset is both optional and public |

### 4D. Other services

| Service | Use | Status |
|---|---|---|
| Supabase Auth / PostgREST / Realtime / Storage / Edge Functions | Entire backend (`client.ts` hardcoded `https://ycvgjzbfsatzymqxbdpr.supabase.co`, publishable key `sb_publishable_TbCt03zCsCsrwjqCWG-HNA…`) | Working. **Config drift:** `client.ts` deliberately ignores Lovable-injected env vars (comment: Lovable's integration still points at the OLD project and Lovable publish does not update edge functions; agent out of Lovable credits) — the hardcoded override is load-bearing. |
| Lovable hosting / deploy | Frontend hosting + build (`amplifyclipping.lovable.app`); `vite.config.ts` uses `lovable-tagger` in dev mode only; `@lovable.dev/vite-plugin-dev-server-bridge` + `hmr-gate` in devDeps | Working (live bundle served). Deploy path is Lovable publish; no static-host fallback configured. |
| GitHub Actions | CI (`ci.yml`) + daily cron (`update-views-cron.yml`) | CI working (assumed; see §6 — suite passes locally); cron dead for this project (§3) |
| Neon / other DBs | None in this repo | N/A — the Amplify bot's Neon DB is a separate project; do not mix (standing boundary) |

---

## 5. Environment / deployment config

| Item | File / location | Value / finding | Status |
|---|---|---|---|
| Supabase project (client) | `src/integrations/supabase/client.ts` | Hardcoded `ycvgjzbfsatzymqxbdpr` URL + publishable key; Lovable env vars deliberately ignored (see §4D) | Working, load-bearing override |
| Supabase project (CLI config) | `supabase/config.toml:1` | **`project_id = "htkcortbngtlkjkmgbca"` — the OLD project** | **Dead-wrong config (footgun).** `supabase link`/deploy from this repo with default linkage targets the old project. Also `README.md:69` still documents `supabase link --project-ref htkcortbngtlkjkmgbca`, and `README.md:17` names the old project. `set_secrets.py:8` also points at an even older ref `okkdpeoykzkunkqiback`. Only `deploy_functions.py:23` (`TARGET = "ycvgjzbfsatzymqxbdpr"`) and `set_target_secrets.py:18` point at the live project. |
| Edge-function auth config | `supabase/config.toml:37-95` | Explicit `[functions.*] verify_jwt` for all 20 functions; `false` everywhere except `request-payout` (`true`); in-code auth via `authenticateRequest()` (`_shared/security.ts`) — deliberate, documented (B-12 comment block, lines 3–36) | Working by design; enforced by CI check (§6) |
| Vite config | `vite.config.ts` | `react()` (SWC), `componentTagger` in dev only, `@` → `./src`, dev server `::` :8080; **no `manualChunks`** — deliberate after L-3 (vendor split caused a circular-import black page) | Working |
| Build precheck | `package.json` `prebuild` → `scripts/check-supabase-env.mjs` | Warns (does not fail) when `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` missing, unless `CHECK_SUPABASE_ENV_STRICT=1`; app falls back to a placeholder client so public pages render (AGENTS.md decision) | Working by design |
| Node engines | `package.json` | `node >= 24`; CI uses Node 24 | Working |
| Deploy scripts (repo) | `deploy_functions.py` (target `ycvgjzbfsatzymqxbdpr`), `supabase_cli.sh`, `set_target_secrets.py` (target `ycvgjzbfsatzymqxbdpr`), `set_secrets.py` (**stale ref** `okkdpeoykzkunkqiback`) | Mixed: two scripts correct, one stale, `config.toml` + README stale | **Partial** — deploy path has three different project refs across files; only the two `*_target_*` scripts + `deploy_functions.py` agree with live |
| Lovable deploy | Lovable publish (no config file in repo; `.lovable/` has only a north-star doc + one dated plan) | Frontend deploys via Lovable; edge functions are **not** updated by Lovable publish (per `client.ts` comment) — functions deploy via Supabase CLI/dashboard | Working, split-brain deploy (frontend via Lovable, functions via CLI) |
| Secrets management | Supabase dashboard (edge-function secrets) + GitHub repo secrets (Actions cron secret); `docs/SECRETS.md` inventory; **no secrets in repo** (verified: secret names only, values via `Deno.env.get`) | `UPDATE_VIEWS_CRON_SECRET` must match in **both** places; rotation means updating both at once | Working as documented; rotation risk noted in docs |
| Staging / envs | None | One project, one deployed frontend, no staging project (`README.md:17`) | **Gap** — no staging; every change is production. First audit notes this as the reason `verify_jwt` cannot be flipped per-function (B-12). |
| Migrations | `supabase/migrations/` (51 files per first audit) + `supabase/pending-migrations/20261108020000_atomic_accounting.sql` | Repo-vs-live drift (§3): accounting file "pending" but live; drop-balances file in `migrations/` but header says not applied live | **Partial** — migration state does not reflect the live DB |

---

## 6. Existing tests & CI

### 6.1 CI

`.github/workflows/ci.yml` — on every push + pull request, Node 24: `npm ci` → `npm test` → `npx tsc -b` → `npm run lint` → `npm run build`. No deploy step; no E2E/browser step; no coverage gate; no secret scanning step. The auth check (`scripts/check-edge-auth.mjs`) is **not** invoked by `ci.yml` directly — verify whether it is wired via another step: it is documented as "Run in CI" in its header, but `ci.yml` as read contains only the five steps above. **Flag:** if `check-edge-auth.mjs` is not actually run in CI, the B-12 guard (every function has an explicit config entry + in-code auth, no wildcard CORS except `update-all-views`) is unenforced. Parent should confirm the wiring.

### 6.2 Test suite — 8 vitest files, 42 tests, all passing at HEAD

Ran during this audit (`npm test`, vitest 3.2.7, ~3.8s): **8 files passed, 42 tests passed, 0 failed.**

| File (lines) | Tests | What it covers (imports) | Status |
|---|---|---|---|
| `tests/acceptedBudget.test.ts` (43) | 3 | `calculateAcceptedBudgetChange` (`supabase/functions/_shared/accepted-budget.ts`) — accepted-only spend math | Pass |
| `tests/campaignRequirements.test.ts` (31) | 5 | `getMissingCaptionRequirements`, `isBioLinkRequirementSatisfied` (`src/lib/campaignRequirements.ts`) — caption + bio-link rules | Pass |
| `tests/cors.test.ts` (40) | 3 | Scoped CORS origins (`supabase/functions/_shared/cors.ts`, B-23) | Pass |
| `tests/money-paths.test.ts` (183) | 16 | `reconcileCampaignEarnings`, `availableBalance`, `approvedOnlyTotals`/`sumApprovedSpend`, `validatePayoutDestination`, view-refresh counting (`src/lib/earnings.ts`, `src/lib/payoutValidation.ts`, `src/hooks/useCampaigns.ts`) | Pass |
| `tests/rateLimit.test.ts` (32) | 3 | `checkRateLimit`/`resetRateLimits` (`supabase/functions/_shared/rate-limit.ts`, B-11 fetch-views rate limit) | Pass |
| `tests/rolePriority.test.ts` (22) | 3 | `pickPrimaryRole` (`src/lib/roles.ts`, B-22) | Pass |
| `tests/securitySql.test.ts` (103) | 5 | Reads migration SQL as text: accounting fixes (B-05, B-15), idempotency scoping (B-18), reserved-budget release (B-04), edge-function auth CI check (B-12) | Pass |
| `tests/uploadValidation.test.ts` (50) | 4 | Upload validation (`src/lib/uploadValidation.ts`, B-17) | Pass |

### 6.3 What is NOT covered by any test

- **No component / page tests** (no React Testing Library, no jsdom tests for any of the 82 components or 35 pages).
- **No edge-function HTTP/integration tests** — no test invokes any of the 20 functions over HTTP, with a DB, or with mocked Supabase. All function behaviour is covered only indirectly via pure-helper unit tests (accepted-budget, rate-limit, CORS) and SQL-text assertions (`securitySql.test.ts` reads migration files as strings — it asserts the SQL *contains* the fix, not that the DB *behaves* that way).
- **No RLS / policy tests** — the strongest security property (cross-user isolation) has zero automated coverage; it was proven only by the first audit's live probes (107 security tests, 104 pass).
- **No E2E / browser tests** — no Playwright/Cypress; the E2E report (`E2E-TEST-REPORT.md`) is a manual live run, not a suite.
- **No tests for:** `useSubmissions` submit engine (incl. the B-CRIT-01 hang path), `process-submission` assertion flow, `update-all-views` completion/reversal logic, `create-notification` preference filtering, `accounting_*` RPC behaviour, `ensure_user_setup`, notification senders, campaign-requirement enforcement gaps (platforms/min_payout_views), or the cron workflow YAML (no test asserts the cron URL matches the live project — the §3 dead-cron bug is exactly the class of error no test catches).
- **No test asserts `supabase/config.toml` `project_id` matches the client URL** — the §5 footgun is uncaught by CI.
- **No coverage threshold** — `vitest run` passes with the current 42 tests; regressions in untested areas pass CI silently.

---

## 7. Notification system — end to end

### 7.1 The pipe (working)

- **Store:** `notifications` table (`id, user_id, type, title, message, related_id, read, created_at`) — `types.ts:496`.
- **Write path:** `create-notification` edge function (`supabase/functions/create-notification/index.ts`, 133 lines). Auth: `authenticateRequest()` + service-role bearer allowed (server-to-server). Validation: `user_id`/`type`/`title`/`message` required; `related_id` must be a UUID if present (line 37). **Preference filter (H-2):** maps type → profile column (`src/lib/notifications.ts: preferenceColumnForType` — `payout*` → `payout_notifications`; `submission*`/`final_submission*` → `submission_notifications`; else `email_notifications`) and skips the insert when the recipient opted out (lines 81–92). Ownership checks per type (lines 44–66).
- **Read path:** `useNotifications.ts` — list (limit 50, newest first), `useUnreadCount`, `useMarkAsRead`, `useMarkAllAsRead`, realtime insert subscription. Bell: `NotificationBell.tsx` in `AppLayout`; click navigates via `destinationForNotification()` (`src/lib/notifications.ts`).
- **Settings:** 3 toggles in `Settings.tsx` (email / submission / payout), persisted to `profiles`, optimistic update + revert-on-error.

### 7.2 Event → sender map (the gap)

Only **2 call sites** in the entire codebase invoke `create-notification`. Every other supported type is authorized by the function but never sent — except payout events, which are inserted **directly by the RPC** (bypassing `create-notification` and therefore bypassing the preference filter — see note).

| Event | Type string | Sender (code) | Status |
|---|---|---|---|
| Clip submitted → pending | `submission_pending` | `process-submission/index.ts:336-348` (creator, self) | **Working** — sent |
| Clip processed (auto-approved path) | `earnings_updated` | `process-submission/index.ts:340` (same block; `targetStatus !== "pending"`) | **Working** — sent, but only on the auto-approve path inside process-submission |
| Final review approved | `final_submission_approved` | `AdminFinalReviews.tsx:105-117,139` (admin → creator; failure toasts a warning, review still stands — L-5/F-04) | **Working** — sent |
| Final review rejected | `final_submission_rejected` | `AdminFinalReviews.tsx:161` (same `notifyClipper` helper) | **Working** — sent |
| Payout approved | `payout_approved` | **RPC direct insert** — `accounting_process_payout` in `pending-migrations/20261108020000_atomic_accounting.sql:291` (`INSERT INTO public.notifications … 'payout_'||p_action`) | **Working (via RPC)** — but bypasses `create-notification`, so the recipient's `payout_notifications` preference is **not** honoured for these rows (the H-2 filter lives in the function, not the RPC). Also note the function authorizes `payout_approved`/`payout_paid`/`payout_rejected` for admin callers (lines 65–66) — a second, unused path to the same types. |
| Payout marked paid | `payout_paid` | Same RPC insert (same line) | **Working (via RPC)** — same preference-bypass note |
| Payout rejected | `payout_rejected` | Same RPC insert (same line; also performs campaign disqualification side-effects) | **Working (via RPC)** — same preference-bypass note |
| Clip approved (admin/client review) | `submission_approved` | **NONE** — authorized in `create-notification/index.ts:52-56` (checks `submission.status === "approved"`), but `calculate-earnings` / `AdminUserSubmissions` / `ClientUserSubmissions` never invoke it; `accounting_clip` has no notification insert | **Dead (UI-only type)** — the most important creator feedback loop is silent. First audit T-BE-08a FAIL (live: notifications before/after approve identical, `submission_pending` ×2). Creator must re-open My Submissions to learn the outcome. |
| Clip rejected | `submission_rejected` | **NONE** — authorized (lines 52–56, checks `status === "rejected"`), never invoked; `reject-submission` / review pages never call it | **Dead (UI-only type)** — same T-BE-08a finding |
| Payout requested | `payout_requested` | **NONE** — authorized (line 44, self-request path), but `accounting_request_payout` has no notification insert and `useRequestPayout` (`useWallet.ts`) never calls `create-notification` | **Dead (UI-only type)** — QA-BACKEND-DB T-BE-08 (live) |
| Campaign assigned | `campaign_*` (destination routing exists) | **NONE** — no sender; `destinationForNotification` routes `campaign*` → `/campaigns/:id`, but no code ever creates a campaign-type notification | **Dead (UI-only routing)** — destination code without any event |
| Brand application events | `brand_*` (destination routing exists) | **NONE** — no sender; destination routes `brand*` → `/admin/brands` | **Dead (UI-only routing)** — and the destination is admin-only, so a non-admin recipient clicking it bounces to `/dashboard` |

**Summary:** of 11 notification event types the system understands, **7 have senders** (`submission_pending`, `earnings_updated`, `final_submission_approved`, `final_submission_rejected`, `payout_approved`, `payout_paid`, `payout_rejected`) and **4 are UI-only** (`submission_approved`, `submission_rejected`, `payout_requested`, plus campaign/brand routing with no events at all). Two of the seven (payout trio) bypass the preference filter by writing directly from the RPC. No notification exists for: clip approve/reject (the creator's core feedback), payout request, campaign assignment, brand application submitted/approved/rejected, social account verified/revoked, campaign paused/completed/expired, or admin actions on the user's account. No notifications page; no admin view of notifications (A6); bell is the only surface.

---

## 8. Biggest gaps (ranked, for the parent)

1. **The only scheduler is dead for this project (§3).** GitHub cron `0 6 * * *` POSTs to the old project `htkcortbngtlkjkmgbca`; no pg_cron, no Supabase schedule, no Lovable schedule found in repo. Consequence is live and High: campaigns never auto-complete on `end_date` (B-BE-02), views never refresh on schedule, and the only end_date-completion code in the codebase never executes. One-line URL fix + secret check — but it is a fix, flagged here only.
2. **Clip approve/reject sends no notification (§7).** The types are authorized, the UI routes them, nothing sends them — live-confirmed (T-BE-08a). The creator's core feedback loop is silent.
3. **The money core's blind spots are all server-side enforcement gaps, already live-proven:** B-CRIT-01 (browser submit hangs — the core creator journey), E1 (payout amount ignored), B-BE-01 (screenshots unenforced), B-BE-04 (unscoped global refresh-all). This workstream adds no new live proof; it maps them to their exact code locations for the fix workers.
4. **Client-side authorization is unproven (§1/F-32).** A client can address any campaign/user via URL; the RPC-side gate for client actors was not determinable statically. One live probe as `client_viewer` on an unassigned campaign decides whether this is a privilege-escalation hole. This is the single highest-value unproven item.
5. **Deploy/config drift (§5).** Three different Supabase project refs across `config.toml` / README / `set_secrets.py` vs the live `ycvgjzbfsatzymqxbdpr`; no staging; frontend (Lovable) and functions (CLI) deploy through different paths; the client hardcodes the project because Lovable's integration still points at the old project. A CLI deploy from this repo as-is targets the wrong project.
6. **Tests cover helpers, not behaviour (§6).** 42/42 unit tests pass, but there is zero automated coverage of RLS, edge-function HTTP behaviour, the submit engine, the notification senders, the cron URL, or the config project_id — every High defect in the first audit lives in exactly those untested areas. `check-edge-auth.mjs` may not even run in CI (not in `ci.yml` as read).
7. **Dead surface is large but mostly harmless — except the funding system.** 2 orphaned pages, 3 dead landing sections, 20 dead UI primitives, 3 dead hook functions, 3 dead tables, 2 dead features (referrals, campaign analytics) — plus the brand-funding/top-up loop, which is dead on both ends while its tables, hooks, and 962-line orphaned page remain. The drop migration that would delete the tables is itself in limbo (file in `migrations/`, header says not applied live).

## 9. Untested / unproven list (for the live-test workers)

From the first audit + this inventory — do not assume working:

- F-04 Discord sign-in (provider enablement on new project)
- F-32 client approve/reject as `client_viewer` and as `client_admin` on an **unassigned** campaign (highest value)
- F-26 brand-application approve → `brand` role grant (live)
- F-38/F-03 end_date expiry over time (no scheduler to test; manual-complete path verified, auto path dead by construction)
- F-15 avatar upload UI; F-20 CSV export download; F-07 reset-password with a real recovery email (blocked on SMTP)
- F-43 `clipper_stats` writers (check live DB)
- `update-all-views` live invocation (deliberately not run — unscoped, global blast radius; needs a scoped/dry-run decision first)
- Last-admin guard live test (would require deleting/banning an admin — do not run without Ramon's say-so)
- YouTube positive submit path (no verified YouTube account for a test clipper in the first audit)
- Mobile/responsive layout (first audit: desktop viewport only)
- Whether a Lovable-side scheduled task exists (dashboard check, not repo-verifiable)
- Whether `scripts/check-edge-auth.mjs` actually runs in CI (not in `ci.yml` as read)

---

## Appendix — evidence index (file:line)

- Routes/guard: `src/App.tsx:70-212`; `src/lib/roles.ts:34,46-55,68`; `src/lib/authPause.ts` (`AUTH_PAUSED=false`)
- Cron: `.github/workflows/update-views-cron.yml:6,30,32`; CI: `.github/workflows/ci.yml`
- Config drift: `supabase/config.toml:1,37-95`; `src/integrations/supabase/client.ts` (hardcoded `ycvgjzbfsatzymqxbdpr`); `README.md:17,69,83-87`; `deploy_functions.py:23`; `set_secrets.py:8`; `set_target_secrets.py:18`
- Scheduler internals: `supabase/functions/update-all-views/index.ts:337-339,427-463`; triggers: `supabase/migrations/20261201080003_fix_b09_campaign_update_guard.sql:23-63`; `supabase/pending-migrations/20261108020000_atomic_accounting.sql:291,398-402,430-431`
- Notifications: `supabase/functions/create-notification/index.ts:33-37,44-66,81-92,105`; `supabase/functions/process-submission/index.ts:336-348`; `src/pages/AdminFinalReviews.tsx:105-117,139,161`; `src/lib/notifications.ts`; `src/hooks/useNotifications.ts:56` (limit 50)
- Dead code: `src/pages/Launch.tsx`, `src/pages/AdminPayouts.tsx`; `src/components/dashboard/ClientBalanceSection.tsx`; `src/hooks/useFinalSubmissions.ts:247,269`; `src/hooks/useClientBalance.ts`; `src/hooks/useAdminLogs.ts`
- Tests: `tests/*.test.ts` (8 files, 42 tests — run this audit, all pass); `scripts/check-edge-auth.mjs`; `scripts/check-supabase-env.mjs`
- First-audit sources built on: `QA-AUDIT-REPORT.md` (§1-§6, B-CRIT-01, E1, B-BE-01–04), `QA-BACKEND-DB.md` (T-BE-01/03/08), `QA-CODE-INVENTORY.md` (§1–§11)
