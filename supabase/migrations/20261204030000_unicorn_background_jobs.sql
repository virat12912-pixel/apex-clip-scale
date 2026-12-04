-- Unicorn audit: background processing (A-BG-01..06, A-ARCH-03, I-DB-05, B-BE-02).
--
-- New tables: job_runs (persistent run records + resume cursor + run lock),
-- notification_outbox (transactional outbox for notifications), dead_letters
-- (permanently failing clips, admin-visible). New submission columns for
-- fetch monotonicity (A-BG-04) and failure counting (A-BG-05).
-- New idempotency key on notifications (A-BG-02): a UNIQUE index on the
-- explicit key only. A hard unique index on (user_id, type, related_id)
-- is NOT used: live data already contains legitimate repeats of that
-- triple (e.g. a clip rejected, reprocessed, rejected again), so it
-- would both fail to create and block legitimate re-notifications.
-- Extensions pg_cron / pg_net are enabled here (idempotent); the daily
-- jobs themselves are created by the deploy script, not this migration,
-- because the cron HTTP jobs need the vault secret id.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ─── job_runs (A-BG-01, A-BG-03, A-BG-06) ───────────────────────────────
create table if not exists public.job_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,               -- 'update-all-views' | 'drain-notification-outbox' | 'complete-expired'
  scope text not null default 'campaign', -- 'campaign' | 'user' | 'all'
  campaign_id uuid references public.campaigns(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  triggered_by text not null,       -- 'cron' | 'admin:<uuid>' | 'manual'
  triggered_by_user_id uuid references public.profiles(id) on delete set null,
  status text not null default 'running'
    check (status in ('running','completed','partial','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  total integer not null default 0,
  processed integer not null default 0,
  updated integer not null default 0,
  skipped integer not null default 0,
  errors integer not null default 0,
  -- Resume cursor: keyset position of the last processed submission
  -- (created_at, id). A partial run resumes from here instead of
  -- re-fetching from the top.
  cursor_created_at timestamptz,
  cursor_id uuid,
  resumed_from uuid references public.job_runs(id) on delete set null,
  -- details: { skipped: [{submission_id, reason}], errors: [{submission_id, error}],
  --   reversed: n, completed_campaigns: [...], note: string }
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists job_runs_kind_status_idx
  on public.job_runs (kind, status, started_at desc);
create index if not exists job_runs_campaign_idx
  on public.job_runs (campaign_id, started_at desc);

alter table public.job_runs enable row level security;
-- Admins read run history from the dashboard; service_role (edge fns) bypasses RLS.
drop policy if exists "Admins can view job runs" on public.job_runs;
create policy "Admins can view job runs" on public.job_runs
  for select using (public.has_role(auth.uid(), 'admin'));

-- Atomic run claim (A-BG-03): at most one update-all-views run may be
-- 'running' at a time, whatever triggered it (cron, admin button, GH).
-- A run that has been 'running' for > 30 minutes is treated as abandoned
-- (its per-row work was already committed) and is marked failed so a new
-- run can claim. Returns the claimed row, or NULL when a live run exists.
create or replace function public.claim_refresh_run(
  p_kind text, p_scope text, p_campaign_id uuid, p_user_id uuid,
  p_triggered_by text, p_triggered_by_user_id uuid
) returns public.job_runs
language plpgsql security definer set search_path = public as $$
declare v_row public.job_runs;
begin
  update public.job_runs
     set status = 'failed',
         finished_at = now(),
         details = coalesce(details, '{}'::jsonb) || '{"note":"abandoned: running > 30m, superseded by a new claim"}'::jsonb
   where kind = p_kind and status = 'running'
     and started_at < now() - interval '30 minutes';
  if exists (
    select 1 from public.job_runs
     where kind = p_kind and status = 'running'
  ) then
    return null;
  end if;
  insert into public.job_runs
    (kind, scope, campaign_id, user_id, triggered_by, triggered_by_user_id, status)
  values
    (p_kind, p_scope, p_campaign_id, p_user_id, p_triggered_by, p_triggered_by_user_id, 'running')
  returning * into v_row;
  return v_row;
end;
$$;

-- ─── notification_outbox (A-BG-02) ──────────────────────────────────────
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  message text not null,
  related_id uuid,
  -- Stable dedup key, one per logical notification (e.g.
  -- 'process-submission:<submission_id>:submission_pending'). The
  -- drainer passes it to create-notification, whose unique index on
  -- notifications.idempotency_key makes a retried delivery a no-op.
  idempotency_key text not null,
  status text not null default 'pending'
    check (status in ('pending','sending','sent','failed')),
  attempts integer not null default 0,
  -- When the drainer claimed the row. A row stuck in 'sending' with an
  -- old claimed_at is a drainer that died mid-delivery; the claim
  -- function requeues it so the notification still arrives on retry.
  claimed_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (idempotency_key)
);
create index if not exists notification_outbox_due_idx
  on public.notification_outbox (status, next_attempt_at)
  where status = 'pending';

alter table public.notification_outbox enable row level security;
drop policy if exists "Admins can view notification outbox" on public.notification_outbox;
create policy "Admins can view notification outbox" on public.notification_outbox
  for select using (public.has_role(auth.uid(), 'admin'));

-- Atomic claim for the drainer: requeue rows whose drainer died
-- mid-delivery (status 'sending' with a claimed_at older than 10 min),
-- then mark up to p_limit due rows 'sending' and return them. SKIP LOCKED
-- lets concurrent drainers share the work without double-delivering.
create or replace function public.claim_notification_outbox(p_limit integer)
returns setof public.notification_outbox
language sql security definer set search_path = public as $$
  update public.notification_outbox
     set status = 'pending', claimed_at = null
   where status = 'sending'
     and claimed_at is not null
     and claimed_at < now() - interval '10 minutes';
  update public.notification_outbox o
     set status = 'sending', attempts = attempts + 1, claimed_at = now()
   where o.id in (
     select id from public.notification_outbox
      where status = 'pending' and next_attempt_at <= now()
      order by created_at asc limit greatest(1, least(p_limit, 100))
      for update skip locked
   )
  returning o.*;
$$;

-- ─── dead_letters (A-BG-05) ─────────────────────────────────────────────
create table if not exists public.dead_letters (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  creator_id uuid references public.profiles(id) on delete set null,
  clip_url text not null,
  platform text not null,
  failure_count integer not null default 0,
  last_error text,
  status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (submission_id, status)
);
create index if not exists dead_letters_open_idx
  on public.dead_letters (status, created_at desc) where status = 'open';

alter table public.dead_letters enable row level security;
drop policy if exists "Admins can view dead letters" on public.dead_letters;
create policy "Admins can view dead letters" on public.dead_letters
  for select using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "Admins can resolve dead letters" on public.dead_letters;
create policy "Admins can resolve dead letters" on public.dead_letters
  for update using (public.has_role(auth.uid(), 'admin'));

-- ─── submissions: monotonicity + failure tracking (A-BG-04, A-BG-05) ───
-- metrics_fetched_at is written by the refresh callers (update-all-views,
-- refresh-views) AFTER a successful fetch. The guard triggers only block
-- changes to views/earnings/likes/comments/submitted_views/status, so
-- direct service_role updates of these three columns are permitted.
alter table public.submissions
  add column if not exists metrics_fetched_at timestamptz,
  add column if not exists fetch_failure_count integer not null default 0,
  add column if not exists last_fetch_error text;

-- ─── notifications: idempotency key (A-BG-02) ───────────────────────────
alter table public.notifications
  add column if not exists idempotency_key text;
create unique index if not exists notifications_idempotency_key_uidx
  on public.notifications (idempotency_key) where idempotency_key is not null;

-- ─── Incremental spend recompute (I-DB-05) ─────────────────────────────
-- sync_campaign_spent() runs a full campaign_accepted_spend() aggregate
-- on EVERY submission update, so a refresh run was O(n^2) in rows. While
-- a job_runs refresh is in progress (started < 30m ago) the trigger now
-- skips the per-row recompute; the worker recomputes once per campaign
-- at the end of the run via recompute_campaign_spent(). Outside a run
-- (manual refresh, approve, reject) the trigger behaves exactly as before.
create or replace function public.sync_campaign_spent()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_campaign uuid; v_spent numeric;
begin
  v_campaign := coalesce(new.campaign_id, old.campaign_id);
  if v_campaign is null then return coalesce(new, old); end if;
  -- Batch-refresh window: the worker recomputes once per campaign at
  -- end of run; per-row recompute here would be pure O(n^2) waste.
  if exists (
    select 1 from public.job_runs
     where kind = 'update-all-views' and status = 'running'
       and started_at > now() - interval '30 minutes'
  ) then
    return coalesce(new, old);
  end if;
  select public.campaign_accepted_spend(v_campaign) into v_spent;
  perform set_config('app.accounting_rpc', 'on', true);
  update public.campaigns set spent_budget = v_spent
   where id = v_campaign and spent_budget is distinct from v_spent;
  return coalesce(new, old);
end;
$$;

-- Single batched recompute for one campaign, called once per campaign at
-- end of a refresh run. The spend math itself (campaign_accepted_spend)
-- is untouched.
create or replace function public.recompute_campaign_spent(p_campaign_id uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_spent numeric;
begin
  select public.campaign_accepted_spend(p_campaign_id) into v_spent;
  perform set_config('app.accounting_rpc', 'on', true);
  update public.campaigns set spent_budget = v_spent
   where id = p_campaign_id and spent_budget is distinct from v_spent;
  return v_spent;
end;
$$;
