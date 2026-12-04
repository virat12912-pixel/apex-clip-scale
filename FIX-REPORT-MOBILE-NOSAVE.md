# Fix report — mobile overflow (creator + admin), ownership error, no-save rule, duplicate generic error

Date: 2026-12-04 (~03:05–04:00 IST). Repo: `~/workspace/apex-site-fix`.
No commit, no push, no Lovable deploy (coordinator owns those). No Lovable credits spent.

## 1. Mobile overflow — creator flow

### Root causes (CampaignDetail / Submit Your Clips page)
1. **Campaign Rules list** (`src/pages/CampaignDetail.tsx`, rules `<li>` rows):
   the value `<span>` is a flex item with default `min-width:auto`, so it
   sized itself to the longest unbreakable token. A required bio link such
   as `https://vt.tiktok.com/ZS5GwjoH...` stretched the grid track past the
   viewport, and because the page grid's children also had `min-width:auto`,
   the whole page widened — every element on the page was then cut off on
   both sides and the page swiped sideways. Proven in the video frames
   (`/tmp/vidframes/f02.jpg`, `f06.jpg`): the bio-link URL runs off the
   right edge while the rest of the page looks normal.
   Fix: `min-w-0` on the value spans + `break-all` (links) / `break-words`
   (hashtags), and `min-w-0` on both grid columns.
2. **Platform selector** (`flex gap-2`, no wrap): three buttons are ~390px,
   the form column at 360px is ~280px. Fix: `flex-wrap`.
3. **Tabs** (`TabsList` grid-cols-3 + `whitespace-nowrap` triggers): triggers
   now `min-w-0` with truncating labels.
