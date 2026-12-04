# QA Code + Feature Inventory — Apex Clip Scale (Amplify Clipping)

- Date: 2026-12-03 (IST)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`, repo `~/workspace/apex-site-fix`
- Method: **static inventory only** — no code fixed, no deploy, no DB change, no test data, no live tests, Ramon's account not used. All code findings are anchored to the **committed code at git HEAD `5789a69`** ("Recreate backend on fresh Supabase project ycvgjzbfsatzymqxbdpr") and to the live bundle (verified below), **not** to the working tree.
- Prior reports read first and NOT redone: `AUDIT-USER-SIDE.md`, `AUDIT-ADMIN-SIDE.md`, `E2E-TEST-REPORT.md`. This report extends them; where a prior finding is wrong or stale at HEAD it is corrected in §10.

## Version anchor — READ THIS FIRST

- **Live bundle verified by this agent (2026-12-03 ~10:30 IST):** `GET https://amplifyclipping.lovable.app/` → HTTP 200, references `assets/index-DBjbrHEB.js`; that file fetched → HTTP 200, 1,418,390 bytes, **md5 `beca60198165a0167c4dbb3a562fc32f`** — matches the anchor exactly. The bundle contains the new project URL `ycvgjzbfsatzymqxbdpr.supabase.co`.
- **Working tree was DIRTY during this inventory** — a separate fix subagent was editing it concurrently. `git status --short` at inventory time:
  - Modified: `src/pages/AdminCampaignPayouts.tsx`, `src/pages/Campaigns.tsx`, `supabase/functions/_shared/accounting-handler.ts`, `supabase/functions/_shared/scraper-api.ts`, `supabase/functions/_shared/security.ts`, `supabase/functions/fetch-instagram-views/index.ts`, `supabase/functions/fetch-social-profile/index.ts`, `supabase/functions/fetch-tiktok-views/index.ts`, `supabase/functions/fetch-youtube-views/index.ts`, `supabase/functions/process-submission/index.ts`, `supabase/pending-migrations/20261108020000_atomic_accounting.sql`
  - Deleted: `src/pages/AdminBalances.tsx` (the fix agent is deleting the dead page from A4 — at HEAD it still exists; see §2/§8)
  - Untracked (audit/work files, not code): `AUDIT-ADMIN-SIDE.md`, `E2E-TEST-REPORT.md`, `RECREATE-REPORT.md`, `deploy_functions.py`, `recreate_id_mapping.json`, `recreate_migrate.py`, `restore_social_codes.py`, `set_target_secrets.py`, `supabase/deno.lock`, `supabase_cli.sh`
  - All findings below were taken from a `git archive HEAD` export (`/tmp/apex-head`), so **none of them reflect the uncommitted fix work**. If a finding below looks already-fixed in the working tree, that is the fix agent's doing, not HEAD.
- **Live-bundle cross-check:** the strings `AdminBalances`, `/admin/balances`, `/launch`, `Launch` do **not** occur in the live bundle — consistent with §8 (both pages are dead at HEAD and tree-shaken out). The guest-browsing banner text ("browsing as a guest") also does **not** occur in the live bundle — the auth pause is off (§1, note 3).
- **Stale identifier in the repo (not live):** `supabase/config.toml` still says `project_id = "htkcortbngtlkjkmgbca"` (the OLD Lovable project) even though the committed client (`src/integrations/supabase/client.ts`) hardcodes the new `ycvgjzbfsatzymqxbdpr` URL/key. The config project_id is only used by the Supabase CLI deploy target — a deploy run from this repo with default CLI linkage would target the wrong project. Worth fixing (one line), not a runtime bug.

## Counts (at HEAD)

| Area | Count |
|---|---|
| Routes (`<Route>` in `src/App.tsx`) | **35** (34 paths + `*` catch-all) |
| Pages (`src/pages/*.tsx`) | **36** |
| Components (`src/components/`) | **82** files (53 `ui/` primitives + 29 others; task brief said 81 — actual 82) |
| Hooks (`src/hooks/`) | **20** files |
| Edge functions (`supabase/functions/`, excl. `_shared`) | **20** (task brief said 19 — the 20th is `fetch-social-profile`, missed in prior counts) |
| Shared edge helpers (`supabase/functions/_shared/`) | 8 files |
| Lib modules (`src/lib/`) | 12 |
| DB migrations applied (repo) | 51 files; plus 1 pending (`pending-migrations/20261108020000_atomic_accounting.sql`) |
| Tables in generated types (`src/integrations/supabase/types.ts`) | 19 (`admin_logs`, `balance_transactions`, `brand_applications`, `campaign_analytics`, `campaign_assignments`, `campaigns`, `client_balances`, `clipper_stats`, `final_submission_reviews`, `final_submissions`, `notifications`, `payouts`, `profiles`, `referrals`, `social_accounts`, `submissions`, `user_roles`, `wallets` + RPCs `ensure_user_setup`, `get_user_role`, `has_role`, `upgrade_user_role`) |

---

## 1. Routes — `src/App.tsx` (35)

Guard model: `ProtectedRoute` (no `allowedRoles`) = any signed-in user, any role. `allowedRoles={ADMIN_ROLES}` = `admin` + `platform_admin`. `allowedRoles={CLIENT_ROLES}` = `client_admin` + `client_manager` + `client_viewer`. Wrong role on a gated route → silent redirect to `/dashboard` (no "access denied" message). No session → redirect to `/auth` (with `state.from`). `AUTH_PAUSED` in `src/lib/authPause.ts` is **`false`** at HEAD and the guest-browsing branch is inert; admin/client routes were never pausable anyway. Admin pages are `React.lazy` code-split; user pages are statically imported.

| # | Path | Page | Guard | Guard correct? |
|---|---|---|---|---|
| 1 | `/` | Index (landing) | public | Yes |
| 2 | `/index` | → redirect `/` | public | Yes |
| 3 | `/auth` | Auth | public | Yes |
| 4 | `/terms` | Terms | public | Yes |
| 5 | `/privacy` | Privacy | public | Yes |
| 6 | `/contact` | Contact | public | Yes |
| 7 | `/reset-password` | ResetPassword | public | Yes — see §7 note (relies on recovery session) |
| 8 | `/brand-application` | BrandApplication | any signed-in role | Yes (any role may apply; brand role is the *outcome*, not a prerequisite) |
| 9 | `/dashboard` | Dashboard | any signed-in role | Yes — role-adaptive inside (creator vs brand KPIs) |
| 10 | `/campaigns` | Campaigns | any signed-in role | Yes |
| 11 | `/campaigns/:id` | CampaignDetail | any signed-in role | Mostly — see note 1 |
| 12 | `/profile` | Profile | any signed-in role | Yes |
| 13 | `/earnings` | Earnings | any signed-in role | Yes (creator payout flow; other roles see empty states) |
| 14 | `/my-submissions` | MySubmissions | any signed-in role | Yes |
| 15 | `/my-submissions/:campaignId` | MySubmissionClips | any signed-in role | Yes |
| 16 | `/social-accounts` | SocialAccounts | any signed-in role | Yes |
| 17 | `/settings` | Settings | any signed-in role | Yes |
| 18 | `/admin` | AdminDashboard | ADMIN_ROLES | Yes |
| 19 | `/admin/submissions` | AdminSubmissions | ADMIN_ROLES | Yes |
| 20 | `/admin/submissions/:campaignId` | AdminCampaignSubmissions | ADMIN_ROLES | Yes |
| 21 | `/admin/submissions/:campaignId/user/:userId` | AdminUserSubmissions | ADMIN_ROLES | Yes |
| 22 | `/admin/payouts` | AdminCampaignPayouts | ADMIN_ROLES | Yes (campaign list) |
| 23 | `/admin/payouts/campaign/:campaignId` | AdminCampaignPayouts | ADMIN_ROLES | Yes (same component, participant list) |
| 24 | `/admin/payouts/campaign/:campaignId/user/:userId` | AdminUserDetail | ADMIN_ROLES | Yes |
| 25 | `/admin/brands` | AdminBrands | ADMIN_ROLES | Yes |
| 26 | `/admin/social-accounts` | AdminSocialAccounts | ADMIN_ROLES | Yes |
| 27 | `/admin/users` | AdminUsers | ADMIN_ROLES | Yes |
| 28 | `/admin/create-campaign` | AdminCreateCampaign | ADMIN_ROLES | Yes |
| 29 | `/admin/assign-campaigns` | AdminAssignCampaign | ADMIN_ROLES | Yes |
| 30 | `/admin/final-reviews` | AdminFinalReviews | ADMIN_ROLES | Yes |
| 31 | `/client` | ClientDashboard | CLIENT_ROLES | Yes |
| 32 | `/client/submissions` | ClientSubmissions | CLIENT_ROLES | Yes |
| 33 | `/client/submissions/:campaignId` | ClientCampaignSubmissions | CLIENT_ROLES | Yes |
| 34 | `/client/submissions/:campaignId/user/:userId` | ClientUserSubmissions | CLIENT_ROLES | Yes — see note 2 |
| 35 | `*` | NotFound | public | Yes |

