# J — Product Experience (Division 11)

- Workstream: F (Product Experience, Fix Re-verification & Test Automation), UNICORN-LEVEL audit
- Date: 2026-12-03 (IST ~11:56–12:15; UTC 06:25–06:45)
- Target: live site https://amplifyclipping.lovable.app, Supabase project `ycvgjzbfsatzymqxbdpr`
- Method: fetched live pages (landing HTML + live JS bundle, byte-identical to the local dist build — see C-FEATURE-COVERAGE.md §0) + static inspection of the served code (which IS the live code) + live API reads. **No live browser was available to this subagent**, so every finding that needs tapping, scrolling, or a viewport is marked as code/static evidence, and the live mobile-viewport pass is BLOCKED (see §7).
- Baseline: enterprise `I-UIUX.md` (5 High / 9 Medium / 12 Low, static + fetched-page). This report extends it: re-verifies each item against the current live bundle and adds new findings. Items not mentioned here are unchanged from I-UIUX.md.

## 1. Verdict

The fix batch materially improves the product surface: the three dead-end Highs (campaign edit, payout controls, brand workspace) are now wired, the submit form shows its rules and its progress, campaign images degrade gracefully, and the admin blank screen has a spinner. What remains is narrower but real: the admin's bulk refresh button was broken by its own safety fix, the mobile risks are untouched, accessibility is only slightly better, and the images themselves are still dead. The single most important product fact is unchanged from the first audit: **no creator journey has been proven end-to-end in a browser on this bundle** — the submit flow, the duplicate toast, the edit save, the payout click, and brand navigation are all verified at most to the bundle/server boundary.

## 2. Re-verification of enterprise UI/UX findings

