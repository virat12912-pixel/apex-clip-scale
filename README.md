# Apex Clip Scale

Clipping platform: brands launch campaigns, creators submit clips,
admins review and pay out. React 18 + Vite 5 + Tailwind + shadcn/Radix
frontend, Supabase (Postgres + Auth + Storage) backend, 17 Deno Edge
Functions.

> **Status: live on the new backend.** The site runs against Supabase
> project `ycvgjzbfsatzymqxbdpr` (Tokyo, see below) and the
> atomic-accounting migration is applied live
> (`supabase/migrations/20261204040000_unicorn_observability_db.sql`
> and the moved `20261108020000_atomic_accounting.sql` — see
> `supabase/migrations/README.md`). The old audit warning above was
> written when the migration was still pending; it no longer applies.
> The deploy checklist (`docs/DEPLOY_CHECKLIST.md`) is kept as the
> record of what was verified, not as open work.

## Environments

There is currently **one environment: production**. One Supabase project
(`ycvgjzbfsatzymqxbdpr`, ap-northeast-1 / Tokyo), one deployed frontend, no staging project.
If you need to test a money flow before it touches production, create a
separate Supabase project first and point a local `.env` at it — never
test against production data.

## Local setup

```sh
# Node 24 (see .nvmrc; package.json "engines" enforces >= 24)
nvm use        # or: nvm install 24
npm ci
cp .env.example .env   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev    # http://localhost:8080
```

Useful commands:

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build (`dist/`) |
| `npm test` | Vitest unit tests (`tests/`) |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint |

CI (`.github/workflows/ci.yml`) runs all five checks — `npm ci`,
`npm test`, `npx tsc -b`, `npm run lint`, `npm run build` — on every
push and pull request.

## Deploying the frontend

The frontend is deployed through Lovable (this repo originated there):

1. Push to `main` (or merge the PR).
2. In Lovable, open the project → **Share → Publish**.
3. Verify the deployed app loads and you can sign in.

There is no separate build-and-upload step: the Lovable publish builds
from the repo. If the Lovable path is ever replaced by a static host,
the build is `npm run build` and the output is `dist/` (gitignored).

> **Build-time env check (F-02):** `npm run build` runs
> `scripts/check-supabase-env.mjs` first. When `VITE_SUPABASE_URL` or
> `VITE_SUPABASE_PUBLISHABLE_KEY` is missing it prints a warning and the
> build continues; the app then renders with the placeholder client.

## Deploying Edge Functions

Requires the [Supabase CLI](https://supabase.com/docs/guides/cli)
logged in and linked to the project:

```sh
supabase link --project-ref ycvgjzbfsatzymqxbdpr
supabase functions deploy <function-name>   # e.g. update-all-views
supabase functions deploy                  # deploy all functions
```

Secrets are set in the Supabase dashboard
(Project Settings → Edge Functions → Secrets), **never** in the repo.

> **CI does not gate what is live (A-OBS-06).** GitHub Actions runs
> lint + tests + the edge-function auth check
> (`scripts/check-edge-auth.mjs`) on every push, and it must stay
> green — but Lovable publishes the site from its own build, outside
> CI. A green CI run does not mean the live site has the change, and a
> red CI run does not stop a Lovable publish. After pushing, always
> confirm the live bundle changed (the Lovable deployment id + the
> `index-*.js` hash served by `https://amplifyclipping.lovable.app`)
> before telling anyone the fix is live. Do not rewire Lovable to gate
> on CI; that is a product decision, not a code fix.
See `docs/SECRETS.md` for the full inventory, including which secret
each function needs and what breaks when one is missing.

After deploying functions that depend on new database objects, verify
the deploy gate in `docs/DEPLOY_CHECKLIST.md` (the `accounting_*` RPCs
must exist before the money functions can work).

## Daily cron — view refresh

`.github/workflows/update-views-cron.yml` runs daily at **06:00 UTC**
(plus manual `workflow_dispatch`). It POSTs to the `update-all-views`
Edge Function with the `UPDATE_VIEWS_CRON_SECRET` GitHub secret as
the `x-update-views-token` header. The function refreshes views for all
submissions, recomputes earnings, and reverses below-threshold clips.

- The workflow retries the call up to 3 times with backoff on
  non-200 responses. The function is idempotent per run (re-running it
  recomputes from current views; it does not double-apply earnings).
- A failed run shows as a failed Actions run — check the Actions tab
  if views look stale. There is no separate alerting yet (see audit
  H-35).

## Rollback

- **Frontend:** redeploy the previous commit — revert the commit on
  `main` (or `git revert <sha>` + push) and re-publish in Lovable.
- **Edge Functions:** redeploy from the previous commit —
  `git checkout <sha> -- supabase/functions/<name>` then
  `supabase functions deploy <name>`. There is no function versioning
  in the dashboard; git is the source of truth.
- **Database:** there is no automatic rollback for migrations. Before
  applying any migration, snapshot the production database
  (see `docs/DEPLOY_CHECKLIST.md` step a).

## Project layout

- `src/` — React frontend (pages, components, hooks)
- `supabase/migrations/` — applied migrations (see
  `supabase/migrations/README.md` for the applied-live record; the
  former `supabase/pending-migrations/` files were moved here on
  2026-12-04, content unchanged)
- `supabase/functions/` — Deno Edge Functions (`_shared/` holds the
  shared auth/accounting helpers)
- `supabase/deno.json` — import map pinning function dependency versions
- `tests/` — Vitest unit tests
- `docs/` — `SECRETS.md` (env/secret inventory),
  `DEPLOY_CHECKLIST.md` (ordered pre-production live steps)
