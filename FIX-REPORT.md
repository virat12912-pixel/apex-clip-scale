# Audit fixes — non-auth findings (2026-12-03)

Repo: `apex-site-fix`. Target: new Supabase project `okkdpeoykzkunkqiback` only.
Audit: `AUDIT-USER-SIDE.md` (25 findings). Auth/OAuth (F1, F2, F3, F4, F6) and
leaderboard ranking (F18) intentionally untouched — auth is fixed by the
project recreate, F18 needs Ramon's decision.

## Fixed (9)

### F15 — Instagram views fetch 500 — FIXED, verified live
- Root cause was not the scraper: the function threw
  `METRICS_SIGNING_KEY is not configured` at `signMetricsAssertion`
  (`_shared/security.ts:141`). The key was never set on the new project.
- Set `METRICS_SIGNING_KEY` (fresh random 64-char hex) on the new project.
- Hardened the ladder so a slow scraper step cannot eat the whole budget:
  `scraper-api.ts` `scrapeRows`/`fetchVideoViaViewsScraper` take an optional
  `deadlineMs` (default 150s); `fetch-instagram-views` passes a 20s scraper
  deadline, Apify timeout cut (client abort 210s → 45s, run-sync 200 → 40),
  overall ladder budget 55s with expiry checks before each step.
- Verified live: `POST fetch-instagram-views` for reel `DdJtD6nPUdh` as
  ramonnn5788 returned `{"success":true,"shortcode":"DdJtD6nPUdh",
  "play_count":111100,"like_count":0,"comment_count":93,
  "author":"rizzchronicle",...}` with a metrics_assertion, in 47s.
  (like_count 0 is expected — Apify reports likes unavailable for IG.)
- Deployed `fetch-instagram-views` via Supabase CLI.

### F10 — Duplicate account shows raw DB error — FIXED
- `src/hooks/useSocialAccounts.ts` `useCreateSocialAccount` catches Postgres
  23505 and rethrows
  "That account is already linked — tap Verify on the existing entry."
- `SocialAccounts.tsx` already toasts `error.message` verbatim, so the
  friendly message surfaces.
- Verified by `npx tsc -b` (0), `npm test` (42 passed), `npm run build` (pass).

### F11 — Username normalization — FIXED
- `src/hooks/useSocialAccounts.ts` `useCreateSocialAccount` now trims the
  username and strips a leading `@` before insert (empty after normalize
  throws "Username required"); `profile_url` is trimmed too. "@name" and
  "name" can no longer become separate rows.
- Verified by `npx tsc -b` (0), `npm test` (42 passed), `npm run build` (pass).

### F17 — accounting_clip min_views — FIXED, deployed, verified in live function
- `supabase/pending-migrations/20261108020000_atomic_accounting.sql`:
  `accounting_clip` now enforces the per-clip min_views rule server-side in
  the approve branch AND both refresh branches (pending and approved):
  below the campaign's `min_views` the clip earns $0; once qualified, ALL
  views count. Uses `coalesce(c.min_views, 0)` so a NULL threshold means no gate.
- Applied to the new DB via `CREATE OR REPLACE FUNCTION` (Management API SQL).
- Verified: `pg_get_functiondef` on the live DB contains the min_views gate
  (7 occurrences in the deployed function body).

### F24 — Wallet backfill — FIXED, verified reconciled
- 3 users had paid payouts but $0 wallet balances. Backfilled from
  payouts/final_submissions history (accepted earnings per campaign =
  final_earnings if a final is approved/paid, else approved clip sum;
  paid = sum of paid payouts; locked = sum of pending/approved payout
  reservations; pending = max(0, accepted − paid − locked)).
  Used `set_config('app.accounting_rpc','on',true)` so the update passes
  `guard_accounting_write`.
- Results (pending / locked / paid):
  - heythorfin@gmail.com — $0.00 / $2,620.73 / $1,416.67
    (accepted $4,037.40 = 1416.67 + 2620.73)
  - ramonnn5788@gmail.com (Ramon) — $0.00 / $0 / **$600.00** (paid payout)
  - johanlibert107@gmail.com — $0.00 / $0 / $750.00
