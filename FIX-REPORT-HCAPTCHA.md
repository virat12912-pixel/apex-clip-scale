# V4 hCaptcha — Auth forms wired (code only, CAPTCHA NOT yet enabled)

Date: 2026-12-04 ~02:50 IST. Repo: `~/workspace/apex-site-fix` (Amplify site,
live at https://amplifyclipping.lovable.app, Supabase project
`ycvgjzbfsatzymqxbdpr`). Local commit `2f781f3`.

## What changed

- Installed `@hcaptcha/react-hcaptcha` v2.2.0 (`package.json`,
  `package-lock.json`).
- `src/pages/Auth.tsx`:
  - Renders the `HCaptcha` widget above the submit button, `theme="dark"`.
  - Site key is the PUBLIC hCaptcha key `1d80a9c8-199c-465e-9338-008041e255ce`,
    hardcoded as a const — same reason as the Supabase URL/key in
    `client.ts` (the Lovable production build does not reliably supply env
    vars). No secret anywhere in code.
  - Token stored in state via `onVerify`; cleared on `onExpire`/`onError`.
  - Submit (sign-in and sign-up) is blocked with
    "Please complete the CAPTCHA first" when no token is present.
  - `handleForgotPassword` requires the same token and passes it as
    `options.captchaToken` to `resetPasswordForEmail`.
  - The widget is reset via ref after every attempt (success or failure);
    the token is single-use.
- `src/hooks/useAuth.tsx`: `signIn(email, password, captchaToken?)` and
  `signUp(email, password, fullName, role, captchaToken?)` pass the token as
  `options.captchaToken` to `signInWithPassword` / `signUp`.
- Untouched on purpose: Google and Discord OAuth buttons (OAuth is not
  captcha-protected in this flow), `ResetPassword.tsx` (`updateUser` takes
  no captcha token).

## Verification (all measured, 2026-12-04 ~02:45–02:50 IST)

- `npx tsc -b`: 0 errors.
- `npm test`: 10 files, 52/52 pass.
- `npm run build`: passes; local bundle `dist/assets/index-CyHAwS9u.js`
  (1,457,700 bytes, md5 `8a9211356478215fa52b7eb39796de3c`) contains the site
  key, `hcaptcha`, and "Please complete the CAPTCHA first".
- No new test added: the repo has no hook/component testing harness (all
  existing tests are pure-function tests); the change is covered by tsc +
  build + the live-bundle check below.

## Deploy record

- GitHub push: approved by Ramon; remote `main` head is now
  `f4e3806a6a63692ad03e632fb2852ca7f02e9e43` ("V4 hCaptcha: wire widget
  into Auth forms, pass captchaToken to GoTrue"). Pre-push checks: remote
  head matched the sync record (`e76ffaf8`), and remote content of all 4
  pushed files matched the local parent commit — no divergence. Sync
  record updated (4 entries). Only the 4 hCaptcha files were pushed; the
  pre-existing uncommitted `.env` / `QA-TEST-PLAN.md` /
  `tests/qaFrontendFixes.test.ts` changes were left alone.
- Lovable `deploy_project` (no credits): deployment
  `2d9519ee-c0ab-5d62-a338-7d3f9911b898`, project
  `232a5a50-4930-4907-8d6d-1aad97fdd5e5` (Amplify).
- Live verification: https://amplifyclipping.lovable.app serves
  `index-CyHAwS9u.js`, byte-identical to the local build (md5
  `8a9211356478215fa52b7eb39796de3c`), containing the site key (1x),
  "Please complete the CAPTCHA first" (1x), `hcaptcha` (2x), and the
  Tokyo project ref `ycvgjzbfsatzymqxbdpr` (2x).

## NOT DONE — parent's next step

**CAPTCHA is NOT yet enabled in Supabase.** Verified after deploy:
`security_captcha_enabled: false` on `ycvgjzbfsatzymqxbdpr`. This is
deliberate: the widget and token are live in the code, and GoTrue ignores
the token while CAPTCHA is disabled, so sign-in/sign-up keep working
exactly as before. The parent now enables CAPTCHA in Supabase (Auth >
Bot and Abuse Protection, provider hcaptcha, secret key
`[REDACTED — set in the Supabase project config; never write the value in a file]`)
and then tests a real sign-in with the CAPTCHA completed.
Enabling it before this code was live would have broken all sign-ins.
