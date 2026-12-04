# UI/UX Audit — Apex Clip Scale (Enterprise QA, Workstream I)

- **Live site:** https://amplifyclipping.lovable.app
- **Supabase project:** `ycvgjzbfsatzymqxbdpr`
- **Version at audit start:** git HEAD `3ce059f`, live bundle `index-DqlwB46V.js`
- **Audit date:** 2026-12-03 (IST)
- **Method:** static source audit (`src/pages`, `src/components`, `tailwind.config.ts`, `index.html`, `src/index.css`, `src/App.tsx`) + fetched-page analysis (`browser.open` live landing, `curl` of the live site and of every live campaign image URL) + anonymous PostgREST read of the live `campaigns` table (public publishable key shipped in the client, read-only).
- **Prior work built on:** `QA-AUDIT-REPORT.md` §10 + Addendum, `QA-BROWSER-FINDINGS.md` (creator journey + bypass run + admin journey, desktop 1919×998). Findings from those runs are verified against code below in §9 — several now have a confirmed code-level cause, two have code fixes present at HEAD but still unverified live, and two are contradicted by current code.

## ⚠️ BLOCKED — Live mobile-viewport browser pass

**Status: BLOCKED — cannot be performed by this agent.**

Reason: this workstream ran as a generic subagent with no access to a live browser (no tapping, scrolling, screenshots, or viewport resizing). A real mobile pass at ~390px width — checking the off-canvas sidebar, the `grid-cols-3` admin stat rows, the campaign cards, the submit form, and the landing hero on a phone — **needs the parent agent's browser**. Do not treat any mobile claim in this report as verified on a device: §1's mobile findings are static-code risks only. Everything below that says "static only" is in that category.

---

## 1. Responsive design (static)

### 1.1 Setup

- `index.html` has the correct viewport tag: `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`. ✓
- `tailwind.config.ts` defines **no custom breakpoints** — the default scale is used (`sm` 640, `md` 768, `lg` 1024, `xl` 1280). The container is capped at `2xl: 1200px`. Nothing wrong here, but there is no `xs`/sub-640 tier, so the 360–640px band is served entirely by base (unprefixed) classes.
- Mobile nav mechanism **exists in code**: `src/components/ui/sidebar.tsx` renders the sidebar as a `Sheet` (off-canvas drawer) when `useIsMobile()` is true (breakpoint 768px, `src/hooks/use-mobile.tsx`), and `src/components/app/AppLayout.tsx:22` shows the hamburger (`SidebarTrigger`, `lg:hidden`) in the top bar. The landing `Navbar.tsx:55` has its own hamburger (`md:hidden`) with a dropdown menu. Both are **unverified visually** — see BLOCKED note above.
- `AppLayout` content padding is `p-4 lg:p-8`; header `px-4 lg:px-8`. Base padding is phone-sane.

### 1.2 Responsive-coverage table (page × breakpoint handling)

Counts are occurrences of `sm:` / `md:` / `lg:` / `xl:` classes in each page file. "Handling" is a judgement: does the page's own layout collapse safely below 1024px (grids, flex rows, fixed widths)?