**Route-guard notes:**
1. **`/campaigns/:id` is role-open by design, with in-page gating.** The Submit tab renders for any role while the campaign is `active` (the form itself is creator-gated inside: `isCreatorOrClipper` gates the form/pause/budget notices; `canManage = isOwner || role === "admin"` gates Analytics + pause/resume/complete). A `brand` or `client_*` user opening a campaign URL sees the Submit tab UI but the submit form block is creator-only — the tab is not hidden for them, only its content is. Minor UX wart, not a security hole (submit goes through `useSubmissions` + `process-submission`, which enforces ownership/campaign/budget server-side).
2. **`/client/*` treats all three client roles identically at the route.** In-page, `ClientUserSubmissions` hides Approve/Reject behind `canManage = role === "client_admin" || role === "client_manager"`, so `client_viewer` is read-only there — correct. But the *server* side of client approve/reject (`accounting_clip` via `accountingHandler("approve"/"reject")`) has **no in-handler role check** — it passes `p_actor` to the RPC and relies on the RPC to allow/deny. Whether `accounting_clip` accepts a `client_viewer` actor was not determinable from the static code in this pass (the RPC body lives in the pending migration); the prior audits live-tested creator→Forbidden but never a client role. **Needs one live probe: call `calculate-earnings` as `client_viewer`.**
3. **No route exists for:** `/launch` (page exists, §2), `/admin/balances` (page exists, §2), `/admin/payouts` → `AdminPayouts.tsx` (a *different* page exists, §2), `/admin/logs` (admin_logs are written but have no viewer page), `/onboarding` (no onboarding page at all — see §7), `/notifications` (bell only, no page).
4. **Sidebar vs routes:** `AppSidebar` nav matches the guards (`hasAdminAccess` for the Admin section; client roles get Client Dashboard + Manage Submissions only). **Gap:** the sidebar has **no link at all to `/brand-application`** for a brand-role user, and no "Brand" section — a brand user lands on `/dashboard` (brand KPIs) and can only reach the application via landing-page CTAs, the footer, or `/contact`. Also no sidebar link to `/admin/assign-campaigns`? — it IS there ("Assign Campaigns"). No sidebar link to `/client/submissions/:campaignId` detail pages (reached by clicking through) — normal.
5. `platform_admin` shares all admin routes and the admin dashboard (per `roles.ts` F-06 fix) — but there is **no admin UI to grant `platform_admin`** distinct from `admin` except the role dropdown in AdminUsers/AdminUserDetail (which lists all roles — fine).

---

## 2. Pages — `src/pages/` (36 files)

Reachable = has a route in `App.tsx` AND is linked from nav or another page (direct URL entry counts as reachable if routed; "orphaned" = no route at all).

| Page | Lines | What it does | Who can use it | Reachable? |
|---|---|---|---|---|
| `Index.tsx` | 29 | Landing page (composes 8 landing sections) | public | Yes — `/` |
| `Auth.tsx` | 442 | Sign-in / sign-up (email+password, Google via Lovable broker, Discord via Supabase), role picker (creator/brand/clipper), forgot-password link | public | Yes — `/auth`; linked from landing + ProtectedRoute bounce |
| `ResetPassword.tsx` | 177 | Set-new-password form after recovery link; checks `supabase.auth.getSession()`, else bounces to `/auth` | public (with recovery session) | Yes — `/reset-password`; **only** via email link (no link from Auth page UI except forgot-password flow) |
| `Terms.tsx` | 72 | Static Terms text | public | Yes — `/terms`; footer links |
| `Privacy.tsx` | 77 | Static Privacy text | public | Yes — `/privacy`; footer links |
| `Contact.tsx` | 78 | Static contact page — **no form, no mailto, no submit**; links to `/brand-application` and describes client portal | public | Yes — `/contact`; footer links |
| `Dashboard.tsx` | 297 | Creator KPIs (stats, charts, campaigns) OR brand KPIs (active campaigns, spent, views, CPV) depending on role; waits for role resolution, error state + retry | any role (creator view / brand view) | Yes — `/dashboard`; sidebar home for non-clients |
| `Campaigns.tsx` | 283 | Browse campaigns: search, status tabs, category chips, filters modal (platform/rate/min-views), shows count, empty state | any role | Yes — `/campaigns`; sidebar |
| `CampaignDetail.tsx` | 992 | Campaign detail: Submit / Leaderboard / Analytics tabs, submit-clips form, final-submission flow for completed campaigns, admin pause/resume/complete | any role (content gated in-page) | Yes — `/campaigns/:id`; linked from Campaigns/Dashboard |
| `Profile.tsx` | 298 | Edit profile: name, PayPal email + Solana address with format validation, clipper stats | any role | Yes — `/profile`; sidebar + footer block |
| `Earnings.tsx` | 451 | Wallet balances, payout request (amount, campaign, PayPal email, optional Discord username), final submissions, payout history | any role (meaningful only for creators) | Yes — `/earnings`; sidebar (creators) |
| `MySubmissions.tsx` | 222 | Creator's submissions grouped by campaign; reprocess-stalled button per group; loading skeletons, error + empty states | any role (creator data) | Yes — `/my-submissions`; sidebar |
| `MySubmissionClips.tsx` | 214 | Per-campaign clip list for the creator; delete submission; per-clip status/earnings | any role (creator data) | Yes — `/my-submissions/:campaignId`; linked from MySubmissions |
| `SocialAccounts.tsx` | 316 | Link TikTok/IG/YouTube accounts, verify via bio code, delete; shows verification code per account | any role | Yes — `/social-accounts`; sidebar |
| `Settings.tsx` | 294 | Change password (reauth + update), notification preference toggles (persisted to `profiles`), account-deletion *request* (inserts `account_deletion_requests`, signs out) | any role | Yes — `/settings`; sidebar |
| `BrandApplication.tsx` | 214 | Brand application form (Zod-validated); if an application exists, shows its status (pending/approved/rejected) instead of the form | any signed-in user | Yes — `/brand-application`; landing CTAs, footer, Contact, Auth redirect for brand sign-ups |
| `ClientDashboard.tsx` | 70 | Client home: list of assigned campaigns; click one → workspace (`ClientCampaignWorkspace`) with KPIs/charts | client roles | Yes — `/client`; sidebar home for clients |
| `ClientSubmissions.tsx` | 103 | All submissions across the client's assigned campaigns (campaign picker) | client roles | Yes — `/client/submissions`; sidebar |
| `ClientCampaignSubmissions.tsx` | 157 | Per-campaign participant summary (approved/rejected counts per creator) | client roles | Yes — `/client/submissions/:campaignId`; linked from ClientSubmissions |
| `ClientUserSubmissions.tsx` | 354 | Per-creator clip review for a client: Approve (via `calculate-earnings`) / Reject with reason (via `reject-submission`) for `client_admin`/`client_manager`; `client_viewer` read-only | client roles | Yes — `/client/submissions/:campaignId/user/:userId`; linked from ClientCampaignSubmissions |
| `AdminDashboard.tsx` | 431 | Platform KPIs, campaign health, brand applications, payouts, wallets; "Refresh all views" button (`update-all-views`); CSV export | admin | Yes — `/admin`; sidebar |
| `AdminSubmissions.tsx` | 108 | Campaign picker for review (counts per campaign) | admin | Yes — `/admin/submissions`; sidebar |
| `AdminCampaignSubmissions.tsx` | 152 | Per-campaign participant list for review | admin | Yes — `/admin/submissions/:campaignId`; linked from AdminSubmissions |
| `AdminUserSubmissions.tsx` | 364 | Per-creator clip review: approve/reject/refresh-views/delete, admin notes | admin | Yes — `/admin/submissions/:campaignId/user/:userId`; linked from AdminCampaignSubmissions |
| `AdminCampaignPayouts.tsx` | 276 | Payouts: campaign list → participant list → (links to AdminUserDetail); **no payout processing in this file** | admin | Yes — `/admin/payouts` (+2 sub-routes); sidebar |
| `AdminUserDetail.tsx` | 655 | User detail: profile, role change, ban/unban, verify-payment, payout processing (`process-payout` approve/paid/reject), tabs (incl. payouts) | admin | Yes — `/admin/payouts/campaign/:campaignId/user/:userId`; linked from AdminCampaignPayouts. **No route of its own under `/admin/users/:id`** — AdminUsers links elsewhere (see §7) |
| `AdminBrands.tsx` | 194 | Brand applications queue: approve (sets status + grants `brand` role via `admin-change-role`) / reject; pending + processed lists, counts | admin | Yes — `/admin/brands`; sidebar |
| `AdminSocialAccounts.tsx` | 265 | All social accounts: search, admin verify/revoke (writes `admin_logs`), uses `useAdminLogs` | admin | Yes — `/admin/social-accounts`; sidebar |
| `AdminUsers.tsx` | 386 | User list: search by email/name, role filter, role change, ban/unban | admin | Yes — `/admin/users`; sidebar |
| `AdminCreateCampaign.tsx` | 924 | Campaign creation form (full rule set: platforms, rate, min views, min payout views, max/post, budget, duration, hashtags, links, image); submits via `create-campaign` edge function | admin | Yes — `/admin/create-campaign`; sidebar |
| `AdminAssignCampaign.tsx` | 250 | Assign/unassign campaigns to client users (`campaign_assignments` direct insert/delete) | admin | Yes — `/admin/assign-campaigns`; sidebar |
| `AdminFinalReviews.tsx` | 382 | Final-submission review queue: approve/reject via `review-final-submission`, verified-views input, admin notes (required on reject), notifies creator via `create-notification` | admin | Yes — `/admin/final-reviews`; sidebar |
| `Launch.tsx` | 962 | **ORPHANED.** Full brand "Launch Campaign" form (same fields as AdminCreateCampaign + client-balance budget gate). No route, no import anywhere. Uses `useCreateCampaign` → `create-campaign` edge function, which is **admin-only** — so even if routed, a brand calling it gets `Forbidden`. The balance gate reads `client_balances`, a table the pending drop-migration deletes. Triple-dead: unrouted + server-rejected + built on a dropped model. | nobody (unreachable) | **No — orphaned** |
| `AdminBalances.tsx` | 578 | **ORPHANED.** Full admin balances page (client balances, top-up approvals, balance transactions, adjust-balance dialogs). No route, no import anywhere. Self-contained (defines its own `useAllClientBalances`/`useAllBalanceTransactions`/`usePendingTopUps`/`useAllProfiles` locally — those hooks do NOT exist in `src/hooks/`). Reads `client_balances` + `balance_transactions`, tables the pending drop-migration deletes. Already-known (A4); the fix agent was deleting it in the working tree during this inventory. | nobody (unreachable) | **No — orphaned** |
| `AdminPayouts.tsx` | 168 | **ORPHANED.** A *second*, older admin payouts page (flat payout list with approve/paid/reject). No route, no import anywhere. Superseded by AdminCampaignPayouts + AdminUserDetail. Contains its own quirks: calls `process-payout` via raw `fetch` to a hardcoded `https://ycvgjzbfsatzymqxbdpr.supabase.co/functions/v1/process-payout` URL with a manually built `Authorization` header (bypasses `supabase.functions.invoke`), and a stale NOTE comment claiming `useAllPayouts` doesn't select `solana_wallet_address` — it does (see `useWallet.ts` lines 72–100). No error state, no empty state (only a loading skeleton). | nobody (unreachable) | **No — orphaned** |
| `NotFound.tsx` | 29 | 404 page (logs location) | public | Yes — `*` catch-all |