| ID | Title | Enterprise | Now | Evidence |
|---|---|---|---|---|
| U-HIGH-01 | All 4 campaign images dead, no fallback | High | PARTIAL | URLs still HTTP 400 (Eclipse, She Viral, Clip Gen, cs2 — re-checked live). `CampaignImage` fallback + old→live host re-point now in live bundle and used on detail, list, admin lists. Broken-block symptom should be gone; data still dead. |
| U-HIGH-02 | Blank black admin pages (`Suspense fallback={null}`) | High | FIXED (code+bundle) | Fallback is now a spinner + "Loading…" full-screen state in `App.tsx`, present in the live bundle. Slow-connection duration needs a browser pass. |
| U-HIGH-03 | Payout controls only in dead code | High | FIXED | Approve/Reject/Mark Paid now in routed `AdminCampaignPayouts.tsx` + `AdminUserDetail.tsx` via `useProcessPayout`; approve verified live (200). `AdminPayouts.tsx` itself is still unrouted (now harmless). |
| U-HIGH-04 | Approved brand dead-ends | High | FIXED (API+bundle) | `brand` ∈ live `CLIENT_ROLES`; Dashboard redirects brand → `/client`; client sidebar for brands; role grant verified live. Browser navigation BLOCKED. |
| U-HIGH-05 | Submit progress never advances | High | FIXED (code+bundle) | `onStage` wired in CampaignDetail + MySubmissions; stage + attempt + elapsed-seconds labels in live bundle. Live appearance BLOCKED. |
| U-MED-01 | Campaign detail hides rules | Medium | FIXED | Detail now renders `min_payout_views` ("…approved views before a payout can be requested"), `required_hashtags`, and `required_links` (CampaignDetail.tsx:664–679) — all conditional on being set. The "agree to unseen rules" checkbox gap is closed when rules exist; campaigns with no rules still show "No description provided." and nothing else (by design, but still thin). |
| U-MED-02 | Submit button enabled with invalid URL | Medium | FIXED | `disabled` set now includes URL validity (CampaignDetail diff; B-LOW-06 comment). |
| U-MED-03 | Chart numbers unreadable ("1000011.4M") | Medium | FIXED | `formatCompactNumber` (K/M/B/T) in `src/lib/formatNumber.ts`, used by `ViewsChart` and `AdminDashboard`; unit-tested (1,000,011,400 → "1B"). |
| U-MED-04 | Long names overflow Final Reviews | Medium | FIXED | Creator name now `truncate max-w-[220px] sm:max-w-md` with `title` tooltip; same treatment in `AdminUserDetail`. Sidebar email still truncates with no tooltip (by design, still unreachable). |
| U-MED-05 | Footer `#campaigns` anchor dead; sections unrendered | Medium | OPEN | `Footer.tsx:67` still links `#campaigns`; no landing section has `id="campaigns"`; `CampaignsPreviewSection`, `MetricsSection`, `LaunchCampaignSection` still imported nowhere / unrendered. |
| U-MED-06 | 8 pages with zero responsive classes; fixed grids | Medium | OPEN (static) | Recount on current tree: `AdminBrands` still `grid-cols-3` with no breakpoint (line 45); `AdminFinalReviews` still `grid-cols-3` thumbs (lines 22, 232); `AdminSubmissions`, `ClientSubmissions`, `ClientDashboard` still 0 breakpoint classes. No page in the batch gained responsive handling. Needs the BLOCKED mobile pass to confirm on-device. |
| U-MED-07 | Accessibility gaps | Medium | PARTIAL | `aria-label` count 5 → 11 across app code (new: CampaignImage, breadcrumb, pagination, sidebar primitives). Low-contrast `muted-foreground/40–/60` instances 116 → 117 (unchanged in substance). `prefers-reduced-motion` handling exists ONLY in `src/App.css:30`, which is the unused Vite default (not imported). Label association unchanged (7 of 33 pages use `Label`). |
| U-MED-08 | Payout "resend" hint promises a blocked path | Medium | NOT A BUG (correction) | `Earnings.tsx:344` ("Fix it and resend — N resend(s) left") is about FINAL resubmission after rejection, not payout re-request. The resubmit path is real: `useResubmitFinalSubmission` UPDATEs the same row (status → submitted, `attempt_count` + 1, max 3 attempts). The enterprise report mislabeled the hint. No change needed. |
| U-MED-09 | Refresh actions silent for 60–90s | Medium | PARTIAL | Both refresh buttons now show elapsed time: AdminDashboard "Refreshing views… Ns", AdminUserSubmissions per-clip "Refreshing… Ns". But see F-NEW-01: the dashboard button's call now always fails (C-FEATURE-COVERAGE.md §2.6). |
| U-LOW-01 | Duplicate campaign names render identically | Low | OPEN | Dedup added is by ID only (`dedupeById`); two distinct rows sharing a name (e.g. the two `QA-SEC-TEST-CAMPAIGN-2` rows) still render identically. Data issue, unchanged. |
| U-LOW-02 | Auth decorative 600px blur circle | Low | OPEN | `Auth.tsx` not in the fix batch; fixed-size element unchanged (static risk only). |
| U-LOW-03 | Earnings 2-column grid at 390px | Low | OPEN | `Earnings.tsx` still `grid-cols-2 lg:grid-cols-4` (3 `lg:` classes, no `sm:`). |
| U-LOW-04 | Client breadcrumb capped at 120px | Low | OPEN | `ClientUserSubmissions.tsx:150` still `max-w-[120px]` with no `sm:` release; admin pages release at `sm:` (unchanged asymmetry). |
| U-LOW-05 | Raw edge error can reach creators | Low | OPEN | `useSubmissions.ts` still interpolates `error?.message || data?.error` into the creator-facing "Could not check the account's profile link" string. Same class as B-MED-01, narrower path. |
| U-LOW-06 | NotFound logs console.error | Low | OPEN | `NotFound.tsx` unchanged. |
| U-LOW-07 | Hero heading clip (B-LOW-04) | Low | FIXED (code) | `Index.tsx` now `window.scrollTo(0, 0)` on mount — the identified mechanism (scroll position retained after logout, heading under the fixed navbar). Live confirmation needs a browser pass. |
| U-LOW-08 | Navbar/hero stats drift vs browser run | Low | OPEN (minor) | Hero stats in the live bundle are the hardcoded "2.4M+ Views Delivered / 500+ Active Creators / 98% Payout Rate" (split-span text, in main bundle). Still hardcoded marketing claims, not live data; the browser run's different numbers were bundle drift. |
| U-LOW-09 | Profile/Settings no skeleton | Low | OPEN | No `Skeleton` in either page (grep: 0 hits). Low practical risk (ProtectedRoute spinner covers initial load). |
| U-LOW-10 | ClientSubmissions has no empty state | Low | OPEN | `ClientSubmissions.tsx` unchanged; still no empty branch. |
| U-LOW-11 | ClientDashboard has no ErrorState | Low | OPEN | `ClientDashboard.tsx` unchanged. |
| U-LOW-12 | Small touch targets (<44px) | Low | OPEN | `AdminUsers` row menu, `SocialAccounts` buttons, `AdminUserDetail` role select unchanged (static). |

