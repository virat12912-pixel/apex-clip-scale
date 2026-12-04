# Fix report — Discord/Google email display rule

Date: 2026-12-04 ~01:00 IST. Ramon's spec: a Discord/Google user must see only
their provider username everywhere except Manage Users, where the admin sees
both the username and the email. Email/password users keep seeing their email.

## The rule

- Sidebar subtitle, Profile page: Discord/Google users see the provider label
  ("Discord" / "Google") and "Signed in with Discord/Google" — never the email.
  The user never typed that email into the site; the provider handed it over.
- Manage Users (admin only): full_name + email stay visible, plus a provider
  badge (Discord / Google / Email) next to the name.
- Email/password users: unchanged, they still see the email they typed in.

## Database (live on ycvgjzbfsatzymqxbdpr, ap-northeast-1)

- `public.profiles.auth_provider text NOT NULL DEFAULT 'email'` added.
- Backfilled from `auth.identities` (discord if any discord identity, else
  google if any google identity, else 'email'): **discord 3, google 2,
  email 79 — 84/84 rows have a provider.**
- `ensure_user_setup()` updated: records the provider from the JWT
  (`auth.jwt() -> 'app_metadata' ->> 'provider'`) on profile insert, and
  preserves an existing value on conflict
  (`COALESCE(profiles.auth_provider, EXCLUDED.auth_provider)` — never overwrites).
- Migration file: `supabase/migrations/20261204010000_add_auth_provider_to_profiles.sql`.

Live verification (Management API SQL, 2026-12-04 ~01:00 IST):

| user | full_name | auth_provider |
|---|---|---|
| clipsmann0@gmail.com (Discord) | littzoro | **discord** |
| heythorfin@gmail.com (email) | thorfin hey | email |
| ramonnn5788@gmail.com | Ramon | google (see flag 1) |

Live `ensure_user_setup` body contains `jwt_provider` and the
`auth_provider = COALESCE(profiles.auth_provider, EXCLUDED.auth_provider)` line.

## Frontend

- New shared helper `src/lib/authProvider.ts`: `providerLabel()`,
  `isOAuthProvider()`, `sidebarSubtitle()`.
- `src/components/app/AppSidebar.tsx`: subtitle shows the provider label for
  Discord/Google users, email for email users; `title` attribute fixed the
  same way ("Signed in with Discord/Google" vs the email).
- `src/pages/Profile.tsx`: the Email input and the Account Info "Email" row
  are both replaced for OAuth users with a "Signed in with Discord/Google"
  line (LogIn icon). Email users keep both email displays.
- `src/pages/AdminUsers.tsx`: `auth_provider` added to the profiles select;
  a provider badge (Discord/Google/Email) renders next to the name.
  full_name + email remain visible there.
- `src/hooks/useAuth.tsx` (Profile interface) and
  `src/integrations/supabase/types.ts` (profiles Row/Insert/Update) gained
  `auth_provider`.
- Tests: `tests/authProviderDisplay.test.ts` (3 tests).

## Verification

- `npx tsc -b`: 0 errors.
- `npm test`: **52/52 pass** (10 files, incl. the 3 new tests).
- `npm run build`: passes; bundle `dist/assets/index-BrcHot_F.js`
  (1,438,235 bytes, md5 `e9e39db34d144c7e574b3c80dd3ba3d6`).
- GitHub push (Ramon approved): remote main
  **`e76ffaf8d35fa683ae27051c3aa5a9d7069359ee`**, 8 files
  (local commit `c6794b3`). Sync record updated.
- Lovable `deploy_project` (no credits): deployment
  **`d08215bc-df13-46ce-a253-8f66f9671e4f`**.
- Live site `https://amplifyclipping.lovable.app` now serves
  `index-BrcHot_F.js`; downloaded live bundle md5 matches the local build
  exactly. Live bundle contains "Signed in with" ×2, "auth_provider" ×2,
  "Sign-in method" ×1.

## Not changed (per constraints)

- Old build `~/apex-clip-scale` and v4 build untouched. F18 leaderboard
  ranking untouched. required_links fail-open untouched.
- The duplicate Discord account clipsmann0@gmail.com (id
  `91c1e19f-f622-4881-b0d5-ac2569c68af2`) was only read, never modified or
  merged. Identity linking (Discord → main account) is separate work.
- virat12912@gmail.com's `full_name` equals his email — flagged, not changed.
- Other admin pages (AdminUserDetail, AdminPayouts, AdminSocialAccounts,
  AdminUserSubmissions) still show emails; they are admin-only surfaces,
  consistent with the rule. Only Manage Users got the badge, per spec.

## Open / needs a call

1. **Ramon's own row backfilled to 'google'.** He has a Google identity from
   testing Google sign-in, so the prescribed backfill (discord > google >
   email) marked him 'google'. His sidebar now shows "Google" instead of his
   email, and the preserve-on-conflict rule means his next email sign-in will
   NOT flip it back. Options: leave it (he is a Google user too), set his
   row to 'email' manually, or change `ensure_user_setup` to record the
   current sign-in provider on every sign-in instead of preserving.
2. **In-browser check owed by the parent.** Subagents cannot operate a live
   browser: the sidebar/profile rendering as the Discord user (littzoro) and
   the provider badge in Manage Users still need a real browser pass.
3. **First-browser stuck Loading after Discord OAuth is unexplained.** The
   session was established server-side (last_sign_in_at recorded) and the
   flow completed fine in another browser; the hang was browser-specific.
   Not part of this fix.
4. No Lovable credits spent. No secrets printed or stored.