**Page-level findings:**
- **3 orphaned pages** (Launch, AdminBalances, AdminPayouts) — all absent from the live bundle (verified, §0). Launch is the biggest: 962 lines of working form code that can never run and would fail server-side if it could.
- **AdminUserDetail is route-shared oddly:** it serves the payouts drill-down (`/admin/payouts/campaign/:id/user/:userId`) but there is **no `/admin/users/:userId` route** — AdminUsers has no per-user detail link to it (check: AdminUsers navigates/does inline role+ban actions only). So the richest user-detail page is reachable only through the payouts flow, not from user management.
- **Brand role has no dedicated home:** a `brand` user lands on `/dashboard` (brand KPIs: their own campaigns via `createdBy: user.id`, spent/views/CPV). There is no `/brand/*` area and no brand sidebar section. `client_*` roles never see `/dashboard` as home (sidebar home is `/client`), but nothing stops them typing `/dashboard` — they'd see the creator view with empty stats.
- **No onboarding page:** sign-up → (email confirm) → `/dashboard` or `/brand-application`. No profile-completion step, no "link your first social account" nudge, no role-specific checklist. `ensure_user_setup` (profile + wallet + default `creator` role) runs silently on sign-in via `useAuth`.

---

## 3. Components — `src/components/` (82 files)

### 3a. App shell (3)
| Component | Used by | Notes |
|---|---|---|
| `app/AppLayout.tsx` | 30 pages | Sidebar + top bar + `NotificationBell`; every authenticated page except Auth/Index/Terms/Privacy/Contact/ResetPassword/NotFound |
| `app/AppSidebar.tsx` | AppLayout | Role-based nav (§1 note 4); `ClipperTierBadge` in footer for clippers |
| `ProtectedRoute.tsx` | App.tsx, Auth.tsx | Gate logic (§1); includes the inert AUTH_PAUSED guest branch |
| `NavLink.tsx` | AppSidebar | Active-link styling |

### 3b. Campaigns (5) — all used
| Component | Used by | Notes |
|---|---|---|
| `campaigns/CampaignExportButton.tsx` | Dashboard, CampaignDetail | CSV export via `lib/exportUtils` |
| `campaigns/CampaignFiltersModal.tsx` | Campaigns | Platform / rate / min-views filters; works (applied client-side, §9) |
| `campaigns/CampaignLeaderboard.tsx` | CampaignDetail | Ranks by **total views** (F18 open question — bot ranks by payout) |
| `campaigns/FinalSubmissionForm.tsx` | CampaignDetail | Screenshot upload + video links + followers/tracked views; Zod-ish validation via `lib/validation` + `urlValidation` |
| `campaigns/FinalSubmissionTimeline.tsx` | Earnings, AdminFinalReviews, FinalSubmissionForm | Status timeline for a final submission |

### 3c. Client (1) — used
| Component | Used by | Notes |
|---|---|---|
| `client/ClientCampaignWorkspace.tsx` | ClientDashboard | Assigned-campaign KPIs, ViewsChart, approved-only clip list; **view-only** — approve/reject live in `ClientUserSubmissions`, not here |

### 3d. Dashboard (5) — 1 dead
| Component | Used by | Notes |
|---|---|---|
| `dashboard/CampaignHealthBadge.tsx` | Dashboard, AdminDashboard | Campaign health status chip |
| `dashboard/ClipperTierBadge.tsx` | Dashboard, AppSidebar | Tier badge from `profile.clipper_tier` |
| `dashboard/ExecutiveKPICard.tsx` | Dashboard, AdminDashboard, AdminBalances (dead), ClientBalanceSection (dead), ClientCampaignWorkspace | KPI card |
| `dashboard/ViewsChart.tsx` | Dashboard, CampaignDetail, AdminDashboard, ClientCampaignWorkspace | Approved-only views chart |
| `dashboard/ClientBalanceSection.tsx` | **NONE** | **DEAD.** Balance display + top-up request form (`useRequestTopUp`). Its only importers are itself. Consequence: **there is no live top-up UI anywhere** — `useRequestTopUp` has no reachable caller, and the admin side of top-ups (approve/reject in AdminBalances) is also orphaned. The whole top-up loop is dead code on both ends. |