Also re-checked from the first audit's browser list: B-LOW-02 (no rules section) is fixed by U-MED-01; B-LOW-06 fixed by U-MED-02; B-LOW-01 partial per U-HIGH-01; B-LOW-03 (no email confirmation) unchanged by design (`mailer_autoconfirm`); B-LOW-05 (blank grey/skeletons) is the intended loading state on creator pages and the fixed Suspense fallback on admin pages; B-LOW-07 (only 1 campaign) is now moot — dozens of campaigns exist (mostly QA rows; the real set is still Eclipse + 3 completed).

## 3. Findings by page / journey (this audit)

### 3.1 Landing (Index + sections) — fetched live
- HTTP 200; viewport meta correct; live bundle `index-BaEeOZYw.js`; hero text present in bundle (split spans: "Turn Views Into…"). No dead sidebar/nav links found on the landing shell. Navbar links (Features / How It Works / FAQ / Get Started) resolve to real section ids. **Friction:** footer "Campaigns" link is dead (U-MED-05, open); the landing shows no live campaign data (all stats hardcoded); the three unrendered sections mean the landing is thinner than its own code suggests.

### 3.2 Auth — static
- Zod validation, friendly errors, 6-char minimum, no CAPTCHA, no email confirmation (instant access). No change in this batch. The brand/creator role picker copy is accurate ("Choosing 'brand' starts an application…").

### 3.3 Dashboard — static
- Creator KPIs + chart + activity; brand view exists (`useBrandStats`) AND brand users are now redirected to `/client` before it renders (`Dashboard.tsx:55`), so the brand view is effectively unreachable via navigation — dead code in practice, not a defect. Admins redirect to `/admin`. Stat formatting now compact (B/T tiers).

### 3.4 Campaigns list + detail — static + live reads
- List: filter chips scroll (`overflow-x-auto`), cards use `CampaignImage` fallback, overspent warning line present. Detail: rules now shown (§2 U-MED-01), submit button disables on invalid URL, progress shows stage + elapsed. **Friction remaining:** a campaign with no description/requirements still shows a near-empty "About" section; the submit form's author-mismatch error only surfaces after a ~26s fetch (F-NEW-02).

### 3.5 Submit experience — static + live API
- The full submit pipeline works via API (proven live in the E1 loop: fetch 25.6s → process → approve). The UI now bounds waits (60s × 2 + 60s) and narrates progress. What cannot be confirmed without a browser: that the form actually resolves (success toast + per-clip panel) rather than stalling at a stage label, and that the duplicate toast reads clean. The reprocess path has the same wiring.

### 3.6 My Submissions / Earnings / Profile / Social / Settings — static
- My Submissions: stalled-clip banner + reprocess with stage progress (wired). Earnings: payout dialog + confirmation intact; rejected-final resend hint is legitimate (§2 U-MED-08 correction); wallet math verified live (pending/locked/paid reconcile). Profile: new client-side length caps (name 100, bio 500, with counters) — E9 partially addressed (server-side still unbounded; info-level). Social Accounts: verification flow unchanged; admin-verify path used live in this audit works. Settings: no skeleton, otherwise intact.

