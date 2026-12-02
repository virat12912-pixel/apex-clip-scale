// TEMPORARY AUTH PAUSE — 2026-12-01, Ramon: pause sign-in so the site can be
// tested while Lovable auth is broken (the production build has no Supabase
// keys, so Google/Discord sign-in cannot complete and every protected page
// bounces to /auth).
//
// What the pause does: guests may browse the normal user pages
// (/dashboard, /campaigns, /campaigns/:id, /profile, /earnings,
// /my-submissions, /social-accounts, /settings, /brand-application) without
// a session. Admin (/admin/*) and client (/client/*) routes stay locked
// behind the normal role gate. Data still comes from Supabase, so with no
// keys configured the data pages show their empty/error states until the
// keys land — the pause only removes the sign-in wall, it does not fake data.
//
// TO RESUME AUTH: set AUTH_PAUSED to false below, commit, push, republish.
// Do not delete this file — the resume is a one-line flip.
export const AUTH_PAUSED = false;