4. **Submit button**: base `Button` is `whitespace-nowrap`, so the long
   in-progress label ("Checking clip views on instagram… Clip 1 of 1 ·
   attempt 2/2 · 52s") overflowed its own box. Fix: `whitespace-normal
   h-auto min-h-10 py-2 text-center leading-snug break-words` on the submit
   button (and the same treatment on the My Submissions reprocess button).
5. **Clip URL input**: `w-full` inside a flex row is 100% of the row, so the
   remove button was pushed out. Fix: `min-w-0 flex-1`.
6. Checkbox label, progress/status box, per-clip result text: `min-w-0` +
   `break-words` (the failure text was cut off mid-word by the overflow).
7. Submissions list rows, stats rows, budget "Used" row, header, notices:
   `min-w-0` / `shrink-0` / `flex-wrap` throughout.
8. `AppLayout` header title: `truncate` + `min-w-0`; sticky header
   background `bg-card/30` → `bg-card/85` (content sliding under the
   near-transparent sticky header read as the header overlapping the cards).

### Creator-flow sweep (same patterns)
- `Dashboard.tsx`: campaign card link `min-w-0`, name `break-words`,
  recent-activity icon/right `shrink-0`.
- `Campaigns.tsx`: admin status `TabsList` scrolls within itself
  (`max-w-full overflow-x-auto`) instead of overflowing the page; search
  wrapper `min-w-0`; rate row wraps.
- `MySubmissions.tsx`: group header `min-w-0`/`break-words`, chevron
  `shrink-0`, reprocess button wraps.
- `Earnings.tsx`: campaign header `min-w-0`/`break-words`, counts row wraps,
  amount `shrink-0`.
- `Profile.tsx`: account-info rows `min-w-0`/`shrink-0`, email `break-all`.
- `FinalSubmissionForm.tsx`: banner text `min-w-0`.

## 2. Mobile overflow — admin panel

Video evidence: the sidebar renders DOCKED (in-flow, 16rem) for the whole
10.5s recording, so the content column is ~512–767px wide while the
viewport breakpoints still fire at `sm`/`md` — 2–3 column grids in a
narrow column, and long unbreakable creator names/emails overflow the
Recent Submissions / Pending Payouts rows (a frame shows a run of `N…`
past the card edge).

### Root causes
1. **`useIsMobile` first-paint flash** (`src/hooks/use-mobile.tsx`): state
   started as `undefined` (hook returned `false`) and was only corrected in
   an effect after the first paint — so on a phone the first paint rendered
   the sidebar DOCKED and a frame later it snapped to the overlay sheet:
   the whole page jumped and reflowed on every mobile load. Fix: read
   `window.innerWidth` synchronously in the state initializer.
2. **Refresh-picker `<select>`** (`AdminDashboard.tsx` header actions): a
   `<select>` sizes itself to its LONGEST option (campaign name + status),
   with no width cap — it forced the header block (and the page) wider than
   the viewport. Fix: `w-full sm:w-auto min-w-0 max-w-full` on the select,
   `min-w-0 w-full sm:w-auto` + `items-stretch sm:items-end` on the actions
   column. The WS3 refresh section (picker, run history, dead-letter count)
   is otherwise untouched; run-history boxes got `break-words`.
3. **Recent Activity `grid md:grid-cols-2`**: two columns from 768px, i.e.
   exactly the docked-sidebar zone — rows got ~250px each. Fix:
   `grid lg:grid-cols-2` (two columns only when the content is truly wide),
   card padding `p-4 sm:p-6`, rows `min-w-0`, creator names `break-all`,
   badges/amounts `shrink-0 whitespace-nowrap`.
4. `QuickActionCard`: text `min-w-0`/`break-words`, arrow `shrink-0`.
   `StatCard` / `ExecutiveKPICard`: `min-w-0`, values/labels `break-words`.
   Chart wrapper `min-w-0`.
5. `AdminSubmissions.tsx`: rows were already fixed by the prior agent;
   added `shrink-0` to the chevron only.
6. Other admin grids swept (`AdminCampaignSubmissions`,
   `AdminCreateCampaign`, `AdminFinalReviews`, `AdminUserDetail`,
   `AdminUserSubmissions`): all use 2-column minimums with short labels —
   no change needed.

## 3. Ownership error message (all three platforms)

Exact spec message, naming the clip's real author (new
`src/lib/submitMessages.ts`):
"This video is from @\<username\>. You haven't verified this account yet.
Please verify it in Social Accounts to submit it."
- Edge functions now carry the author on every ownership 403:
  `fetch-instagram-views` (oEmbed pre-check + post-ladder),
  `fetch-tiktok-views` (URL-author pre-check + post-fetch),
  `fetch-youtube-views` (post-fetch; `@handle` form preferred, else channel
  title), `process-submission` (FRAUD-2 check) — all return
  `{ success:false, error_code:"not_owned", author }` with the 403.
- `useSubmissions.ts`: `fetchViewsForPlatform` reads the 403 body
  (`readFunctionErrorBody` / `readNotOwned`, via invoke's `response`) and
  returns `{ ownershipFailed, ownershipAuthor }` — never retried (the
  answer cannot change), so an ownership rejection now fails fast instead
  of burning 2×40s of retries.
- Grammar: summary uses `formatSubmitSummary` — "0 clips submitted,
  1 needs attention" (was "0 clip(s) submitted, 1 need attention").

## 4. No-save rule — validation before insert

`useCreateSubmission` restructured (fetch → validate → insert → process):
- Per clip: fetch views first (no submission id yet), then run ALL
  validation — ownership (fetch 403 + client author check), min_views,
  caption hashtags, bio link — BEFORE any insert.
- A validation failure returns the specific message and creates NO row:
  no pending/stalled clip in My Submissions, nothing to reprocess. A
  re-submit re-runs the same validation and returns the same message.
- Still saved as pending (reprocess path preserved): the views fetch
  itself fails/times out, no metrics assertion is minted, the author
  cannot be resolved, or the profile-link read fails.
- H-04 note: the assertion is now minted pre-insert, so it is NOT bound
  to a submission id — it is bound to the canonical clip key (FRAUD-1)
  and stays single-use via process-submission's canonical-clip dedup +
  persisted assertion-hash check. The fraud agent's dedup is unchanged
  and still rejects any replay of the same video or assertion.
- `useReprocessSubmission`: ownership failure now throws the exact
  message (row already exists there, so no-save does not apply); process
  errors surface their specific server reason.
- `process-submission` itself unchanged except the ownership 403 body
  (author + error_code above). Server-side rule enforcement is untouched.

## 5. Duplicate generic banner — root cause + fix

Ramon's re-submit of the caption-rule clip showed "Submission failed. An
error occurred. Please try again." instead of the caption message.
Root cause is DOUBLE-MAPPING, not the duplicate check: the mutation maps
the raw Postgres error to "This clip was already submitted.", wraps it
("Could not save \<url\>: \<friendly\> …") and throws; the UI maps the
thrown error AGAIN with `mapErrorToUserMessage`, and the friendly text
matched no branch, so it fell through to the generic fallback.
Fix (`src/lib/errorMapping.ts`): pass-through branches for the
already-friendly sentences ("This clip was already submitted.",
"This clip has already been processed", "This final was already
submitted.", and the "This video is from @…" ownership sentence,
extracted from any wrapper). Plus the process-error body is now parsed
in the hook, so a 409 "already been processed" surfaces as "This clip
was already submitted." in the per-clip outcome.
With the no-save fix, a re-submit of a rule-violating clip no longer
trips the duplicate path at all — it re-validates and returns the same
specific rule message.

## 6. Submit-hang verdict (B-CRIT-01 / U-HIGH-05 re-check)

Evidence for reel `DfrnmB0o2cR` (public, ~91.7K views):
- Scraper health `https://amplify-scraper.shares.zrok.io/health`: 200 in 2.6s.
- Instagram embed page from this VM: 200 in 1.6s, `video_view_count: 91719`.
- Instagram oEmbed (`api.instagram.com/oembed/`): HTTP 302 to an Instagram
  HTML (login-wall) page for both reels — the edge `fetchOEmbed` gets
  non-JSON and returns null, so the oEmbed ownership pre-check CANNOT
  resolve the author for these reels.
- `fetch-instagram-views` with only the anon key: 401 Unauthorized
  (the function requires an authenticated user; `verify_jwt=false` but
  `authenticateRequest` enforces a user session). No test-creator
  credentials were available to this agent, so the authenticated API
  path could not be exercised directly.
- Timing reconstruction: the 40s ladder budget × 2 attempts + backoff
  means a fully-failing fetch resolves at ~85–90s as a per-clip
  "failed" outcome — bounded, never a forever hang. Ramon's screenshot
  at 52s on attempt 2/2 is consistent with attempt 1 consuming the full
  ~40s ladder (all rungs failing) and attempt 2 in flight. The form DOES
  resolve; it resolves as a failure for this reel because the ladder
  returns no views and no author.
- Honest limit: when the ladder fails completely (no views, no author),
  the ownership message CANNOT name the author — the author is genuinely
  unknown — and the clip still saves as pending under the fetch-failure
  path. The no-save/message fix applies whenever the author IS resolved
  (oEmbed answering, or a ladder rung succeeding). Why the ladder fails
  on a reel that serves its embed page in 1.6s from this VM is NOT
  established — likely Supabase-egress Instagram blocking and/or
  SocialCrawl credits at zero (per memory, Dec 3) — and needs the edge
  function logs for shortcode `DfrnmB0o2cR` around 2026-12-03 21:21–21:26
  UTC (which rungs ran, which failed). No ladder reordering was done.

## 7. Edge-function deploys (Management API multipart, deploy_functions.py)

Deployed ONLY the four changed functions, all HTTP 201, verified ACTIVE
with fresh timestamps:
- `fetch-instagram-views` — updated_at 1796334857183
- `fetch-tiktok-views` — updated_at 1796334858948
- `fetch-youtube-views` — updated_at 1796334861988
- `process-submission` — updated_at 1796334864745
(`verify_jwt: false` on all four, per `supabase/config.toml`.)

## 8. Validation
- `npx tsc --noEmit`: clean (exit 0).
- `npx vitest run`: 135/135 pass (15 files), including 16 new tests in
  `tests/submitNoSave.test.ts` (exact ownership message, summary grammar,
  double-map guard, `not_owned` body parsing, no-save ordering guards,
  mobile root-cause regression guards).
- `npm run build` NOT run (coordinator owns the single final build).

## 9. NOT verified — owed to the parent (live browser, 390px)
- Creator flow: Campaign Detail submit page (platform row, URL input,
  checkbox, submit button, progress box), Dashboard, Campaigns, My
  Submissions, Earnings, Profile — no horizontal overflow, no clipped
  text, at 360–430px.
- Admin: Platform Overview (stat cards, Campaign Health, chart,
  Operational Metrics, Recent Submissions, Pending Payouts) and Manage
  Submissions at 390px — no overlap, no clipping, no overflow, stable
  while scrolling (including the first-paint sidebar behaviour).
- Submit as a test creator: (a) unverified-author clip → exact message
  naming the author + NO row in `submissions` / My Submissions; (b) same
  rule-violating clip twice → identical specific message both times, no
  row either time; (c) valid clip, then the same clip again → "This clip
  was already submitted." (never the generic banner); (d) verified-author
  clip → saves and processes normally. Use fresh test creator/campaign/
  clips — NOT Ramon's rows 90723315 / 1c917b00 (both now status=rejected,
  do not delete) and NOT reel DfmahqMvLej as the rule-violation case (its
  caption now contains Amplify; author scene.archivee, 1M views).

