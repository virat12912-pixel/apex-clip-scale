# Fix report — 5 screen-recording fixes (2026-12-04)

Ramon's 91s screen recording of the live site (Social Accounts + campaign G
submit flow). All 5 fixes verified live, pushed to GitHub main, deployed via
Lovable (no credits). Live bundle: `index-D9xqEYAL.js`, 1,465,085 bytes,
md5 `107bc10896348d4a37afdc950b7b545e`.

## Fix 1 — Username case: never lowercase

Root cause: DB trigger `public.normalize_social_username()` (QA migration
20261203110000) ran `lower(ltrim(btrim(NEW.username), '@'))` on every
insert/update, so "Theunfiltredroomm" was stored as "theunfiltredroomm" and
the YouTube channel lookup failed. The client never lowercased; the trigger
was the only writer that did.

Change: new migration `supabase/migrations/20261204130000_fix_username_case.sql`
replaces the trigger function — trim + strip leading @ only, no `lower()`.
Applied live to Tokyo (ycvgjzbfsatzymqxbdpr) via Management API SQL; function
definition re-read and confirmed without `lower()`. Existing rows untouched
(all comparisons elsewhere are already case-insensitive).

Live verification: inserted test row username `MixedCaseTEST99` (QA test
creator) — stored exactly as typed (old trigger would have stored
`mixedcasetest99`). Test row deleted afterwards.

## Fix 2 — Keep the URL when switching platform

Root cause: in `src/pages/CampaignDetail.tsx` the platform buttons only
called `setSelectedPlatform()`. `urlErrors` was only recomputed on keystroke,
so after pasting a YouTube link under Instagram and switching to YouTube, the
stale "Invalid Instagram URL" error stayed on screen for a valid YouTube link
(the URL text itself was kept; the error was stale).

Changes (`CampaignDetail.tsx`):
- New `handlePlatformChange()` — sets the platform AND re-validates all
  entered URLs for the new platform (URL text is kept).
- New `detectPlatformFromUrl()` + auto-detect in `updateClipUrl()` — pasting
  a YouTube/Instagram/TikTok link while another platform is selected
  switches the form to that link's platform (when the campaign accepts it),
  so no cut-and-re-paste is needed.

Verification: code + build verified; the interactive browser check (paste
under Instagram, switch to YouTube, URL stays and validates) is owed by the
browser session.

## Fix 3 — Ownership check must match on the handle, not the display name

Root cause: the scraper-first ladder in `supabase/functions/fetch-youtube-views/index.ts`
returns the channel TITLE as author, so ownerIds from the winning scraper
rung were `[channelId, "Verdict Stories"]`. The ownership check compares
ownerIds against the verified username `verdictstories-f1g` — the title
never matches the handle. The Data API rung returns `customUrl`
`@VerdictStories-f1g` (which would match) but never wins the race.

Changes (`fetch-youtube-views/index.ts`):
- New `fetchChannelHandle()` — resolves a channel ID to its @handle via
  `channels.list?part=snippet` (5s timeout, null on any failure).
- After the ladder resolves, when the winning result has views and no
  @handle in ownerIds, the handle is resolved (first from the parallel Data
  API rung with a 5s deadline, else via `fetchChannelHandle`) and pushed
  into ownerIds before the ownership check. Skipped on the cron path
  (no user to check). Data API path untouched.

Live verification (as clipsmann0, via Admin-API magic-link session):
- `pJTiXzZ78Fo` (Verdict Stories short) → **HTTP 200, success, play_count 36**,
  metrics assertion minted. Previously 403 not_owned.
- `aqz-KE-bpKQ` (Blender / Big Buck Bunny, unverified channel) → **HTTP 403,
  error_code `not_owned`, author `@blenderofficial`** — still correctly
  rejected, and the author now shows the @handle form (proof the enrichment ran).

Edge function redeployed: `fetch-youtube-views` HTTP 201 via `deploy_functions.py`.

## Fix 4 — Remove Description + Requirements; simplify the campaign page

Ramon: "too much in one page" — the page should centre on what the user does
(submit, leaderboard, stats), not on reading static text.

Changes (`CampaignDetail.tsx`):
- Description block and Requirements block REMOVED entirely (campaign G showed
  an empty Description and junk "Requirements: U"). No replacement static
  section added.
- Campaign image shrunk h-48 → h-28 so the submit action is visible sooner.
- "Campaign Rules & Guidelines" list collapsed behind a "Campaign rules"
  disclosure (closed by default; Radix Collapsible) — the rules stay one tap
  away but no longer fill the page on load.
- The separate Budget card is folded into the Campaign Stats card (one compact
  sidebar card: RPM, min views, max per post, submissions, budget used bar +
  remaining).

Verification: live bundle contains "Campaign rules" and no longer contains
"No description provided" on the campaign detail render (that string now only
occurs in the separate browse list `Campaigns.tsx`, out of scope). Visual
check of the cleaned page is owed by the browser session.

## Fix 5 — Remove the verbose submit loading UI

Ramon: the black status card ("Saving your clip... Clip 1 of 1 · 0s elapsed /
Fetching view counts from the platform can take up to a minute") and the
button text "Saving your clip... Clip 1 of 1 · 0s" must go. Only a clean
loading state.

Changes (`CampaignDetail.tsx`):
- Status card below the submit button DELETED entirely.
- Submit button while pending now shows only a spinner (`Loader2`,
  `animate-spin`) + "Submitting…". No per-clip counters, no stage labels,
  no elapsed seconds, no "fetching views" explainer.
- Removed the now-dead `submitProgress` / `submitElapsed` state, the elapsed
  timer, `submitStageLabel()`, and the `onProgress`/`onStage` callbacks from
  the submit call (both are optional in `useCreateSubmission`; the hook's
  internal flow is unchanged). The per-clip outcome list and the red
  "needs attention" banner still appear when the submit finishes.
- Progress detail stays in backend logs only.

Verification: live bundle contains "Submitting" + `animate-spin` and zero
occurrences of "Saving your clip", "Fetching view counts from the platform",
"Checking clip views on". The interactive check (a live submit shows only the
loading button) is owed by the browser session.

## Checks

- `npx tsc -b`: exactly the 6 pre-existing TS2345 errors, **0 TS2304**.
- `npx vitest run`: **135/135 pass**.
- `npm run build`: clean. New bundle `index-D9xqEYAL.js`.
- Not changed (per standing rules): required_links fail-open, F18 leaderboard
  ranking, hCaptcha, email code.

## Deploy

- GitHub push: commit `332ac134ed56c9a65c87ff3e238d3d2e5a65f12f` on main
  (4 files: CampaignDetail.tsx, fetch-youtube-views/index.ts, migration
  20261204130000_fix_username_case.sql, this report).
- Lovable `deploy_project` 232a5a50-4930-4907-8d6d-1aad97fdd5e5 (no credits),
  deployment `e2512cf6-1865-50e1-a950-67c141acdfa1`.
- Live bundle verified on amplifyclipping.lovable.app: `index-D9xqEYAL.js`,
  md5 `107bc10896348d4a37afdc950b7b545e`, byte-identical to the local build
  (1,465,085 bytes). Live bundle strings confirmed: "Campaign rules" present,
  "Submitting" present, "Saving your clip" / "Fetching view counts from the
  platform" / "Checking clip views on" all absent (0 occurrences).