### 3.7 Admin pages — static + live API
- Submissions / payouts / final reviews / users / brands / assign: all render paths intact in code; payout actions now wired (B-ADMIN-02); campaign edit exists (B-ADMIN-01); long-name truncation fixed; numbers compact. **Friction:** "Refresh All Views" is now a guaranteed failure (F-NEW-01); admin lists still have no pagination (`useAllSubmissions`/`useAllPayouts`/`useAllFinalSubmissions` have no `.limit()` — unbounded growth as the product scales); `AdminPayouts.tsx` dead file remains as a confusion trap for future editors.

### 3.8 Client / brand pages — static + live API
- Brand users now reach `/client` (role grant + redirect + sidebar verified). ClientDashboard shows assigned campaigns or the "No campaigns assigned" empty state; `ClientSubmissions` still lacks an empty state (U-LOW-10) and `ClientDashboard` lacks an error state (U-LOW-11). A brand with no assignments sees an empty workspace — correct but bare; there is no "what happens next" copy for a newly approved brand (e.g. "an admin will assign your campaigns").

### 3.9 Error messages — static + live
- Error mapping is now centralized and tested (`mapErrorToUserMessage`); duplicate → clean message; safe RPC messages allowlisted in the edge handler (including both FIN-02 refusal strings, which surfaced verbatim live). Remaining raw-error path: U-LOW-05 (`fetch-social-profile` failure string). The `update-all-views` 400 message is clear and actionable. Toast copy for the orphaned refresh button will now read "Refresh Failed" on every click (F-NEW-01).

### 3.10 Empty / loading / error states — static
- Unchanged from I-UIUX.md §3 except: admin lazy-load now has a spinner fallback (was blank); refresh buttons show elapsed time; Final Reviews name truncation fixed. Everything else in that table stands, including ClientSubmissions' missing empty state and ClientDashboard's missing error state.

## 4. Mobile-responsive static pass (extends I-UIUX.md §1)

Method: breakpoint-class counts + layout inspection of the served code (== live code). **No device verification — the live mobile-viewport pass at ~390px is BLOCKED (subagent cannot operate a live browser).**

- Setup: viewport meta correct; default Tailwind breakpoints only (no `xs` tier — the 360–640px band is served by base classes); mobile nav exists in code (sidebar `Sheet` drawer below 768px; landing hamburger below `md:`); `AppLayout` padding is phone-sane (`p-4 lg:p-8`).
- Unchanged risks (static only): `AdminBrands` `grid-cols-3` with no breakpoint; `AdminFinalReviews` `grid-cols-3` screenshot thumbs; `AdminSubmissions` flex rows with no wrap; `Earnings` `grid-cols-2` at 390px; `Auth` 600px decorative blur; `ClientUserSubmissions` 120px breadcrumb cap.
- No NEW responsive regressions in this batch (no page lost breakpoint handling; `AdminFinalReviews`/`AdminUserDetail` gained `sm:`-released truncation, which helps narrow screens).
- Touch targets: still below 44px on `h-8 w-8` row/menu buttons and the `h-7` role select (U-LOW-12, open). Auth inputs (`h-12`) and primary buttons meet the target.
- What the BLOCKED pass must check: off-canvas sidebar open/close at 390px, the `grid-cols-3` admin stat rows, campaign cards, the submit form (multi-URL + checkbox), the landing hero, and whether the new stage/elapsed submit labels wrap or overflow.

## 5. Accessibility basics (from served code)

- Labels: `Label`/`htmlFor` on 7 of 33 pages (unchanged); search/filter inputs and admin review fields mostly rely on placeholders/adjacent text.
- Icon-only buttons: `aria-label` count rose 5 → 11 (CampaignImage alt handling, breadcrumb, pagination, sidebar primitives). Still unlabeled (from the enterprise list, spot-checked unchanged): notification bell, sidebar trigger (hamburger), SocialAccounts delete/copy (`h-8 w-8`), AdminUsers row menu, image-remove buttons in create/edit flows, clip-remove in CampaignDetail.
- Focus: `focus-visible:ring-2` present at primitive level; no page removes outlines. Modals/dropdowns are Radix (focus trap, Esc, arrow keys) — not live-tested.
- Contrast: base tokens fine (~7:1); 117 instances of `text-muted-foreground/40–/60` at small sizes fall below WCAG AA 4.5:1 for normal text (unchanged). Weakest pairings: yellow-400 "Unverified" badge, yellow-500 "Campaign Paused" headings, 12px `/50` meta lines.
- Reduced motion: no handling in app code (only the unused `App.css` media query). Entrance animations (`.page-enter`, `.stagger-enter`, hero word-rotate) start at `opacity: 0` — if an animation fails to run, content starts invisible.
- Alt text: campaign images `alt={campaign.name}`; avatars decorative `alt=""` (correct); logo + landing preview have descriptive alts.