### 3e. Landing (11) — 3 dead
| Component | Used by | Notes |
|---|---|---|
| `landing/Navbar.tsx`, `HeroSection.tsx`, `HowItWorksSection.tsx`, `WhoItsForSection.tsx`, `DashboardPreviewSection.tsx`, `TestimonialsSection.tsx`, `FAQSection.tsx`, `FinalCTASection.tsx`, `Footer.tsx` | Index (Footer also used by 8 app pages? — see note) | All live on the landing page |
| `landing/CampaignsPreviewSection.tsx` | **NONE** | **DEAD.** Campaign preview section, never rendered by Index (Index renders DashboardPreviewSection instead). |
| `landing/LaunchCampaignSection.tsx` | **NONE** | **DEAD.** "Launch a campaign" CTA section; its copy points at the removed `/launch` flow. |
| `landing/MetricsSection.tsx` | **NONE** | **DEAD.** Metrics/stats section, never rendered. |
| Note: `Footer.tsx` import hits in ui files are false positives (the word "footer" in shadcn primitives). The real Footer is used by Index + a few pages that import it directly. |

### 3f. Notifications (1) — used
| Component | Used by | Notes |
|---|---|---|
| `notifications/NotificationBell.tsx` | AppLayout | Bell + dropdown, realtime via `useNotifications`, click navigates via `destinationForNotification()`; **no mark-all-read button in the bell?** — check §7 (the hook has `useMarkAllAsRead`; the bell wires per-item read + "mark all" — verify visually; code shows both hooks exist) |