| Page | sm | md | lg | xl | Breakpoint handling (static) |
|---|---|---|---|---|---|
| Index (landing shell) | 0 | 0 | 0 | 0 | Shell only; sections carry their own classes. Hero uses `sm:`/`md:`/`lg:` (`text-5xl sm:text-6xl md:text-7xl lg:text-8xl`), stats `grid-cols-1 sm:grid-cols-3`. Landing sections are the best-covered part of the app. |
| Auth | 1 | 0 | 2 | 1 | Form is `max-w-md`-style centred card; decorative `w-[600px] h-[600px]` blur circle (`Auth.tsx:387`) is a fixed-size element — overflow risk on narrow screens (parent overflow not confirmed). |
| Dashboard | 7 | 0 | 4 | 0 | Stat grid `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` ✓; chart + side column `grid lg:grid-cols-3` (stacks below lg) ✓. |
| Campaigns | 1 | 2 | 0 | 2 | Card grid `grid md:grid-cols-2 xl:grid-cols-3` ✓; filter-chip row `overflow-x-auto` ✓ (scrolls, doesn't overflow). |
| CampaignDetail | 0 | 0 | 2 | 0 | Main grid `grid lg:grid-cols-3` (stacks below lg) ✓; banner `h-48` fixed height; submit form has no `sm:` handling — inputs are full-width by default, likely fine. |
| MySubmissions | 1 | 0 | 0 | 0 | Campaign cards stack; stalled-clip button `w-full` ✓. |
| MySubmissionClips | 12 | 0 | 0 | 0 | Good `sm:` coverage; URL text `truncate max-w-[200px] sm:max-w-md` ✓. |
| Profile | 2 | 0 | 2 | 0 | Two-column sections collapse via `lg:`; **no loading skeleton** (see §3). |
| Earnings | 0 | 0 | 3 | 0 | Stat grid `grid-cols-2 lg:grid-cols-4` — **2 columns even at 390px** (cramped $ amounts, static risk); detail grid `grid lg:grid-cols-3` ✓. |
| SocialAccounts | 4 | 2 | 0 | 0 | Cards stack; verification code `truncate` ✓. |
| Settings | 0 | 0 | 0 | 0 | Single-column stacked sections; no grid/flex-row hazards found. Low risk despite zero breakpoint classes. |
| BrandApplication | 0 | 0 | 0 | 0 | Centred `max-w-md` card; low risk. |
| ClientDashboard | 0 | 0 | 0 | 0 | Filter row `flex flex-wrap` ✓; relies on child `ClientCampaignWorkspace` (has its own responsive classes — not counted here). |
| ClientSubmissions | 0 | 0 | 0 | 0 | Same card pattern as AdminSubmissions (see below). |
| ClientCampaignSubmissions | 10 | 0 | 0 | 0 | Good `sm:` coverage. |
| ClientUserSubmissions | 29 | 0 | 0 | 0 | Best-covered admin/client page. |
| AdminDashboard | 3 | 2 | 3 | 0 | KPI grid `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` ✓; charts stack below lg ✓. |
| AdminSubmissions | 0 | 0 | 0 | 0 | Campaign cards: `flex items-center justify-between` with **no `flex-wrap`** and badge row that can overflow on narrow screens (static risk). |
| AdminCampaignSubmissions | 8 | 0 | 0 | 0 | Good `sm:` coverage. |
| AdminUserSubmissions | 41 | 0 | 0 | 0 | Best-covered page. |
| AdminCampaignPayouts | 7 | 0 | 0 | 0 | Cards `flex-col sm:flex-row` ✓. |
| AdminUserDetail | 29 | 0 | 0 | 0 | Good `sm:` coverage. |
| AdminPayouts (DEAD — unrouted, see §5) | 3 | 0 | 0 | 0 | N/A — not reachable. |
| AdminBrands | 0 | 0 | 0 | 0 | **Stat grid `grid-cols-3` with no breakpoint** (`AdminBrands.tsx:45`) — three stat cards squeezed into 390px; brand cards use `flex items-start justify-between` with no wrap. Static mobile risk. |
| AdminSocialAccounts | 8 | 0 | 0 | 0 | Good `sm:` coverage. |
| AdminUsers | 12 | 0 | 0 | 0 | Search row `min-w-[200px]` + `w-[140px] sm:w-[160px]` filter; rows truncate ✓. |
| AdminFinalReviews | 0 | 0 | 0 | 0 | Screenshot grid `grid-cols-3 gap-2` with no breakpoint (3 thumbs at 390px — cramped, static risk); header button `flex items-center justify-between` with no wrap; creator name has **no truncate** (see U-MED-04). |
| AdminCreateCampaign | 5 | 0 | 0 | 0 | Wizard; some `sm:` handling. |
| AdminAssignCampaign | 1 | 0 | 0 | 0 | Minimal handling; list rows use `min-w-0` + truncate ✓. |
| Contact / Terms / Privacy | 2 | 0 | 0 | 0 | Static prose pages; low risk. |
| ResetPassword | 0 | 0 | 1 | 0 | Centred card; low risk. |
| NotFound | 0 | 0 | 0 | 0 | Centred; low risk. |
| Launch (DEAD — unrouted, see §5) | 5 | 0 | 0 | 0 | N/A — not reachable. |

### 1.3 Overflow risks found in code (static)

- **No `<table>` elements anywhere in app code** — all lists are div cards, so there is no classic table-overflow hazard. The overflow risk is concentrated in flex rows without wrap and untruncated strings (see U-MED-04, U-MED-06).
- **Long strings:** most name/email/URL renderings use `truncate` inside `min-w-0` containers (good pattern, used in `AdminUsers`, `AdminCampaignPayouts`, `MySubmissionClips`, `AdminUserSubmissions`, `CampaignLeaderboard`). Exceptions: `AdminFinalReviews.tsx:214` creator name (no truncate), `AdminFinalReviews.tsx:215` campaign-name/date line (`text-muted-foreground/50`, no truncate).
- **Fixed widths:** only `w-[600px]` decorative blur (`Auth.tsx:387`), `w-[140px]/w-[110px]` selects (`AdminUsers.tsx:202,278`, inside a wrapping search row — acceptable), `min-w-[200px]` search input (`AdminUsers.tsx:192`), `min-w-[120px]` select (`AdminUserDetail.tsx:338`). No `w-[995px]`-scale fixed layout widths found.
- **Breadcrumb truncation is inconsistent:** `AdminUserDetail` / `AdminUserSubmissions` truncate crumbs at `max-w-[120px] sm:max-w-none`; `ClientUserSubmissions.tsx:150` truncates at `max-w-[120px]` with **no `sm:` release**, so the campaign crumb stays 120px even on desktop.

---

## 2. Broken images

### 2.1 Live verification (curl, 2026-12-03 ~05:39 UTC)

Anonymous PostgREST read of the live `campaigns` table returned 21 campaigns. Only 4 real campaigns carry an `image_url`; all 4 point at the **old Lovable-controlled project** `htkcortbngtlkjkmgbca.supabase.co` (not the live project `ycvgjzbfsatzymqxbdpr`). Every one fails:

| Campaign | Status | image_url host | Live check |
|---|---|---|---|
| Eclipse | active | `htkcortbngtlkjkmgbca.supabase.co/storage/v1/object/public/campaign-images/…/1795244255359.jpg` | **HTTP 400, body `{"statusCode":"404","error":"not_found","message":"Object not found","code":"NoSuchKey"}`** |
| She Viral | completed | `htkcortbngtlkjkmgbca…/1772242474503.jpg` | **HTTP 400, `NoSuchKey`** |
| Clip Gen | completed | `htkcortbngtlkjkmgbca…/1790918850982.jpg` | **HTTP 400, `NoSuchKey`** |
| cs2 | completed | `htkcortbngtlkjkmgbca…/1788320398214.jfif` | **HTTP 400, `NoSuchKey`** |
| All 17 QA/test campaigns (`QA-*`, `QA ADMIN TEST`, …) | mixed | `null` | No image — card falls back to gradient + icon (by design) |

Cross-checks on the same object paths: the live project bucket (`ycvgjzbfsatzymqxbdpr…/campaign-images/…/1795244255359.jpg`) → HTTP 400; the F19 target project (`okkdpeoykzkunkqiback…`, same path) → HTTP 400. **No copy of any campaign image exists on any project at the recorded path.**

### 2.2 Cause (code + history)

- **F19 ("campaign images fixed") did not survive the recreate.** `FIX-REPORT.md` says the 6 images were copied to `okkdpeoykzkunkqiback` and URLs updated — but the recreate (`RECREATE-REPORT.md`) migrated data from `okkdpeoykzkunkqiback` into the new live project `ycvgjzbfsatzymqxbdpr`, and the live rows still carry the original `htkcortbngtlkjkmgbca` URLs. The old Lovable project's storage objects have since been deleted (or the bucket wiped), so the URLs are now `NoSuchKey`.
- **No `onError` fallback on any campaign image.** `grep onError` across `src/` finds it only in `AdminFinalReviews.tsx` (screenshot proof images). All campaign-image render sites render a bare `<img src={campaign.image_url}>` and show a broken/empty block when it 404s:
  - `CampaignDetail.tsx:517-521` — `h-48` container, no background, no fallback → the 995×192 grey block from B-LOW-01.
  - `Campaigns.tsx:191-201` — fallback (gradient + icon) exists **only when `image_url` is null**; a non-null but dead URL still renders a broken image.
  - `AdminSubmissions.tsx:62-63`, `AdminCampaignPayouts.tsx:114-115`, `ClientSubmissions.tsx:65-66` — 48px thumbs, `alt=""`, no fallback.
- **Avatar images** (`participant.avatar_url`, `user.avatar_url`) have the same no-fallback pattern, but no live avatar URL was found to be broken in this pass (avatars come from `profiles.avatar_url`, mostly null → initial letter shown). Same latent defect, no live evidence.
- **Local assets are fine:** `src/assets/logo.png` and `src/assets/dashboard-preview.png` exist in the repo and are bundled; the landing preview image has a proper `alt` and `loading="lazy"` (`DashboardPreviewSection.tsx:39-44`). External images: only the `og:image` (`lovable.dev/opengraph-image-p98pqg.png`, not fetched) and font hosts (Google Fonts, onlinewebfonts — not fetched).

### 2.3 Broken-image table (summary)

| Image | Used on | Status |
|---|---|---|
| Eclipse banner | Campaign detail, Browse, admin lists | **BROKEN — object deleted on old project, no fallback** |
| She Viral / Clip Gen / cs2 banners | Browse, admin lists | **BROKEN — same cause** |
| Any new campaign image uploaded via AdminCreateCampaign | New campaigns | Uploads go to the **live** project's `campaign-images` bucket (`AdminCreateCampaign.tsx:286-292`, path `{user.id}/{Date.now()}.{ext}`) — path is correct for new uploads; old rows are the problem |
| Logo, dashboard preview | Landing, sidebar, auth | OK (bundled local assets) |
| Avatars | Admin/user lists | Latent no-fallback risk only; no broken live case found |

---

## 3. Empty / loading / error / success states

Legend: ✓ present · ~ partial/inline only · ✗ absent · (blank-screen risk noted where the loading path can leave a black page).

| Page | Empty | Loading | Error | Success feedback | Blank-screen risk? |
|---|---|---|---|---|---|
| Dashboard | ✓ `EmptyState` (recent activity, campaigns) | ✓ Skeletons ×5 | ✓ `ErrorState` | N/A (read-only) | No — skeletons render inside layout |
| Campaigns | ✓ `EmptyState` | ✓ Skeletons (`h-[360px]`) + "Loading…" count | ✓ `ErrorState` | N/A | No |
| CampaignDetail | ~ "No description provided" inline; no empty state for 0 submissions beyond tab count | ✓ Skeletons (`h-96`, `h-80`) | ✓ `ErrorState` (fetch failure distinguished from not-found, F-12) | ✓ Toast + per-clip results panel on submit | No — skeleton inside layout |
| MySubmissions | ✓ `EmptyState` | ✓ Skeletons | ✓ `ErrorState` | ✓ Toast on reprocess (full/partial/failed) | No |
| MySubmissionClips | ✓ inline (`submissions.length === 0`) | ✓ Skeletons | ✓ `ErrorState` (explicit "couldn't be loaded — may be a connection problem") | ✓ Toasts | No |
| Earnings | ✓ `EmptyState` ("No campaigns joined yet" + Browse CTA) | ✓ Skeletons | ✓ `ErrorState` | ✓ "Payout requested" toast + dialog confirm | No |
| Profile | ✗ (form renders; no empty concept) | **✗ No skeleton** — form renders immediately; data arrives via `useAuth` (ProtectedRoute spinner covers initial load, so low practical risk) | ✓ `ErrorState` (imported; toast-mapped save errors) | ✓ "Profile updated" toast | Low (guarded by route spinner) |
| Settings | ✗ (toggles render immediately) | ~ prefs toggles disabled while `prefsLoading`; **no skeleton/spinner** | ✓ `ErrorState` import; toast-mapped errors | ✓ "Password updated" toast | Low |
| SocialAccounts | ~ "No verified accounts yet" inline | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts on verify/copy/delete | No |
| Auth | N/A | ~ button spinner (`isPending`); no page skeleton | ✓ Inline field errors (zod) + toast | ✓ "Welcome back" toast | No |
| BrandApplication | ✓ Status screens for existing application (approved / rejected / under review) | ~ Full-page spinner while `isLoading` | ~ Toast only; no `ErrorState` | ✓ "Application submitted!" toast, then status screen on revisit | No |
| ResetPassword | N/A | ~ Button state | ~ Toast only | ✓ Toast | No |
| AdminDashboard | ~ Inline counts (0 renders as 0, no empty copy) | ✓ Skeletons ×4/×3 | ✓ `isError` handled (toast/empty) | ✓ Toasts (refresh/export) | **YES — see §3.1** |
| AdminSubmissions | ✓ Inline "No campaigns found" | ✓ Skeletons | ✓ `ErrorState` | N/A | **YES — see §3.1** |
| AdminCampaignSubmissions | ✓ Inline `participants.length === 0` | ✓ Skeletons | ✓ `ErrorState` (F-05: fetch failure never renders as silent empty) | ✓ Toasts | **YES — see §3.1** |
| AdminUserSubmissions | ✓ Inline `submissions.length === 0` | ✓ Skeletons | ✓ `ErrorState` (F-05) | ✓ Toasts (approve/reject/refresh) | **YES — see §3.1** |
| AdminCampaignPayouts | ✓ Inline "No campaigns found" / `participants.length === 0` | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts (verify payment) | **YES — see §3.1** |
| AdminUserDetail | ✓ Inline `submissions.length === 0`, `userPayouts.length === 0` | ✓ Skeletons | ✓ `ErrorState` (F-05) | ✓ Toasts | **YES — see §3.1** |
| AdminFinalReviews | ✓ `EmptyState` ("No submissions found") | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts (approve/reject) | **YES — see §3.1** |
| AdminUsers | ✓ Inline "No users found" | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts (role/ban) | **YES — see §3.1** |
| AdminSocialAccounts | ✓ Inline "No verified accounts yet" | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts | **YES — see §3.1** |
| AdminBrands | ✓ Inline `pendingApps.length === 0` branch | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts | **YES — see §3.1** |
| AdminCreateCampaign | N/A (wizard) | ~ Step-local `isPending` on submit; **no page skeleton** | ~ Toast-mapped zod + server errors | ✓ "Campaign created!" toast | **YES — see §3.1** |
| AdminAssignCampaign | ✓ Inline "No campaign assignments yet" | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts | **YES — see §3.1** |
| ClientDashboard | ✓ `EmptyState` ("No campaigns assigned") | ✓ Skeletons | **✗ No `ErrorState`** (only `campaignsLoading` handled) | N/A | No |
| ClientSubmissions | **✗ No empty branch found** (no `EmptyState`, no `length === 0` copy) | ✓ Skeletons | ✓ `ErrorState` | N/A | No |
| ClientCampaignSubmissions | ✓ Inline `participants.length === 0` | ✓ Skeletons | ✓ `ErrorState` (F-05) | ✓ Toasts | No |
| ClientUserSubmissions | ✓ Inline `submissions.length === 0` | ✓ Skeletons | ✓ `ErrorState` | ✓ Toasts | No |
| Contact / Terms / Privacy | N/A (static) | N/A | N/A | N/A | No |
| NotFound | N/A | N/A | N/A (is the error page) | N/A | No |

### 3.1 The blank-black-screen mechanism (B-ADMIN-04 — confirmed in code)

Every admin page **does** have in-component skeletons — so the 5–20s blank black screen from the admin browser journey does **not** come from the pages. It comes from `src/App.tsx`:

```tsx
const AdminDashboard = lazy(() => import("./pages/AdminDashboard")); // …all 12 admin pages lazy
<Suspense fallback={null}>   {/* ← no fallback UI at all */}
```

On first navigation to any `/admin/*` route, React suspends while the chunk loads and renders **literally nothing** (`fallback={null}`) over the app's near-black background (`--background: 0 0% 3%`). On a slow connection that is a 5–20s black page with no spinner, no skeleton, no text. `ProtectedRoute`'s own spinner does not help — it renders only while auth/role loads, before the lazy chunk resolves. Fix direction (not applied — audit only): give the `Suspense` a spinner/skeleton fallback. The same `fallback={null}` also affects nothing else (creator pages are eagerly imported).

---

## 4. Form validation

| Form | Client-side validation | Server-enforced? | Error-message quality |
|---|---|---|---|
| Sign-up (`Auth.tsx:53-60`) | Zod: email format, password ≥ 6 chars; inline field errors | Supabase Auth enforces ≥ 6 chars server-side; **no email confirmation** (`mailer_autoconfirm` — instant dashboard access, B-LOW-03); **no CAPTCHA** | Friendly ("Invalid email address", "Password must be at least 6 characters") |
| Sign-in (`Auth.tsx`) | Same zod schemas; wrong-password returns a clean error (verified in browser run) | Supabase Auth | Friendly |
| Forgot / reset password (`Auth.tsx:62-75`, `ResetPassword.tsx`) | Email presence check client-side | Supabase built-in mailer (no SMTP configured — delivery unconfirmed, see QA-AUDIT-REPORT §11 F2) | Friendly ("Check your email"); failure path surfaces raw error via toast |
| Submit clip (`CampaignDetail.tsx:164-180` + `useSubmissions.ts`) | `validateClipUrl` per platform (inline red error + toast); batch dedup; terms checkbox required; verification gate disables submit | Yes — `process-submission` re-validates (platform rules, min_views, hashtags, links, assertion binding) | Mostly friendly; **raw-DB leak fixed at HEAD** (see §9 B-MED-01). **But:** the submit button's `disabled` set (`CampaignDetail.tsx:732`) does **not** include URL validity — invalid URL leaves the button looking enabled (B-LOW-06, confirmed) |
| Create campaign (`AdminCreateCampaign.tsx`) | Full Zod schema per wizard step (name, description, requirements, niche, platforms, image, budget, RPM, min views, duration, hashtags, links) + image upload validation | Via `create-campaign` edge function — **server-side validation not verified in this workstream** (flagged, not asserted) | Friendly, field-level |
| Final submission (`FinalSubmissionForm.tsx`) | Video-link validation, 3 screen recordings required, analytics recording required, demographics screenshot required (client toast, `:217`); file type/size checks | **Not enforced server-side** per backend audit (B-BE-01: a final without demographics can still be approved) — client-only gate | Friendly |
| Payout request (`Earnings.tsx:116-133`) | Min $10 (`MIN_PAYOUT_AMOUNT`); payout-destination regex (PayPal email / Solana wallet, same regexes as Profile) | RPC `accounting_request_payout` enforces minimum/balance; **but substitutes the requested amount with `final_earnings`** (E1, backend audit) — the UI confirms an amount the server will not pay | Friendly; confirmation dialog exists ("Confirm Payout Request") + "Payout requested" toast |
| Profile edit (`Profile.tsx:20-28`) | PayPal email + Solana wallet regexes; avatar file type + 2MB limit | RLS update only; no server-side format validation noted | Friendly |
| Change password (`Settings.tsx:121-123`) | Current password required, new ≥ 6, confirm must match | Supabase Auth (≥ 6) | Friendly |
| Social account add/verify (`SocialAccounts.tsx`) | Username trim/strip-`@` in hook (F11, client); verification code copy/verify flow with spinner | Bio-check edge functions (`verify-*-bio`) | Friendly; verify button shows spinner while `verifyingId` matches |
| Brand application (`BrandApplication.tsx:40-50`) | Zod, field-level errors | `createApplication` mutation → table insert (RLS); no server validation noted | Friendly |
| Admin user role/ban, payout actions | Selects/buttons; no free text except reject reasons (required when rejecting) | Edge functions / RLS | Friendly |

**Leak check:** `mapErrorToUserMessage` (`src/lib/errorMapping.ts:6-36`) now maps the duplicate-constraint text to "This clip was already submitted." and any other `violates unique constraint` text to "This record already exists." — the B-MED-01 class is handled at HEAD (see §9). Other raw-error surfaces: `CampaignDetail` submit `catch` shows `error.message` verbatim for non-duplicate failures; `fetch-social-profile` failure in `useSubmissions.ts:587` interpolates `error?.message || data?.error` into a creator-facing string — a raw edge-function error can still reach the user there.

---

## 5. Navigation consistency

### 5.1 Sidebar links vs route table — all sidebar links resolve

Every `AppSidebar.tsx` item maps to a real route in `src/App.tsx`:

| Sidebar section | Links | Route present? |
|---|---|---|
| Main (creator) | Dashboard `/dashboard`, Browse Campaigns `/campaigns` | ✓ ✓ |
| Account (creator) | My Profile `/profile`, My Submissions `/my-submissions`, Earnings `/earnings`, Social Accounts `/social-accounts`, Settings `/settings` | ✓ all |
| Main (client) | Client Dashboard `/client`, Manage Submissions `/client/submissions` | ✓ ✓ |
| Account (client) | My Profile `/profile`, Settings `/settings` | ✓ ✓ |
| Admin | Admin Panel `/admin`, Create Campaign `/admin/create-campaign`, Submissions `/admin/submissions`, Final Reviews `/admin/final-reviews`, Payouts `/admin/payouts`, Brand Applications `/admin/brands`, Verify Accounts `/admin/social-accounts`, Manage Users `/admin/users`, Assign Campaigns `/admin/assign-campaigns` | ✓ all |
| Footer | Profile block → `/profile`; Sign Out → `/` | ✓ ✓ |

**No dead sidebar links. No sidebar link 404s.**

### 5.2 Routes with no nav entry (reachable only by link/redirect — by design or by gap)

| Route | Reachable via | Verdict |
|---|---|---|
| `/campaigns/:id` | Campaign cards | ✓ by design |
| `/my-submissions/:campaignId` | My Submissions cards | ✓ by design |
| `/admin/submissions/:campaignId`, `…/user/:userId` | Admin Submissions cards | ✓ by design |
| `/admin/payouts/campaign/:campaignId`, `…/user/:userId` | AdminCampaignPayouts cards | ✓ by design |
| `/client/submissions/:campaignId`, `…/user/:userId` | Client lists | ✓ by design |
| `/brand-application` | Landing CTAs (Hero, HowItWorks, FinalCTA, Footer, Contact), `Auth.tsx:104` role redirect | ✓ by design (no sidebar entry is correct — it's a pre-workspace page) |
| `/reset-password` | Email link only | ✓ by design |
| `/auth`, `/terms`, `/privacy`, `/contact` | Landing / footer | ✓ by design |
| `/index` | Redirects to `/` | ✓ |

### 5.3 Dead code / dead links found

- **`AdminPayouts.tsx` is unrouted dead code.** It is not imported anywhere (`grep AdminPayouts App.tsx` → no hits). It contains the **only** Approve / Reject / Mark-paid payout controls in the codebase (`AdminPayouts.tsx:144-155`, calling `process-payout`). The route `/admin/payouts` instead renders `AdminCampaignPayouts`, whose only action is "Verify Payment" (`AdminCampaignPayouts.tsx:260-271`). **This is the code-level cause of B-ADMIN-02** (see §9).
- **`Launch.tsx` is unrouted dead code.** No `/launch` route in `App.tsx`; nothing imports it. It duplicates `AdminCreateCampaign.tsx` (same wizard, same image-upload code). Listed as dead in QA-AUDIT-REPORT §12-13 as well.
- **Footer `#campaigns` anchor is dead.** `Footer.tsx:67` links to `#campaigns`, but **no landing section has `id="campaigns"`** — and `CampaignsPreviewSection.tsx` (the section that would carry it) is **not rendered on `Index.tsx` at all** (nor are `MetricsSection` or `LaunchCampaignSection` — all three are imported nowhere except their own files). The navbar's anchor links (`#features`, `#how-it-works`, `#faq`) do resolve (`WhoItsForSection id="features"`, `HowItWorksSection id="how-it-works"`, `FAQSection id="faq"`).
- **Navbar "Campaigns" discrepancy:** the browser run reported nav items "Features / How It Works / Campaigns / Get Started", but current code (`Navbar.tsx:17`) has links `["Features", "How It Works", "FAQ"]` + a "Get Started" button — **no Campaigns link**. Either the nav changed between bundles (`DBjbrHEB` at browser-run time vs `DqlwB46V` now) or the run misread it. Flagged, not resolved — worth a 10-second check on the next live pass.
- **Hero stats drift (same class):** the browser run reported hero stats "$1M+ paid, 10K+ creators, 50M+ views, 500+ campaigns"; current code (`HeroSection.tsx:7-11`) shows "2.4M+ Views Delivered, 500+ Active Creators, 98% Payout Rate" — and the live fetch in this audit confirms the latter. The numbers changed between bundles; they are hardcoded marketing claims in both versions, not live data.
- **Catch-all:** `*` → `NotFound.tsx` — proper 404 page with "Return Home" button. It also `console.error`s on every 404 (log noise, U-LOW-06).

---

## 6. Accessibility basics (from code)

| Check | Result |
|---|---|
| `aria-label` on icon-only buttons | **5 total in all app code** (`Profile.tsx:156` avatar, `Settings.tsx:190` password toggle, `AppSidebar.tsx:172` sign-out, `Footer.tsx:37,48` social links). **11 icon-only buttons have none:** copy-email / copy-wallet (`AdminPayouts.tsx:97,109` — dead code, but still), row menu (`AdminUsers.tsx:293`), image remove (`AdminCreateCampaign.tsx:476`, `AdminUserDetail.tsx:482,507`, `Launch.tsx:495`), clip remove (`CampaignDetail.tsx:700`), delete/copy account (`SocialAccounts.tsx:66,74`), notification bell (`NotificationBell.tsx:45`), sidebar trigger (`AppLayout.tsx:22`, hamburger with no label). Screen-reader users get "button" with no name on all of these. |
| Label association on form inputs | `htmlFor`/`Label` used on only **7 of 33 pages** (`AdminCreateCampaign`, `Auth`, `BrandApplication`, `CampaignDetail`, `Launch`, `ResetPassword`, `Settings`). The other 26 pages rely on placeholders or adjacent text: search/filter inputs, admin review fields, payout dialogs, and most list filters have **no associated `<label>`**. (shadcn `Label` + `Input id=` pattern exists — it just isn't used consistently.) |
| Focus states | ✓ Present at the primitive level: `button.tsx` and `input.tsx` both define `focus-visible:ring-2` (+ `ring-primary/30` on inputs). Sidebar menu buttons also have `focus-visible:ring-2`. No page was found removing focus outlines. |
| Keyboard support in modals/dropdowns | ✓ Radix-based (`dialog.tsx`, `dropdown-menu.tsx`, `select.tsx`, `sheet.tsx`, `alert-dialog.tsx` are all Radix primitives) — focus trapping, Esc-to-close, and arrow-key navigation come from Radix. **Not live-tested** (keyboard tab-through needs the browser pass). One risk: the mobile sidebar `SheetContent` hides its close button (`[&>button]:hidden`, `sidebar.tsx:160`) — keyboard users must use Esc or the trigger to close; acceptable but worth a live check. |
| Color contrast risks | Base tokens are fine (`--muted-foreground: 0 0% 65%` on near-black ≈ 7:1). Risk is the **opacity-suffixed variants**: `text-muted-foreground/40` (15 instances), `/50` (49), `/60` (52) — e.g. `AdminFinalReviews.tsx:215` campaign/date line at `/50`, `Dashboard.tsx:282` at `/50`, footer links at `/60`. At 12px these fall well below WCAG AA 4.5:1 for normal text. Also `text-muted-foreground/20` icon (`Campaigns.tsx` empty-image icon) is decorative-only — acceptable. Status text uses saturated colors on tinted backgrounds (emerald/amber/red on `…/10` fills) — generally fine, but the yellow-400-on-dark "Unverified" badge and yellow-500 "Campaign Paused" headings are the weakest pairings. |
| Reduced motion | **No `prefers-reduced-motion` handling** in `src/index.css` or any landing/app component. `.page-enter`, `.stagger-enter > *`, `.animate-fade-up`, and the hero word-rotate all start at `opacity: 0` and animate in — users with reduced-motion enabled still get the full animation, and if an animation ever fails to run, content starts invisible. (`App.css:30` has a `no-preference` media query, but `App.css` is the unused Vite default — not imported by the app shell.) |
| Touch targets | Most buttons meet 40px+ (`h-12` auth inputs, `h-10` nav). Exceptions: `h-6 w-6` copy buttons (`AdminPayouts.tsx`, dead), `h-8 w-8` row/menu buttons (`AdminUsers.tsx:293`, `SocialAccounts.tsx:66,74`), `h-7` role select (`AdminUserDetail.tsx:338`) — below the 44px WCAG target, relevant on the phone pass. |
| `alt` text | Campaign images use `alt={campaign.name}` ✓; avatars use `alt=""` (decorative — correct, since the name is adjacent); logo `alt="Amplify"` ✓; landing preview has descriptive alt ✓. |

---

## 7. Typography / spacing / alignment (code-visible)

- **Chart y-axis clipping (B-ADMIN-05 — mechanism confirmed).** `ViewsChart.tsx` sets `<YAxis width={50}>` with `tickFormatter={formatNumber}` where `formatNumber` has **no billions tier**: `≥1M → (n/1e6).toFixed(1)+"M"`. The admin total is ~1.0 trillion views, so the axis renders "1000011.4M" (9 chars at 12px ≈ 65px+) inside a 50px gutter → clipped to "000.0M", exactly as the browser run saw. The same formatter is duplicated in `AdminDashboard.tsx:140-144` (KPI value "1000011.4M") and `CampaignDetail`/dashboard charts. Fix direction: add a `B` tier (and a wider YAxis or `width="auto"`).
- **Radii are consistent** (`--radius: 0.75rem`; cards `rounded-2xl`, pills `rounded-full`, inputs `rounded-xl`) — no systematic radius drift found.
- **Heading scale:** hero `text-5xl → lg:text-8xl` with `leading-[1.05]`; section headings use `font-display` (Coolvetica with Space Grotesk/system fallbacks). No clipped-heading mechanism found in code for B-LOW-04 (see §9).
- **Stat-value overflow:** KPI cards render `formatNumber(totalViews)` in `text-2xl font-display` — a 9-character "1000011.4M" fits, but the value is meaningless (see above).
- **Duplicate list entries (B-ADMIN-06):** "QA-SEC-TEST-CAMPAIGN-2" appears twice in the live table (two rows, same name — confirmed in the PostgREST read: two `QA-SEC-TEST-CAMPAIGN-2` rows, both active, `image_url: null`). The UI renders both identically with no dedup or disambiguation (same name, same status) — a data issue surfaced as a UI confusion; no UI-level dedup exists.
- **Sidebar email truncation (B-ADMIN-07, partial):** `AppSidebar.tsx` footer truncates the email with `truncate` — the "qa-admin-test-202…" rendering is **by design**, but there is no `title` attribute/tooltip, so the full email is unreachable from the sidebar. Same for the name (`truncate`, no title).
- **Inconsistent crumb truncation:** see §1.3 (120px cap released at `sm:` in admin pages, never released in `ClientUserSubmissions.tsx:150`).

---

## 8. Confusing / incomplete journeys (from code)

| # | Journey | Dead end / missing feedback (code evidence) |
|---|---|---|
| J1 | **Brand post-approval** (HIGH) | `Auth.tsx:104` routes role `brand` → `/brand-application`; `BrandApplication.tsx:73-118` shows an approved brand "Application Approved! … We'll set up your campaign and be in touch." with a single "Go to Dashboard" button → `/dashboard`, the **creator** dashboard. `roles.ts:16-22` confirms `brand` is not in `CLIENT_ROLES` (`client_admin/manager/viewer` only) and has no workspace. An approved brand has nowhere to go and nothing to do. This is the UI side of B-BE-03. |
| J2 | **Submit clip — progress feedback** (HIGH) | `useSubmissions.ts` has an `onStage` callback (stage + attempt number, e.g. `clip_url (attempt 1/2)`) but **`CampaignDetail.tsx` never passes it** — it passes only `onProgress` (per-clip done/total). The submit button therefore reads "Checking clip 0 of 1…" for the entire bounded wait (up to 2×60s fetch attempts + backoff + 60s process timeout ≈ 2+ min) with no attempt, stage, or elapsed-time text. The code fix for the hang exists (see §9) but the UI still *looks* hung. |
| J3 | **Reprocess stalled clip** | `MySubmissions.tsx:51-75` does show per-campaign "Reprocessing…" with a spinner and a full/partial/failed toast — the button feedback is adequate. The gap is upstream: `useReprocessSubmission` (`useSubmissions.ts:674-680`) accepts `onStage` but `MySubmissions` doesn't pass it, and the reprocess path calls `process-submission` directly with the same 60s timeout — a slow reprocess shows only the static "Reprocessing…" label for up to a minute per clip with no per-clip progress. |
| J4 | **Admin view refresh (B-ADMIN-03)** | Per-clip Refresh (`AdminUserSubmissions.tsx:339-348`) and "Refresh All Views" (`AdminDashboard.tsx:175-182`) both disable while running and spin the icon — but the label never changes ("Refresh" / "Refresh All Views") and there is no progress text, elapsed time, or per-item status during a 60–90s refresh. The browser run's "no spinner" is **not reproduced in current code** (spinner exists); the *perceived* defect — a silent, unbounded-looking wait — stands. |
| J5 | **Payout request → re-request after rejection** | UI: after a rejected payout, `Earnings.tsx` shows the rejected record with a "Fix it and resend" hint and a resend count (`Earnings.tsx:344`) — but the server blocks re-requests permanently (`payouts_one_campaign` includes `rejected`; backend audit T-BE-05i). The UI promises a path the backend denies. Cross-ref backend audit; UI copy should not offer resends it cannot honour. |
| J6 | **Payout request confirmation** | The dialog + "Payout requested" toast exist (`Earnings.tsx:427-442,131`) — the journey is complete on the surface. The gap is accuracy, not feedback: the confirmed amount is silently replaced server-side (E1). |
| J7 | **Campaign rules (B-LOW-02)** | `CampaignDetail.tsx:563-570` renders `campaign.requirements` **only if non-empty**; required hashtags, required links, and `min_payout_views` are **never rendered anywhere on the page** (grep: zero hits) even though the submit path enforces them server-side. Eclipse has no description and no requirements, so the creator sees "No description provided." and nothing else — no content rules, no prohibited-content list, no payout threshold. The checkbox ("I confirm that my clips meet all campaign requirements") asks agreement to rules the page never shows. |
| J8 | **New creator → first submit** | Verification gate blocks submit until a social account is verified, which requires editing a real account's bio (product gap, already recorded in QA-BROWSER-FINDINGS). UI-side: the gate message is clear ("You must verify your tiktok/instagram account before submitting clips") and the button is disabled with "Verification Required" — the block is communicated, not silent. |
| J9 | **Admin campaign edit** | No edit UI exists (B-ADMIN-01): detail page offers Export CSV / Pause / End / Delete only; `/admin/edit-campaign/:id` → NotFound. The edit path exists only via API. |
| J10 | **Delete-account flow** (`Settings.tsx:148-164`) | "Account deletion requested" toast says support will delete data and confirm — but there is no in-app status for the request afterwards, and the user is signed out immediately. Acceptable, but the confirmation ("support will … confirm once it's done") has no visible follow-up channel in the app. |

---

## 9. Verification of prior browser findings against code

| Finding | Browser evidence | Code verdict at HEAD `3ce059f` |
|---|---|---|
| B-CRIT-01 Submit hangs forever | Button stuck "Checking clip 0 of 1…" 60s+, no toast/timeout | **Fix present in code, UNVERIFIED live.** `useSubmissions.ts:19-20,232,517-519` bounds each fetch attempt at 60s (`SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS`, 2 attempts) and `process-submission` at 60s (`SUBMIT_PROCESS_TIMEOUT_MS`, `:22,624`), with per-clip "saved as pending" outcomes. Live bundle `index-DqlwB46V.js` (fetched in this audit) contains the fix strings ("Could not fetch views for this clip", "already submitted"). **But:** the attempt/stage progress is never displayed (J2), so the UI still reads identically to a hang for ~2 min; and no browser run has proven the fix on the live bundle. Do not close B-CRIT-01 until a live submit completes in-browser. |
| B-MED-01 Duplicate leaks constraint name | Toast showed raw `submissions_one_active_clip_per_creator` | **Fix present in code, UNVERIFIED live.** `lib/errorMapping.ts:22-28` maps it to "This clip was already submitted."; the insert path (`useSubmissions.ts:504-513`) routes through it; the string is in the live bundle. Needs one live duplicate-submit to confirm. |
| B-LOW-01 Banner image broken | 995×192 grey block, detail + list | **CONFIRMED + root-caused** (§2): all 4 live image URLs are `NoSuchKey` on the old project; no `onError` fallback anywhere on campaign images. |
| B-LOW-02 No rules section | No rules/guidelines on campaign detail | **CONFIRMED** (J7): requirements render only if set; hashtags/links/min-payout-views never rendered. |
| B-LOW-03 No email confirmation | Instant dashboard access on sign-up | **CONFIRMED** (by design side-effect): `mailer_autoconfirm`; no confirmation step in `Auth.tsx`. |
| B-LOW-04 Hero heading clipped after logout | "Turn Views Into Revenue" cut off behind header | **NOT reproduced in static code.** Hero has `pt-20` clearing the fixed `h-16` navbar; heading is `opacity-0 animate-fade-up` (entrance animation) inside an `overflow-hidden` section. Only candidate mechanism is the entrance animation + fixed-navbar overlap interplay; needs the live pass. Live fetch in this audit shows the heading text rendering ("Turn Views Into Revenue"). |
| B-LOW-05 Blank grey / loading areas | Dashboard + detail show large blank grey before content | **PARTIALLY confirmed.** In-component skeletons exist (grey blocks are the intended loading state), but the admin blank-black-screen has a distinct cause (§3.1, `Suspense fallback={null}`). The creator-side "large blank grey area" is the skeleton state itself — it is working as designed, just slow. |
| B-LOW-06 Submit button enabled with invalid URL | Button looks enabled; only toast blocks | **CONFIRMED** (`CampaignDetail.tsx:732`): `disabled` covers pending / terms / verification only — URL validity is not in the set. |
| B-ADMIN-01 No campaign edit UI | No Edit button; guessed route 404s | **CONFIRMED**: no edit button/route in code; only Pause/End/Delete/Export. |
| B-ADMIN-02 No payout action controls | Payout cards not clickable, no approve/reject/paid | **CONFIRMED + root-caused** (§5.3): the page with the controls (`AdminPayouts.tsx`) is unrouted dead code; the routed page has only "Verify Payment". |
| B-ADMIN-03 View refresh slow and silent | 60–90s, button stuck disabled, "no spinner" | **PARTIALLY contradicted**: both refresh buttons DO spin an icon and disable while running in current code (J4). The silent-long-wait perception stands (no progress text/elapsed time). The browser run may predate the spinner or the 14px icon spin was not noticeable. |
| B-ADMIN-04 Admin pages blank 5–20s | Blank black screen before content | **CONFIRMED + root-caused** (§3.1): `<Suspense fallback={null}>` around all lazy admin routes. |
| B-ADMIN-05 "1000011.4M" views, clipped y-axis | Implausible total; axis shows "000.0M" | **CONFIRMED + root-caused** (§7): `formatNumber` has no billions tier; `YAxis width={50}` clips the 9-char label. |
| B-ADMIN-06 Duplicate list entries | QA-SEC-TEST-CAMPAIGN-2 twice in Submissions + Payouts | **CONFIRMED as data**: two live rows share the name (PostgREST read); UI renders both with no dedup/disambiguation. |
| B-ADMIN-07 Long names overflow; sidebar truncates email | 100-char names overflow cards; email "qa-admin-test-202…" | **CONFIRMED for Final Reviews** (`AdminFinalReviews.tsx:214` name has no truncate); **NOT reproduced for Payouts** in current code (name + email both truncate inside `min-w-0`); sidebar truncation is by-design `truncate` with no `title` fallback. |
| B-ADMIN-08 Hh overspent $2,438 / $1,000 | Stale stored `spent_budget` | Display/data issue, not UI — see backend audit (B-BE-06/07). UI renders the stored figure faithfully. |
| B-ADMIN-09 QA ADMIN TEST card broken image | Empty/broken image placeholder | **CONFIRMED as the same defect as B-LOW-01** for any campaign with a dead `image_url`; note the QA ADMIN TEST campaign itself has `image_url: null` in the live table, so its card should show the gradient fallback — the browser run's broken placeholder on that card suggests it was created with an image or the run saw a different state. Minor inconsistency, not pursued. |

---

## 10. Bug list (UI/UX workstream only)

Severity is UI/UX impact; backend/money defects (E1, B-BE-01/02/03-server, B-BE-06) are cross-referenced, not re-filed.

### High

| ID | Title | Evidence |
|---|---|---|
| **U-HIGH-01** | All 4 real campaign images are dead (`NoSuchKey` on old project); no `onError` fallback on any campaign image | §2. Every campaign surface shows a broken/empty block for Eclipse, She Viral, Clip Gen, cs2. F19's fix did not survive the recreate. |
| **U-HIGH-02** | Admin pages render a blank black screen for 5–20s on first visit (`Suspense fallback={null}`) | §3.1, `App.tsx`. B-ADMIN-04 root cause. |
| **U-HIGH-03** | Payout approve/reject/mark-paid controls exist only in unrouted dead code (`AdminPayouts.tsx`); routed `/admin/payouts` has only "Verify Payment" | §5.3. B-ADMIN-02 root cause. An admin cannot pay a payout from the browser. |
| **U-HIGH-04** | Approved brand dead-ends: "Application Approved!" → "Go to Dashboard" → creator dashboard; no brand workspace exists | §8 J1, `BrandApplication.tsx:103-108`, `Auth.tsx:104`, `roles.ts`. B-BE-03 UI side. |
| **U-HIGH-05** | Submit progress never advances per attempt — button reads "Checking clip 0 of 1…" for the whole ~2 min bounded wait (`onStage` never wired in `CampaignDetail.tsx`) | §8 J2. The B-CRIT-01 timeout fix exists but the UI still looks hung; unverified live. |

### Medium

| ID | Title | Evidence |
|---|---|---|
| **U-MED-01** | Campaign detail never shows required hashtags, required links, or min-payout-views; requirements render only if set; creators agree to unseen rules | §8 J7. B-LOW-02 root cause. |
| **U-MED-02** | Submit button stays visually enabled with an invalid URL (validity not in `disabled` set) | §9 B-LOW-06, `CampaignDetail.tsx:732`. |
| **U-MED-03** | Chart numbers unreadable at scale: `formatNumber` has no billions tier ("1000011.4M") and `YAxis width={50}` clips labels | §7. B-ADMIN-05 root cause. |
| **U-MED-04** | Long creator names overflow Final Reviews cards (name has no `truncate`); sidebar email truncated with no tooltip | §1.3, §7. B-ADMIN-07 (Final Reviews half). |
| **U-MED-05** | Footer `#campaigns` anchor dead; `CampaignsPreviewSection`, `MetricsSection`, `LaunchCampaignSection` unrendered dead components | §5.3. |
| **U-MED-06** | 8 pages with zero responsive classes; fixed `grid-cols-3` stat rows (`AdminBrands`, `AdminFinalReviews` thumbs) and unwrapped flex rows (`AdminSubmissions`, `ClientSubmissions`) are mobile overflow risks | §1.2 (static only — needs the BLOCKED mobile pass to confirm). |
| **U-MED-07** | Accessibility: 11 icon-only buttons without `aria-label`; 26 of 33 pages have no associated form labels; 116 low-contrast `muted-foreground/40–/60` text instances; no `prefers-reduced-motion` handling | §6. |
| **U-MED-08** | Payout "resend" hint shown to creators (`Earnings.tsx:344`) for a re-request the server permanently blocks | §8 J5 (backend T-BE-05i). UI promises a path that cannot succeed. |
| **U-MED-09** | Admin refresh actions (60–90s) show only a spinning 14px icon with a static label — no progress text, elapsed time, or per-item status | §8 J4. B-ADMIN-03 perception half. |

### Low

| ID | Title | Evidence |
|---|---|---|
| **U-LOW-01** | Duplicate campaign names render identically with no dedup/disambiguation (QA-SEC-TEST-CAMPAIGN-2 ×2) | §7. B-ADMIN-06. Data issue surfaced as UI confusion. |
| **U-LOW-02** | Auth page decorative `w-[600px]` blur circle is a fixed-size element — narrow-screen overflow risk (static) | §1.2. |
| **U-LOW-03** | Earnings stat grid stays 2-column at 390px (`grid-cols-2 lg:grid-cols-4`) — cramped amounts on phones (static) | §1.2. |
| **U-LOW-04** | Client breadcrumb campaign name capped at 120px on all widths (missing `sm:` release) | §1.3, `ClientUserSubmissions.tsx:150`. |
| **U-LOW-05** | Raw edge-function error text can still reach creators via the `fetch-social-profile` failure string in `useSubmissions.ts:587` | §4. Same class as B-MED-01, narrower path. |
| **U-LOW-06** | `NotFound.tsx` logs `console.error` on every 404 (log noise) | §5.3. |
| **U-LOW-07** | Hero heading clip (B-LOW-04) not reproduced in static code; only candidate is entrance-animation + fixed-navbar interplay | §9. Needs the live pass. |
| **U-LOW-08** | Navbar "Campaigns" link and hero stats reported by the browser run do not match current code — bundle drift between runs, unresolved | §5.3. Needs a 10-second live check. |
| **U-LOW-09** | Profile/Settings render with no loading skeleton (low practical risk — ProtectedRoute spinner covers initial load) | §3. |
| **U-LOW-10** | `ClientSubmissions.tsx` has no empty state (no `EmptyState`, no `length === 0` copy) — a client with no submissions sees a bare list area | §3. |
| **U-LOW-11** | `ClientDashboard.tsx` has no `ErrorState` — a failed assigned-campaigns fetch has no error UI | §3. |
| **U-LOW-12** | Small touch targets below 44px: `h-8 w-8` row/menu buttons, `h-7` role select | §6. |

---

## Appendix — method notes and limits

- **Pages audited:** all 33 files in `src/pages` + `AppSidebar`, `AppLayout`, `NavLink`, `ProtectedRoute`, landing sections, `ViewsChart`, `CampaignLeaderboard`, `FinalSubmissionForm`, `FinalSubmissionTimeline`, `NotificationBell`, `ui/sidebar`, `ui/button`, `ui/input`, `ui/skeleton`, `ui/empty-state`, `ui/ErrorState`, `tailwind.config.ts`, `index.html`, `src/index.css`, `src/App.tsx`, `src/hooks/useSubmissions.ts`, `src/hooks/use-mobile.tsx`, `src/lib/errorMapping.ts`, `src/lib/roles.ts`.
- **Live checks actually performed:** `curl` of the live homepage (viewport meta present, bundle `index-DqlwB46V.js`); `browser.open` of the live landing (hero text + stats render); anonymous PostgREST read of live `campaigns` (21 rows, 4 with `image_url`); `HEAD`+`GET` on all 4 live image URLs and same-path checks on the live and F19-target buckets; string check of the live bundle for the B-CRIT-01/B-MED-01 fix strings.
- **Not performed (out of scope / blocked):** any live-browser interaction; any mobile-viewport check (BLOCKED — see header); console-error observation; server-side validation review of edge functions (only noted where the UI depends on it); live submit/duplicate/reprocess runs (needed to close B-CRIT-01 and B-MED-01 — the code fixes are present and in the live bundle, but no browser run has proven them).
- **Secrets hygiene:** the live `campaigns` read used the publishable key hardcoded in `src/integrations/supabase/client.ts` — public by design, shipped to every visitor in the JS bundle. No secret values are recorded in this report. The registered Supabase connector credential was tried and returns 401 on all three project refs; it was not used.