## Files changed (this batch)
- `src/lib/submitMessages.ts` (new)
- `src/lib/errorMapping.ts` (double-map pass-throughs)
- `src/hooks/useSubmissions.ts` (fetch-first validate-before-insert,
  not_owned fast-fail, process-error body parsing, reprocess ownership)
- `src/hooks/use-mobile.tsx` (synchronous first-render width)
- `src/components/app/AppLayout.tsx` (header title truncate, header bg)
- `src/components/dashboard/ExecutiveKPICard.tsx` (min-w-0, break-words)
- `src/pages/CampaignDetail.tsx` (mobile root causes, summary helper)
- `src/pages/Campaigns.tsx`, `src/pages/Dashboard.tsx`,
  `src/pages/MySubmissions.tsx`, `src/pages/Earnings.tsx`,
  `src/pages/Profile.tsx` (creator-flow sweep)
- `src/components/campaigns/FinalSubmissionForm.tsx` (banner min-w-0)
- `src/pages/AdminDashboard.tsx` (select cap, recent-activity grid,
  row breaking, quick-action/stat cards)
- `src/pages/AdminSubmissions.tsx` (chevron shrink-0)
- `supabase/functions/fetch-instagram-views/index.ts`,
  `supabase/functions/fetch-tiktok-views/index.ts`,
  `supabase/functions/fetch-youtube-views/index.ts`,
  `supabase/functions/process-submission/index.ts`
  (ownership 403 carries `error_code:"not_owned"` + `author`)
- `tests/submitNoSave.test.ts` (new, 16 tests)