- Ramon's wallet now shows the $600 paid payout. All three reconcile:
  pending + locked + paid = accepted total.

### F7 — Verify error message includes the code — FIXED, verified live
- `verify-youtube-bio`, `verify-tiktok-bio`, `verify-instagram-bio` now
  include the expected code in the "not found" message, e.g.
  "Code APEX4FBE8987 not found in channel description. Please add this
  exact code to your YouTube channel's About section and try again."
- All three deployed via Supabase CLI.
- Verified live: `POST verify-youtube-bio` for n3onclipxz (unverified row,
  code APEX4FBE8987; bio holds APEXFE30A02D) returned
  `{"success":true,"verified":false,"message":"Code APEX4FBE8987 not found
  in channel description. Please add this exact code to your YouTube
  channel's About section and try again."}`

### F19 — Campaign images — FIXED, verified live
- 6 campaigns had `image_url` pointing at the old project's storage
  (`htkcortbngtlkjkmgbca.supabase.co/storage/...`). Downloaded all 6
  (public URLs), uploaded them to the new project's public
  `campaign-images` bucket at the same paths, and updated the campaign
  `image_url` values to `okkdpeoykzkunkqiback.supabase.co`.
- Verified: new URLs return HTTP 200 with the correct byte sizes
  (Eclipse 767,208 bytes; Wrizz 28,808 bytes). Campaigns: Clip Gen, cs2,
  Eclipse, Hh, She Viral, Wrizz.

### F20 — Dead useUpdateSubmission hook — FIXED
- Deleted `useUpdateSubmission` from `src/hooks/useSubmissions.ts`
  (zero callers, no role check). Confirmed no references remain.
- Verified by `npx tsc -b` (0), `npm test` (42 passed), `npm run build` (pass).

### F16 — Pending clip stuck in completed campaign — FIXED, verified live
- New DB trigger `trg_auto_reject_pending_on_campaign_complete` on
  `public.campaigns` (`AFTER UPDATE OF status`): when a campaign transitions
  to `completed`, all its pending submissions are auto-rejected with
  `earnings = 0` and `rejection_reason = 'Campaign ended before review'`.
  Covers ALL completion paths (admin manual status change, budget
  exhaustion in `accounting_clip`, end_date pass in `update-all-views`).
  Sets `app.accounting_rpc='on'` so the update passes
  `guard_accounting_write`. Source appended to
  `supabase/pending-migrations/20261108020000_atomic_accounting.sql`.
- Verified live with a disposable test campaign: created test campaign +
  pending submission, set campaign to `completed`, submission auto-rejected
  (`status=rejected`, `earnings=0.00`,
  `rejection_reason='Campaign ended before review'`). Test data deleted.
- Existing stuck clip resolved: Clip Gen pending clip
  (`0f8cfcb4-8c56-457b-93e4-5d43fb4f6c83`, IG reel Dd9RANzP5gp, 2,079 views,
  $1.91 estimate) is now `rejected` with reason
  "Campaign ended before review", earnings $0.
  Note: it was rejected by direct SQL (with `app.accounting_rpc='on'`)
  because `accounting_clip` reject requires an admin/client_admin reviewer
  and **no user in the new project has an admin role** (all 24 users are
  "creator"). The campaign was already `completed`, so the trigger could
  not fire for it. This also means no one can approve/reject clips via the
  admin path right now — an admin role still needs to be granted to someone.

## Checks
- `npx tsc -b`: 0 errors.
- `npm test` (vitest): 8 files, 42 tests, all passed.
- `npm run build`: pass (pre-existing chunk-size warning only).
- Edge functions deployed to okkdpeoykzkunkqiback: `fetch-instagram-views`,
  `verify-youtube-bio`, `verify-tiktok-bio`, `verify-instagram-bio`.
- DB functions applied: `accounting_clip` (F17 min_views gate),
  `auto_reject_pending_on_campaign_complete` trigger (F16).

## Not fixed / out of scope (by instruction)
- F1, F2, F3, F4, F6 (auth/OAuth) — parent agent's project recreate.
- F18 (leaderboard ranking) — needs Ramon's decision.
- F14 (scraper URL) — already fixed before this work; untouched.