### 3g. UI primitives (53) — 20 dead
Used (33): `accordion` (1 importer), `alert`, `alert-dialog`, `badge`, `button` (42), `card` (1), `checkbox`, `dialog`, `dropdown-menu` (1), `elevated-card`, `empty-state`, `input`, `label`, `popover` (1), `progress`, `scroll-area` (1), `select`, `separator` (1), `sheet` (1), `skeleton` (28), `skeleton-card` — see below, `slider` (1), `sonner`, `switch` (1), `table` — see below, `tabs`, `textarea`, `toast`, `toaster`, `toggle` (1), `tooltip`, `ErrorState` (25 pages), `section-divider`, `use-toast` (re-export of `hooks/use-toast`).
**Dead (20, zero importers):** `aspect-ratio`, `avatar`, `breadcrumb`, `calendar`, `carousel`, `chart`, `collapsible`, `command`, `context-menu`, `drawer`, `form`, `hover-card`, `input-otp`, `menubar`, `navigation-menu`, `pagination`, `radio-group`, `resizable`, `toggle-group`, `skeleton-card`.
- Most dead ones are unused shadcn boilerplate (low value, but `pagination` being dead is the *reason* no list paginates — see §9; `form` dead means no page uses react-hook-form's `<Form>` wrapper, all forms are hand-rolled with `useState` + Zod `parse` in submit handlers).
- `table` (0 importers) vs `Table` usage: pages hand-roll tables with divs instead of the `Table` primitive. `chart` (0) vs `ViewsChart` hand-rolled. `calendar` (0): no date-picker anywhere — AdminCreateCampaign/Launch use plain number inputs for `duration_days`.
- `components/ui/use-toast.ts` is just a re-export of `src/hooks/use-toast.ts` — not dead, but a duplicate import path (both are imported across the codebase).

---

## 4. Hooks — `src/hooks/` (20 files)

All query hooks `throw error` on failure (React Query surfaces `isError`); whether the *caller* renders that error varies (§9). Mutations generally have no `onError` toast — the calling page toasts.

| Hook file | Calls (edge fn / table / RPC) | States | Notes |
|---|---|---|---|
| `useAuth.tsx` | `supabase.auth.*`; `profiles`, `user_roles` selects; RPC `ensure_user_setup`; localStorage `amplify_pending_oauth_role` fallback | loading / roleLoaded / roleError | Role picked by priority (B-22), not alphabetically; Google sign-in role claim via localStorage. Sign-up/sign-in/OAuth incl. Lovable broker for Google (F3). |
| `use-toast.ts` | — (toast state) | — | TOAST_LIMIT = 1; re-exported by `components/ui/use-toast.ts` |
| `use-mobile.tsx` | — (media query) | — | Used only by `ui/sidebar` |
| `useScrollReveal.ts` | — (IntersectionObserver) | — | Used by 7 landing sections; dead sections also import it (LaunchCampaignSection) |
| `useCampaigns.ts` | `campaigns` table (select/insert via fn/update); `create-campaign` fn | error thrown; filters: status/niche/search/createdBy | `useCreateCampaign` → edge fn (admin-only). `useUpdateCampaign` → **direct `campaigns` UPDATE** (money fields stripped client-side only, H-09 — server guard is the B-09 update guard trigger). |
| `useCampaignActions.ts` | `campaigns` update (status only, via useUpdateCampaign) | — | Only `useDeleteCampaign`; used by CampaignDetail only |
| `useCampaignAnalytics.ts` | `submissions` table (aggregated client-side by day) | error thrown; `[]` when no campaign | **Does NOT read the `campaign_analytics` table** — that table has no reader anywhere in `src/` (see §6). Approved\|paid-only views/earnings. |
| `useCampaignAssignments.ts` | `campaign_assignments`, `campaigns` tables (direct insert/delete/select) | error thrown | No edge function; assignment is a raw client-side insert — RLS is the only gate. `useCampaignAssignments` query enabled only for admin roles. |
| `useSubmissions.ts` | `submissions` table; `fetch-{tiktok,instagram,youtube}-views`, `fetch-social-profile`, `process-submission`, `delete-submission` fns | loading/error via React Query; per-clip results + progress | The submit engine: insert-first zeroed row, signed assertion (H-04), client-side rule checks (min_views/hashtags/links/platforms — see E2E: platforms + min_payout_views unenforced server-side, B1 double-escaped TikTok links). `useCreateSubmission`, `useReprocessSubmission`, `useDeleteSubmission`. |
| `useSocialAccounts.ts` | `social_accounts` table; `verify-{tiktok,instagram,youtube}-bio` fns | error thrown | `useVerifySocialAccount` dispatches per platform. **No username normalization** (F11 — `@`/spaces stored verbatim). |
| `useStats.ts` | `submissions`, `campaigns`, `profiles` aggregates | error thrown | `useCreatorStats` (approved\|paid only), `useBrandStats` (own campaigns), `useAdminStats` |
| `useWallet.ts` | `wallets`, `payouts` (+`profiles` join) tables; `request-payout` fn | error thrown; `null` when no wallet | `useRequestPayout` → edge fn (verify_jwt=true). `useAllPayouts` admin-only, selects `solana_wallet_address` (contradicts AdminPayouts' stale NOTE). |
| `usePayouts` (in useWallet) | `payouts` table (own rows) | — | Used by Earnings |
| `useFinalSubmissions.ts` | `final_submissions`, `final_submission_reviews` tables; storage upload for screenshot | error thrown | `useCreateFinalSubmission`, `useResubmitFinalSubmission` (used), **`useUpdateFinalSubmission` and `useCreateFinalSubmissionReview` have NO callers** (§8). `MAX_FINAL_ATTEMPTS` enforced client-side. |
| `useLeaderboard.ts` | `submissions` (+profiles join) | error thrown | Sorts by `total_views` desc (F18). Used only via CampaignLeaderboard. |
| `useNotifications.ts` | `notifications` table + realtime subscription | error thrown; `[]` when logged out | `useNotifications`, `useUnreadCount`, `useMarkAsRead`, `useMarkAllAsRead`. Limit 50, newest first. |
| `useAdminUsers.ts` | `profiles`, `user_roles`, `submissions`, `campaigns` tables; `admin-change-role`, `admin-update-user` fns; `useCreateAdminLog` | error thrown | `useCampaignParticipants`, `useUserRole`, `useChangeUserRole`, `useUserProfile`, `useUserSubmissions`, `useUpdateUserStatus` (ban/unban + logs). |
| `useAdminLogs.ts` | `admin_logs` table (select + insert) | error thrown | `useAdminLogs` has **NO page caller** (only `useCreateAdminLog` is used, from AdminSocialAccounts + useAdminUsers). There is no admin-log viewer UI — logs are write-only (§7). |
| `useBrandApplications.ts` | `brand_applications` table; `admin-change-role` fn | error thrown | `useMyBrandApplication` (maybeSingle — a user with 2 applications would error), `useAllBrandApplications` (enabled only when role==='admin'), `useCreateBrandApplication`, `useUpdateBrandApplication` (approve → grants `brand` role via edge fn). |
| `useClientBalance.ts` | `client_balances`, `balance_transactions` tables | error thrown; `null` = $0 (H-06, no auto-create) | `useClientBalance`, `useBalanceTransactions`, `useRequestTopUp`. **Only live caller is the orphaned `Launch.tsx`** (plus the dead `ClientBalanceSection`) — no reachable page reads a client balance (§7). Tables are slated for deletion by the pending drop-migration. |
| `useClientSubmissions.ts` | `submissions`, `campaign_assignments`, `campaigns` tables | error thrown | `useClientCampaignParticipants`, `useClientUserSubmissions`. Client-side aggregation of counts. |

**Hook-level gaps:**
- No hook ever returns an empty-state *signal* distinct from `[]` — pages must distinguish "loading" from "loaded empty" themselves; most do via `isLoading`, but `ClientDashboard` has **no error state at all** (§9).
- `useMyBrandApplication` uses `.maybeSingle()` — if a user somehow has 2 application rows it throws; `useCreateBrandApplication` has no duplicate guard (no unique constraint check in the hook; relies on DB).
- `useCampaignAssignments` (admin list) is enabled only for admin roles, but `useAssignCampaign`/`useUnassignCampaign` mutations have **no role check in the hook** — they rely on RLS on `campaign_assignments` (unverified in this pass whether non-admins are blocked from inserting assignments; the page is admin-gated, so the exposure is direct-API only).

---

## 5. Edge functions — `supabase/functions/` (20)

Auth pattern (per `config.toml` header + `scripts/check-edge-auth.mjs`): `verify_jwt = false` for all except `request-payout` (`true`); authentication is done **in code** via `authenticateRequest()` (`_shared/security.ts` — validates Bearer token with Auth, loads `profiles.is_banned`). All 20 have explicit `[functions.<name>]` entries. Five money functions are 3-line wrappers around `_shared/accounting-handler.ts` (which authenticates, bans-checks, Zod-parses, then calls the `accounting_*` RPCs; it returns generic errors per L-06 — see A5).

| Function | Lines | Purpose | Auth | Tables / RPCs / external calls |
|---|---|---|---|---|
| `admin-change-role` | 156 | Change a user's role; logs to admin_logs | `authenticateRequest` + admin/platform_admin (caller via anon client, then service client); last-admin guard in code | `profiles`, `user_roles`, `admin_logs`; RPC `upgrade_user_role` |
| `admin-update-user` | 158 | Ban/unban (+ update user fields); logs to admin_logs; banned admin cannot unban self (B-14) | `authenticateRequest` + admin/platform_admin | `profiles`, `user_roles`, `admin_logs` |
| `calculate-earnings` | 3 | Approve clip (verified views → earnings) | via `accountingHandler("approve")` | RPC `accounting_clip`; role gate lives in the RPC (see §1 note 2) |
| `create-campaign` | 120 | Admin-only campaign creation, Zod-validated mirroring `lib/validation.ts` | `authenticateRequest` + admin/platform_admin | `campaigns` insert; **no balance/funding touch** (brands never fund on-site) |
| `create-notification` | 133 | Create a notification for a user, respecting their preference toggles (server-side filter via `lib/notifications` mapping) | `authenticateRequest`; service-role bearer allowed (server-to-server); per-type ownership checks (payout/submission/final/campaign-assignment) | `notifications`, `profiles`, `payouts`, `submissions`, `final_submissions`, `campaign_assignments` |
| `delete-submission` | 3 | Delete a submission | via `accountingHandler("delete")` | RPC `accounting_clip` |
| `fetch-instagram-views` | 872 | Fetch IG reel views/likes/comments + mint H-04 signed metrics assertion | `authenticateRequest` + owned-verified-account check | `social_accounts` (ownership); scraper API → Apify fallback; B2: rejects `/user/reel/<id>/` URLs |
| `fetch-social-profile` | 250 | Fetch a social profile (followers, bio, bio_links) for rule checks | `getClaims` via anon client + owned-account check via service client | `social_accounts`; scraper → Apify/ReefAPI; **source of B1** (TikTok bio links double-escaped) |
| `fetch-tiktok-views` | 291 | Fetch TikTok video views + mint assertion | `authenticateRequest` + owned-verified-account check | `social_accounts`; scraper API |
| `fetch-youtube-views` | 195 | Fetch YouTube video views + mint assertion | `authenticateRequest` + owned-verified-account check | `social_accounts`; YouTube Data API (free quota) |
| `process-payout` | 3 | Payout approve/paid/reject | via `accountingHandler("process")` — explicit admin/platform_admin check in handler | RPC `accounting_process_payout` |
| `process-submission` | 250 | Process a pending clip: verify H-04 assertion, re-check ownership/campaign/budget/rate, cap earnings, notify creator | `authenticateRequest`; banned → 403 (M-27) | `submissions` (read/update); invokes `create-notification` |
| `refresh-views` | 128 | Admin single-clip refresh via `accounting_clip("refresh")` | `authenticateRequest` + admin/platform_admin | `submissions`; RPC `accounting_clip`; calls sibling fetch-*-views |
| `reject-submission` | 3 | Reject a clip with reason | via `accountingHandler("reject")` | RPC `accounting_clip` |
| `request-payout` | 3 | Creator payout request | via `accountingHandler("request")`; **verify_jwt=true** (only one) | RPC `accounting_request_payout` |
| `review-final-submission` | 22 | Final-submission approve/reject via RPC | `authenticateRequest` + explicit admin/platform_admin check (B-15) | RPC `accounting_review_final` |
| `update-all-views` | 498 | Refresh ALL submissions' views (daily cron via `UPDATE_VIEWS_CRON_SECRET` header, or admin call); calls fetch-*-views with internal token | `authenticateRequest` + cron-secret **or** admin/platform_admin | `submissions`, `campaigns`; RPC `accounting_clip`; env `TIKTOK_API_KEY`/`INSTAGRAM_API_KEY`/`YOUTUBE_API_KEY` |
| `verify-instagram-bio` | 218 | Check verification code in IG bio, mark verified | `authenticateRequest` + `getOwnedSocialAccount` | `social_accounts` (update verified); Apify primary, SocialCrawl, scraper |
| `verify-tiktok-bio` | 149 | Check verification code in TikTok bio | `authenticateRequest` + `getOwnedSocialAccount` | `social_accounts`; scraper (Scrapling) → ReefAPI |
| `verify-youtube-bio` | 169 | Check verification code in channel description | `authenticateRequest` + `getOwnedSocialAccount` | `social_accounts`; scraper (fails fast) → YouTube Data API |

Shared helpers (`_shared/`): `security.ts` (authenticateRequest, hasRole, getOwnedSocialAccount, metrics-assertion sign/verify/hash), `accounting-handler.ts` (the 5 money ops), `accepted-budget.ts` (accepted-only spend math), `scraper-api.ts` (views-scraper client), `refresh-counting.ts`, `rate-limit.ts`, `cors.ts` (allowlist incl. `*.lovable.app`), `logger.ts`.
**No function without a frontend/cron caller** except: none — every function has at least one caller (see §6). `fetch-social-profile` is called only from `useSubmissions` (rule checks). `update-all-views` is called from AdminDashboard button + (presumed) daily cron — the cron schedule itself is not in this repo (no `supabase/` cron config found; verify externally).

---

## 6. Frontend → backend map (per major feature)

| Feature | Page / component | Hook | Edge fn / RPC | Tables | Chain status |
|---|---|---|---|---|---|
| Sign-in / sign-up | Auth | useAuth | Supabase Auth (`signInWithPassword`, `signUp`, OAuth) | `profiles`, `user_roles`, `wallets` (via `ensure_user_setup`) | ⚠️ Broken paths documented in F1–F4 (email confirm, Google broker, Discord not enabled) |
| Forgot / reset password | Auth (link) → ResetPassword | — (direct `supabase.auth`) | Supabase Auth recover/updateUser | — | ⚠️ F2: no SMTP on new project; ResetPassword itself is wired correctly |
| Role resolution | ProtectedRoute, AppSidebar, all pages | useAuth | RPC `ensure_user_setup`, `get_user_role` (SQL mirror) | `profiles`, `user_roles` | OK |
| Browse campaigns | Campaigns | useCampaigns | — (PostgREST) | `campaigns` | OK |
| Campaign detail + submit | CampaignDetail | useCampaigns, useSubmissions, useCampaignAnalytics, useFinalSubmissions, useSocialAccounts | `fetch-*-views`, `fetch-social-profile`, `process-submission` | `campaigns`, `submissions`, `social_accounts`, `final_submissions` | ⚠️ Rule-enforcement gaps (E2E table: platforms + min_payout_views unenforced; B1 TikTok links broken) |
| Leaderboard | CampaignLeaderboard | useLeaderboard | — (PostgREST) | `submissions` | OK data; ranking rule open (F18) |
| Analytics tab | CampaignDetail (canManage only) | useCampaignAnalytics | — (PostgREST, client aggregation) | `submissions` | OK; `campaign_analytics` table unused (below) |
| Final submission | FinalSubmissionForm | useFinalSubmissions | storage upload; `review-final-submission` (admin) | `final_submissions`, `final_submission_reviews` | OK |
| My submissions / clips | MySubmissions, MySubmissionClips | useSubmissions | `process-submission` (reprocess), `delete-submission` | `submissions` | OK |
| Social accounts | SocialAccounts | useSocialAccounts | `verify-*-bio` | `social_accounts` | ⚠️ F7/F10/F11 (code mismatch is user data; duplicate raw error; no normalization) |
| Earnings / wallet / payout | Earnings | useWallet, useFinalSubmissions, useSubmissions | `request-payout` | `wallets`, `payouts`, `final_submissions` | ⚠️ F24 (wallet $0 despite paid payouts — backfill needed) |
| Dashboard / stats | Dashboard | useStats, useCampaignAnalytics | — (PostgREST) | `submissions`, `campaigns`, `profiles` | OK |
| Profile | Profile | useStats | — (PostgREST update) | `profiles` | OK (validation present) |
| Settings / prefs / delete request | Settings | — (direct supabase) | — (PostgREST) | `profiles`, `account_deletion_requests` | ⚠️ Delete is request-only; **no admin UI lists `account_deletion_requests`** — requests land in a table nobody reads (§7) |
| Notifications | NotificationBell | useNotifications | `create-notification` (called by process-submission + AdminFinalReviews) | `notifications` | ⚠️ Partial: approve/reject of clips sends NO notification (E2E §30); no admin view (A6) |
| Brand application | BrandApplication | useBrandApplications | — (PostgREST insert) | `brand_applications` | OK |
| Admin brands | AdminBrands | useBrandApplications | `admin-change-role` (on approve) | `brand_applications`, `user_roles` | OK (code-checked; live approve not tested in prior audits) |
| Admin campaigns | AdminCreateCampaign | useCampaigns | `create-campaign` | `campaigns` | OK |
| Admin assign | AdminAssignCampaign | useCampaignAssignments, useCampaigns | — (PostgREST direct) | `campaign_assignments` | ⚠️ No edge function; RLS-only gate (§4) |
| Admin submissions review | AdminSubmissions → AdminCampaignSubmissions → AdminUserSubmissions | useAdminUsers, useSubmissions, useCampaigns | `calculate-earnings`, `reject-submission`, `delete-submission`, `refresh-views` | `submissions`, `campaigns` | OK; ⚠️ A2 no admin_logs for money actions |
| Admin final reviews | AdminFinalReviews | useFinalSubmissions | `review-final-submission`, `create-notification` | `final_submissions`, `final_submission_reviews` | OK |
| Admin payouts | AdminCampaignPayouts → AdminUserDetail | useWallet, useAdminUsers | `process-payout` | `payouts`, `wallets` | OK (live-tested A11) |
| Admin users | AdminUsers (+AdminUserDetail via payouts only) | useAdminUsers | `admin-change-role`, `admin-update-user` | `profiles`, `user_roles` | OK; ⚠️ detail page not linked from Users (§2) |
| Admin social verify | AdminSocialAccounts | useSocialAccounts, useAdminLogs | — (PostgREST update + admin log) | `social_accounts`, `admin_logs` | OK (A15) |
| Admin dashboard / refresh-all | AdminDashboard | useStats, useCampaignAnalytics, useBrandApplications | `update-all-views` | `wallets`, `campaigns`, `submissions`, `payouts` | OK (gate verified; live refresh not run) |
| Client dashboard | ClientDashboard → ClientCampaignWorkspace | useCampaignAssignments, useCampaignAnalytics, useSubmissions | — (PostgREST) | `campaign_assignments`, `campaigns`, `submissions` | OK (view-only) |
| Client submissions review | ClientSubmissions → ClientCampaignSubmissions → ClientUserSubmissions | useClientSubmissions, useCampaignAssignments | `calculate-earnings`, `reject-submission` | `submissions`, `campaign_assignments` | ⚠️ Server role gate for client approve lives in `accounting_clip` RPC — not verified for client roles (§1 note 2) |
| Client balances / top-up | **NONE reachable** (ClientBalanceSection dead, AdminBalances orphaned, Launch orphaned) | useClientBalance (no live caller) | — (none) | `client_balances`, `balance_transactions` | 🔴 **BROKEN CHAIN — feature exists only as dead code; tables pending deletion** |
| Brand launch campaign | **NONE reachable** (Launch.tsx orphaned) | useCreateCampaign (admin-only fn) | `create-campaign` (rejects brands) | `campaigns`, `client_balances` | 🔴 **BROKEN CHAIN — page unrouted AND server-rejected for its intended user** |
| Referrals | **NONE** | — | — | `referrals` (+`profiles.referral_code`) | 🔴 **Table with zero UI and zero code references** (only in generated types) |
| Campaign analytics table | **NONE** | — (useCampaignAnalytics aggregates `submissions` instead) | — | `campaign_analytics` | 🔴 **Table with zero readers/writers in `src/` or functions** |
| Clipper stats | Profile/Dashboard display `clipper_tier` from `profiles`; `clipper_stats` table itself | — | — | `clipper_stats` | ⚠️ Table with zero references in `src/` (only types); unclear if anything writes it — check DB writers |
| Admin logs viewer | **NONE** | useAdminLogs (no page caller) | — | `admin_logs` | ⚠️ Write-only: role/ban/social-verify actions log; money actions don't (A2); nobody can read logs in-app |
| Account deletion processing | **NONE (admin side)** | — | — | `account_deletion_requests` | 🔴 Settings writes requests; **no admin page lists or acts on them** — deletion requests have no workflow |

---

## 7. Incomplete / disconnected / nonfunctional features (focus areas)

### Brand + Client roles
- **Brand journey is a dead end after approval.** Apply (`/brand-application`) → admin approves → role becomes `brand` → user lands on `/dashboard` with brand KPIs of *their own campaigns* (`createdBy: user.id`). But brands never create campaigns (by design — admin does), and there is no brand workspace: no campaign-request flow, no way to see assigned campaigns (that's the *client* flow), no billing/funding UI (dropped model), no brand sidebar section. An approved brand's only distinct UI is a different KPI row on the shared Dashboard. If "brand" is meant to be a real user type, its post-approval experience is essentially unbuilt.
- **Client roles are fully built for review, but assignment is manual-only.** `campaign_assignments` are created only via AdminAssignCampaign (admin picks user + campaign). There is no self-serve request, no invite, no expiry on assignments, and no check that a client reviewing a campaign is actually assigned to it *at the RPC layer* — `ClientUserSubmissions` shows whatever the route params name; the page loads submissions via `useClientUserSubmissions(userId, campaignId)` with no assignment check in the hook (it reads `submissions` directly). A `client_admin` assigned to campaign A can open `/client/submissions/<campaign-B-id>/user/<id>` and approve clips on campaign B — the route guard only checks the role, not the assignment. Whether `accounting_clip` blocks that server-side is the same unverified RPC question as §1 note 2. **Needs a live probe as a client user on an unassigned campaign.**
- **`client_viewer` is read-only in one page only.** The read-only rule is enforced by `canManage` in `ClientUserSubmissions`; `ClientCampaignSubmissions`/`ClientSubmissions` show the same data to all client roles (fine), but nothing distinguishes viewer vs manager anywhere else (no UI badge, no audit of who approved — A2).
- **Brand vs client role confusion:** `brand` and `client_admin` are separate roles with separate areas (`/dashboard` brand KPIs vs `/client`), but a user holding *both* resolves to `brand` (ROLE_PRIORITY: brand > client roles), so their client dashboard becomes unreachable via sidebar (home becomes `/dashboard`) while `/client` stays directly accessible by URL. Edge case, but the priority order makes dual-role users lose their client nav.

### Onboarding
- None exists (see §2). Consequences: new creators get no guidance to link/verify a social account before submitting (CampaignDetail blocks submit with a toast only at submit time); new brands get no guidance that approval is manual and takes 24–48h beyond the status screen; no first-run checklist anywhere.

### Notifications
- Working: bell, realtime insert subscription, 50-item list, per-item + mark-all-read, click-to-destination, preference toggles in Settings that the server filter honors (`create-notification` checks the profile columns).
- Missing: **no notification is sent when a clip is approved or rejected** (E2E §30 observed `submission_pending` ×5, `payout_approve`, `payout_paid` only) — the most important creator feedback loop is silent; the creator must re-open My Submissions to learn the outcome. `process-submission` notifies on *pending*; `AdminFinalReviews` notifies on final review; nothing notifies on clip approve/reject (neither `calculate-earnings`/`reject-submission` paths nor their callers invoke `create-notification`).
- No notifications page; the bell is the only surface. No admin view of notifications (A6). Preference toggles cover email/submissions/payouts only — there is no toggle for brand/campaign notifications even though `destinationForNotification` routes `brand` → `/admin/brands` (a destination no non-admin can open).

### Settings
- Working: change password (with reauth), 3 preference toggles with optimistic update + revert-on-error, delete-account *request* flow (inserts row, signs out, explains it's manual).
- Gaps: no email-change UI; no connected-accounts management (that's SocialAccounts); no session/device list; no export-my-data; the delete request goes to `account_deletion_requests`, which **no admin screen ever reads** (§6) — the request is a write into a void. Also `Settings.tsx` lines 47–55 use a `supabase.from.bind` cast workaround to insert the deletion request — a smell that the generated types don't include the table in the client's `Database` (it does — see types list; the cast suggests the insert was written before the types were regenerated).

### Terms / Privacy / Contact / Index / Launch
- Terms (72 lines) / Privacy (77): static text, no version/date, no acceptance checkbox at sign-up (Auth has no terms-consent field — sign-up does not record acceptance anywhere).
- Contact (78): **no form, no email address, no mailto** — three static sections + a link to `/brand-application`. A user wanting support has no in-app contact path.
- Index (29): composes 8 sections; 3 more landing sections exist but are unused (§3e). No live data on the landing page (campaigns preview is dead code — the landing shows no real campaigns).
- Launch: see §2 — orphaned 962-line form.

### ResetPassword
- Wired correctly *given a valid recovery session* (`getSession()` check → bounce to `/auth`; `updateUser({password})`; Zod min-6). But it inherits F2 (no SMTP → no recovery email → page unreachable in practice), has no "resend" action, and the password rule (min 6) is weaker than Auth sign-up's (check: Auth uses the same Zod min-6 — consistent, just weak). No error state component (raw `{error}` text) and no loading state on the session check beyond a spinner.

### Profile management
- Working: edit name, PayPal email + Solana address with live format validation, clipper stats display.
- Gaps: no avatar upload (storage exists but no UI uses it — `avatar` ui primitive is dead too); no payout-method selector on Profile (method is chosen per-payout in Earnings; `profiles.payout_method` is read in AdminUserDetail but never written from Profile); referral code field exists in types but no UI shows or lets a user share/use it.

### MySubmissionClips
- Working: per-clip list, delete (via `delete-submission`), status/earnings, error + skeleton states.
- Gaps: no per-clip refresh (refresh-views is admin-only; a creator with a stale pending clip can only reprocess via MySubmissions group button, which re-runs `process-submission` — and only for *stalled* clips); no filter/search within a campaign's clips (fine at small scale; no pagination anywhere, §9).

### CampaignDetail tabs (Submit / Leaderboard / Analytics)
- Submit: works for creators on active campaigns; **no Join step** (F22 — submitting IS participation). Submit tab is shown to *all* roles on active campaigns (§1 note 1). The final-submission-only view for completed campaigns (`shouldShowFinalSubmissionOnly`) replaces the whole page — including hiding the Leaderboard for a creator who hasn't submitted a final yet.
- Leaderboard: works; ranks by views (F18 open).
- Analytics: **only for `canManage`** (owner or admin). A creator sees no analytics for a campaign they participate in — the tab simply doesn't render. The analytics content is a ViewsChart over client-aggregated `submissions` (approved\|paid only) + an empty message; no per-clip table, no export.
- Admin pause/resume/complete controls live on this page (`useUpdateCampaign` status-only) — but completing a campaign here is what triggers the F16 auto-reject; the UI gives no warning that pending clips will be auto-rejected.

---

## 8. Dead code — full list

### Dead pages (3) — no route, no import, absent from live bundle
1. `src/pages/Launch.tsx` (962 lines) — brand launch-campaign form; would be server-rejected for brands.
2. `src/pages/AdminBalances.tsx` (578 lines) — admin balances/top-ups; fix agent was deleting it in the working tree.
3. `src/pages/AdminPayouts.tsx` (168 lines) — superseded payouts list; raw-`fetch` call to a hardcoded function URL.

### Dead components (5)
4. `src/components/dashboard/ClientBalanceSection.tsx` — balance + top-up UI; kills the entire top-up loop.
5. `src/components/landing/CampaignsPreviewSection.tsx` — landing campaigns preview.
6. `src/components/landing/LaunchCampaignSection.tsx` — landing launch CTA.
7. `src/components/landing/MetricsSection.tsx` — landing metrics.
8. (Counted in §3g) `src/components/ui/skeleton-card.tsx` — skeleton card, zero importers (pages use raw `Skeleton`).

### Dead UI primitives (19 more, §3g)
`aspect-ratio`, `avatar`, `breadcrumb`, `calendar`, `carousel`, `chart`, `collapsible`, `command`, `context-menu`, `drawer`, `form`, `hover-card`, `input-otp`, `menubar`, `navigation-menu`, `pagination`, `radio-group`, `resizable`, `toggle-group`. (Shadcn boilerplate — delete or keep as library; the *consequential* one is `pagination`, whose absence matches §9.)

### Dead hooks / hook functions (3)
9. `useUpdateFinalSubmission` (`useFinalSubmissions.ts`) — no callers.
10. `useCreateFinalSubmissionReview` (`useFinalSubmissions.ts`) — no callers (reviews are created server-side by `review-final-submission`).
11. `useAdminLogs` (`useAdminLogs.ts`) — no page caller (only the *mutation* `useCreateAdminLog` is used). No admin-log viewer exists.
12. `useClientBalance` / `useBalanceTransactions` / `useRequestTopUp` — effectively dead: only callers are dead/orphaned code (Launch, ClientBalanceSection). Kept alive only by the pending drop-migration not yet being applied.

### Dead lib / misc
13. `src/lib/authPause.ts` — the pause flag is `false` and the branch is inert; the file is kept deliberately as a one-line resume switch (documented in-file). Not dead, but dormant — do not delete (per its own comment).
14. `src/hooks/use-toast.ts` vs `src/components/ui/use-toast.ts` — duplicate import paths for the same toast (re-export). Not dead, but a trap: edits to one path may not be seen from the other (they are different files; the ui one re-exports the hooks one, so edits to the hooks file propagate — low risk).
15. `supabase/pending-migrations/20261108020000_atomic_accounting.sql` — the accounting RPCs it defines (`accounting_clip`, `accounting_request_payout`, `accounting_process_payout`, `accounting_review_final`, `campaign_accepted_spend`) are **live on the new DB** (verified by prior audits) but the migration file itself is still "pending" in the repo — the repo's migration state does not reflect the live DB. A future `supabase db push` could re-apply or conflict. (Also modified in the dirty working tree.)

### Correction to a prior dead-code claim
- **F20 (`useUpdateSubmission` dead hook) does NOT exist at HEAD.** `grep useUpdateSubmission` over the whole `src/` at commit 5789a69 returns zero matches, and it is not in `useSubmissions.ts` (which exports only `useMySubmissions`, `useCampaignSubmissions`, `useAllSubmissions`, `useCreateSubmission`, `useReprocessSubmission`, `useDeleteSubmission`). `git log -S useUpdateSubmission` shows the string was touched in earlier commits (including 5789a69 itself), so it was likely removed in the recreate commit — the F20 finding was written against a different tree state. **No action needed; F20 is closed as stale.**

### Dead tables (no code references — see §6)
- `referrals`, `campaign_analytics`, `clipper_stats` (no readers/writers in `src/` or `supabase/functions/`; only generated types). `client_balances` + `balance_transactions` are dead-by-design pending the drop migration.

---

## 9. UI gaps from code (no live browser was available to this agent — all from static reads)

### Forms without (adequate) validation
- **Auth sign-up:** password min-6 only; no strength meter; role picker is a plain select (creator/brand/clipper) with no explanation of what each role can do.
- **SocialAccounts add form:** no username normalization (F11); profile URL is free text (no URL validation — `urlValidation.ts` exists but is used only by CampaignDetail/FinalSubmissionForm).
- **AdminCreateCampaign:** the largest form in the app (924 lines); validation is Zod on submit, but the *client* schema and the *server* (`create-campaign`) schema are maintained separately — drift risk (the function header says they mirror each other; no shared schema file).
- **Earnings payout form:** amount is chosen via preset buttons + custom input; `payoutValidation.ts` exists and is used here — but the Discord username field is free text, maxLength 64, no format check.
- **ClientUserSubmissions reject dialog:** reason required (good), but no max-length enforcement in the dialog (server Zod caps admin_notes at 1000 in the payout schema; the reject path has no stated cap in the handler — the clip schema's reason field is untruncated client-side).

### Buttons without handlers / actions that go nowhere
- None found that are literally `onClick={undefined}` — but: **AdminUserDetail** contains `console.debug("handleBan invoked"...)` lines (leftover debug logging, not dead buttons). **Contact page** has no actionable contact control at all (§7). **NotificationBell** destination for `brand`-type notifications routes to `/admin/brands`, which a non-admin clicking it cannot open (bounce to `/dashboard`).

### Modals that never open
- `CampaignFiltersModal` opens correctly from Campaigns. No orphaned modal found. (AdminBalances' adjust-balance dialogs are orphaned *with their page*, §8.)

### Filters / search / pagination that do nothing
- **No pagination anywhere** (`ui/pagination.tsx` dead; no `currentPage`/`pageSize` state in any page). Every list renders in full: AdminUsers (25 users now — fine), `useNotifications` caps at 50, `useBalanceTransactions` caps at 50, but `useAllSubmissions`/`useAllPayouts`/`useAllFinalSubmissions` have **no `.limit()`** — they will render every row as the platform grows. AdminDashboard's submissions table is the first to hurt.
- **Campaigns page:** search + status tabs + category chips + filters modal all work (client-side filtering after fetch). Caveat: search is applied via the `useCampaigns` `search` filter (server-side `ilike` presumably) while platform/rate/min-views filter client-side *after* the fetch — with no pagination, the fetch pulls all matching campaigns first.
- **AdminUsers:** search + role filter work. **AdminSocialAccounts:** search works. **AdminSubmissions/AdminCampaignSubmissions:** no search/filter at all — campaign/participant lists only. **AdminFinalReviews:** no search/filter. **ClientSubmissions:** no search/filter.
- **MySubmissions:** groups by campaign, no search. Acceptable at current scale.

### Missing loading / empty / error states
- Pages with **no error state** (no `ErrorState`/`isError` render): `AdminCreateCampaign`, `AdminPayouts` (orphaned), `Auth`, `BrandApplication`, `ClientDashboard`, `Contact`, `Index`, `Launch` (orphaned), `NotFound`, `Privacy`, `ResetPassword`, `Terms`. Of these, the consequential ones are **`ClientDashboard`** (assigned-campaigns query can fail with a blank list — indistinguishable from "no campaigns assigned") and **`BrandApplication`** (a failed `useMyBrandApplication` query leaves the form showing over an unknown existing application). `Auth` shows errors via toast only — acceptable.
- Pages with **no loading state**: only the static pages (Contact/Index/NotFound/Privacy/Terms) — fine.
- `AdminPayouts` (orphaned) has a loading skeleton but **no error and no empty state**.
- `ResetPassword` has no loading state on the initial session check beyond a bare spinner and renders raw error text (no ErrorState).
- `Dashboard`/`AdminDashboard`/most list pages DO have loading skeletons + ErrorState + retry — the pattern is good where applied; the gaps above are the exceptions.
- **Empty-state quality:** most lists have an `EmptyState`; but `useAllPayouts`/`useAllSubmissions` empty = "no rows" with no distinction from "query failed" where `isError` isn't rendered (AdminCampaignPayouts renders ErrorState — OK; AdminUserDetail renders it — OK).

### Other UI gaps
- **Wrong-role bounce is silent:** `ProtectedRoute` redirects a signed-in wrong-role user to `/dashboard` with no message — a `client_viewer` tapping an admin link (e.g. from a stale bookmark) just lands on the dashboard with no explanation.
- **No "access denied" page** exists at all.
- **No global search.** No keyboard shortcuts. No dark/light toggle (theme is fixed dark).
- **Toasts are capped at 1** (`TOAST_LIMIT = 1` in `use-toast.ts`) — rapid successive actions (e.g. batch reprocess) overwrite each other's toasts; the reprocess flow compensates with a summary toast.
- **AdminUserDetail tabs** include a payouts tab that reuses `useAllPayouts`-style data; the page is 655 lines with inline `console.debug` calls left in ban/unban/verify handlers.

---

## 10. Corrections / deltas vs the prior audits (at HEAD 5789a69)

1. **F20 is stale** — `useUpdateSubmission` does not exist at HEAD (§8). Closed, no action.
2. **A4 is in progress in the working tree** — `AdminBalances.tsx` shows as Deleted in `git status` (fix agent). At HEAD it is still present and dead; do not count the deletion as committed.
3. **Function count is 20, not 19** — `fetch-social-profile` was not in the prior audits' function lists. It is the source of B1 (double-escaped TikTok bio links) and the only caller of the profile ladder for rule checks.
4. **`supabase/config.toml` project_id is the OLD project** (`htkcortbngtlkjkmgbca`) while the client hardcodes the new one — a CLI-deploy footgun, not a runtime bug (§0).
5. **AdminPayouts' NOTE comment is wrong at HEAD** — `useAllPayouts` DOES select `solana_wallet_address` (useWallet.ts). The page is still orphaned and still uses raw `fetch` with a hardcoded URL.
6. **AUTH_PAUSED is `false` at HEAD** and the guest banner is absent from the live bundle — the pause is fully off; no guest access on the live site.
7. **The pending drop-migration (`20261108020000_atomic_accounting.sql` is the accounting one; `20261201120000_drop_client_balances.sql` drops the funding tables) is NOT applied live** per its own header — so `client_balances` still exists in the live DB and `useClientBalance` would still return rows; the deadness of the balance UI is a *frontend* fact (no reachable caller), not a DB fact. Do not delete the tables based on this report alone — the migration header says the live apply is blocked on a separate decision (C-4 duplicate-submissions).
8. **Prior audits' live-verified items are not re-verified here** (static pass only). Anything marked "needs live probe" in this report (§1 notes 2, §7 client-assignment) is genuinely untested, not assumed.

---

## 11. Top findings for the parent (ranked)

1. **Client-assignment authorization is unproven server-side.** A client user can address any campaign/user in the `/client/submissions/:campaignId/user/:userId` URL; the page does no assignment check and `accounting_clip`'s role gate for client actors was not determinable statically. One live probe as `client_viewer`/`client_admin` on an unassigned campaign decides whether this is a real privilege-escalation hole. (§1 note 2, §7)
2. **The brand/client funding + top-up system is dead on both ends.** `ClientBalanceSection` dead, `AdminBalances` + `Launch` orphaned, `useClientBalance` has no live caller, and the pending migration deletes the tables. Either delete the code + apply the migration, or rebuild the flow — right now it is 1,800+ lines of misleading surface. (§2, §3d, §6, §8)
3. **Three orphaned pages + three dead landing sections + 20 dead UI primitives + 3 dead hook functions + 3 tables with no code references** (§8). The consequential dead code is the pages and the top-up loop; the rest is hygiene.
4. **Notifications miss the most important event.** No notification on clip approve/reject; delete-requests and admin-logs are write-only with no reader UI. (§6, §7)
5. **No pagination anywhere; several admin lists fetch unbounded rows** (`useAllSubmissions`, `useAllPayouts`, `useAllFinalSubmissions` have no `.limit()`). Fine at 25 users / 23 submissions; a scaling cliff, not a bug today. (§9)
6. **Brand post-approval experience is unbuilt** (no workspace, no sidebar section, no campaign-request path) and `brand`+`client` dual-role users lose their client nav via role priority. (§7)
7. **Small correctness notes:** `config.toml` project_id points at the old project (§0); `useMyBrandApplication` `.maybeSingle()` errors on duplicate rows (§4); silent wrong-role bounce with no message (§9); `AdminUserDetail` reachable only via payouts, not from Users (§2).