## 6. Friction list (what could still stop creators joining / submitting / trusting earnings, or slow admins)

Creator-side:
1. **Submit still unproven in-browser** — the core journey's last mile (form → success) has no live proof on this bundle. (BLOCKED, not a code finding.)
2. **Author-mismatch wait** — submitting a reel whose author isn't your verified account costs ~26s before the error appears (F-NEW-02). A creator who verifies the wrong handle (e.g. @instagram instead of their own) burns a minute learning it.
3. **Images still dead** — the 4 real campaigns show placeholder gradients, not their banners; the product looks unfinished on first browse even though nothing is broken anymore.
4. **Thin campaign pages** — campaigns with no description/requirements still show an almost-empty "About" section; trust copy (payout threshold, content rules) only appears when the campaign sets those fields.
5. **Verification gate** — a brand-new creator still cannot submit without a real social account they control (bio-edit verification). Communicated clearly, but it is the first-run wall.

Admin-side:
6. **"Refresh All Views" now always fails** (F-NEW-01) — the bulk refresh is dead until the button passes a scope.
7. **No pagination** — admin lists fetch everything; fine at current scale, a cliff as submissions grow.
8. **No campaign-expiry automation** — expired campaigns sit `active` until someone calls a function by hand (B-BE-02).
9. **Dead code traps** — `AdminPayouts.tsx` (unrouted, improved but dead) and `Launch.tsx` still sit in the tree next to their live replacements.

## 7. New bugs found (this workstream — product experience)

| ID | Severity | Title | Evidence |
|---|---|---|---|
| F-NEW-01 | Medium | Admin "Refresh All Views" orphaned by the B-BE-04 scoping fix | See C-FEATURE-COVERAGE.md §2.6 / §4. Only UI caller passes no scope; live call 400s. |
| F-NEW-02 | Medium | Reel author mismatch costs ~26s and confounded the original B-CRIT-01 evidence | See C-FEATURE-COVERAGE.md §2.1 / §4. `DdJtD6nPUdh` is @rizzchronicle's reel; the first audit verified @instagram. |
| F-NEW-05 | Low | Newly approved brand lands in an empty client workspace with no "what happens next" copy | Live: test brand has `[]` campaign assignments; `/client` shows the empty state. The workspace works; the onboarding moment is bare. |
| F-NEW-06 | Low | `resolveCampaignImageUrl` re-points old URLs at the live bucket — but the objects were never copied there, so the re-pointed URL 400s exactly like the old one | Code (`src/lib/campaignImage.ts`) + enterprise audit's same-path check on the live bucket (400). The fallback placeholder is what actually saves the render, not the re-point. Only the fallback should be relied on until the images are re-uploaded. |

## 8. Confirmed vs suspected vs blocked

- **Confirmed (live or bundle-identical evidence):** U-HIGH-01 partial (URLs 400 live), U-HIGH-02/03/04/05 fixes in live bundle, U-MED-01/02/03/04 fixes, U-MED-08 correction (final resubmit exists), F-NEW-01 (live 400 + sole caller), F-NEW-02 (live 403 + timing), responsive/a11y counts as measured.
- **Suspected (static only):** all mobile overflow risks (U-MED-06, U-LOW-02/03/04/12) — code risks, never observed on a device; hero-clip fix (U-LOW-07) — mechanism addressed, not observed; reduced-motion impact.
- **Blocked:** live mobile-viewport pass (~390px tapping/scrolling/screenshots); live browser confirmation of submit success, duplicate toast, edit save, payout click, brand navigation, Suspense duration on slow connections, keyboard tab-through. All need the parent agent's browser. Do not treat any mobile or interaction claim in this report as device-verified.
