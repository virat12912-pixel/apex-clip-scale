-- 20261204040000_unicorn_observability_db.sql
--
-- Unicorn audit workstream: observability, backups, DB hardening
-- (A-OBS-01..08, I-DB-04/06/07/08/09/10/11, A-ARCH-07 note in README).
--
-- Applied live via the Management API SQL endpoint (NOT via `supabase db
-- push` — the live DB has no supabase_migrations history). Idempotent
-- where it can be: IF NOT EXISTS / OR REPLACE / DROP ... IF EXISTS, so a
-- re-run is safe. It does NOT re-apply the pending-migrations files.
--
-- Contents:
--   1. Observability tables: health_checks, alerts, scraper_health_probes,
--      reconciliation_runs, frontend_errors, database_backups + private
--      `backups` storage bucket (A-OBS-01/02/03/05/07).
--   2. notify_admins() + run_reconciliation() + admin_dashboard_stats() +
--      admin_submission_counts() (A-OBS-05, I-DB-04 server aggregates).
--   3. Audit-trail hardening: admin_logs INSERT policy already absent
--      live (dropped in Wave 2 — dropped again here if present),
--      admin_logs.admin_id nullable + FK ON DELETE SET NULL,
--      final_submission_reviews direct-write policy revoked (I-DB-06,
--      A-OBS-04).
--   4. Provisioning TOCTOU: ensure_user_setup / handle_new_user upserts
--      (I-DB-07).
--   5. Money precision: all money columns numeric(12,2); CHECKs
--      rate_value <= 10000, budget_alert_threshold 0..100 (I-DB-08).
--   6. Missing indexes (I-DB-09).
--   7. Drop dead tables campaign_analytics / clipper_stats / referrals
--      (I-DB-10). account_deletion_requests is KEPT (live code paths).
--   8. Audit-log gaps: campaign change trigger, brand-application
--      decision trigger, assignment triggers, complete_expired_campaigns
--      run summary (I-DB-11). Threshold-reversal logging inside
--      accounting_clip is owned by a sibling workstream — NOT touched.
--   9. campaign_accepted_spend() fixed to drive off the UNION of
--      submission creators + final users (I-DB-02 hole: final-only
--      creators contributed $0), then spent_budget resynced from it.
--      Required before the frontend reads spent_budget instead of
--      recomputing it client-side (I-DB-04).
--
-- PITR is deliberately NOT enabled here: it is a $100/mo paid add-on
-- (billing/addons `pitr`, variant pitr_7) and needs Ramon's billing
-- decision. The scheduled JSON backup (backup-database edge function +
-- docs/BACKUP-RUNBOOK.md) is the backup until then.

-- =====================================================================
-- 1. Observability tables
-- =====================================================================

create table if not exists public.health_checks (
  id uuid primary key default gen_random_uuid(),
  check_name text not null,
  status text not null check (status in ('ok', 'degraded', 'down')),
  latency_ms integer,
  details jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now()
);
create index if not exists idx_health_checks_name_checked
  on public.health_checks (check_name, checked_at desc);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  alert_key text not null,
  severity text not null check (severity in ('warning', 'critical')),
  title text not null,
  message text not null,
  context jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists idx_alerts_key_status
  on public.alerts (alert_key, status, created_at desc);

create table if not exists public.scraper_health_probes (
  id uuid primary key default gen_random_uuid(),
  probe_kind text not null check (probe_kind in ('health', 'video')),
  status text not null check (status in ('ok', 'degraded', 'down')),
  latency_ms integer,
  video_url text,
  views integer,
  details jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now()
);
create index if not exists idx_scraper_probes_kind_checked
  on public.scraper_health_probes (probe_kind, checked_at desc);

create table if not exists public.reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  run_at timestamptz not null default now(),
  wallet_drift numeric(12,2) not null default 0,
  campaign_drift numeric(12,2) not null default 0,
  paid_drift numeric(12,2) not null default 0,
  wallet_mismatches integer not null default 0,
  campaign_mismatches integer not null default 0,
  paid_mismatches integer not null default 0,
  details jsonb not null default '{}'::jsonb,
  status text not null check (status in ('clean', 'drift'))
);
create index if not exists idx_reconciliation_runs_run_at
  on public.reconciliation_runs (run_at desc);

create table if not exists public.frontend_errors (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  context text,
  stack text,
  url text,
  user_agent text,
  user_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_frontend_errors_created
  on public.frontend_errors (created_at desc);

create table if not exists public.database_backups (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'ok', 'failed', 'verified')),
  storage_path text,
  tables jsonb not null default '{}'::jsonb,
  row_total integer not null default 0,
  error text,
  restore_verified_at timestamptz,
  restore_note text
);
create index if not exists idx_database_backups_started
  on public.database_backups (started_at desc);

-- Private bucket for scheduled logical backups (A-OBS-01). Service-role
-- uploads bypass RLS; no storage policies are created, so no anon or
-- authenticated caller can read backup objects.
insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

-- Admin-only reads for the observability tables (service_role /
-- SECURITY DEFINER writers bypass RLS; there are deliberately NO insert
-- policies for any caller).
alter table public.health_checks enable row level security;
alter table public.alerts enable row level security;
alter table public.scraper_health_probes enable row level security;
alter table public.reconciliation_runs enable row level security;
alter table public.frontend_errors enable row level security;
alter table public.database_backups enable row level security;

drop policy if exists "Admins can view health checks" on public.health_checks;
create policy "Admins can view health checks" on public.health_checks
  for select using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "Admins can view alerts" on public.alerts;
create policy "Admins can view alerts" on public.alerts
  for select using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "Admins can view scraper probes" on public.scraper_health_probes;
create policy "Admins can view scraper probes" on public.scraper_health_probes
  for select using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "Admins can view reconciliation runs" on public.reconciliation_runs;
create policy "Admins can view reconciliation runs" on public.reconciliation_runs
  for select using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "Admins can view frontend errors" on public.frontend_errors;
create policy "Admins can view frontend errors" on public.frontend_errors
  for select using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "Admins can view database backups" on public.database_backups;
create policy "Admins can view database backups" on public.database_backups
  for select using (public.has_role(auth.uid(), 'admin'));

-- =====================================================================
-- 2. Admin notifications + reconciliation + admin aggregates
-- =====================================================================

-- Internal helper: notify every admin / platform_admin. SECURITY
-- DEFINER so the scheduled jobs can call it; execution is revoked
-- from PUBLIC below (only postgres + service_role may call it) so a
-- PostgREST caller cannot spam admins.
create or replace function public.notify_admins(
  p_title text, p_message text,
  p_type text default 'system_alert',
  p_related_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_count integer := 0;
begin
  insert into public.notifications (user_id, type, title, message, related_id, read)
  select ur.user_id, p_type, p_title, p_message, p_related_id, false
  from public.user_roles ur
  where ur.role in ('admin', 'platform_admin');
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.notify_admins(text, text, text, uuid) from public;
grant execute on function public.notify_admins(text, text, text, uuid) to postgres, service_role;

-- Daily ledger reconciliation (A-OBS-05). Same accepted-earnings rule as
-- lib/earnings.ts and campaign_accepted_spend: per (user, campaign) an
-- approved|paid final's final_earnings REPLACES the approved clip sum.
-- Checks: wallets (pending+locked+paid) vs expected accepted earnings,
-- campaigns stored spent_budget vs campaign_accepted_spend(), wallets
-- paid_balance vs sum(paid payouts). Writes reconciliation_runs and, on
-- any non-zero drift, notifies all admins. Callable by the scheduled job
-- (postgres / service_role) and by admins; a non-admin authenticated
-- caller is rejected, matching complete_expired_campaigns' guard shape.
create or replace function public.run_reconciliation()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_wallet_mismatches integer := 0;
  v_campaign_mismatches integer := 0;
  v_paid_mismatches integer := 0;
  v_wallet_drift numeric(12,2) := 0;
  v_campaign_drift numeric(12,2) := 0;
  v_paid_drift numeric(12,2) := 0;
  v_wallet_details jsonb := '[]'::jsonb;
  v_campaign_details jsonb := '[]'::jsonb;
  v_paid_details jsonb := '[]'::jsonb;
  v_status text;
  v_run_id uuid;
begin
  if auth.uid() is not null
    and not public.has_role(auth.uid(), 'admin')
    and not public.has_role(auth.uid(), 'platform_admin') then
    raise exception 'Forbidden';
  end if;

  -- Wallets vs expected accepted earnings.
  with user_campaigns as (
    select w.user_id, c.campaign_id
    from public.wallets w
    join (
      select creator_id as user_id, campaign_id from public.submissions
      union
      select user_id, campaign_id from public.final_submissions
    ) c on c.user_id = w.user_id
  ),
  expected as (
    select uc.user_id,
      case when fs.status in ('approved', 'paid')
        then coalesce(fs.final_earnings, 0)
        else coalesce(cs.s, 0) end as amt
    from user_campaigns uc
    left join public.final_submissions fs
      on fs.campaign_id = uc.campaign_id and fs.user_id = uc.user_id
    left join (
      select campaign_id, creator_id, sum(earnings) as s
      from public.submissions
      where status in ('approved', 'paid')
      group by campaign_id, creator_id
    ) cs on cs.campaign_id = uc.campaign_id and cs.creator_id = uc.user_id
  ),
  expected_totals as (
    select user_id, coalesce(sum(amt), 0) as expected_total
    from expected group by user_id
  ),
  mism as (
    select w.user_id,
      (w.pending_balance + w.locked_earnings + w.paid_balance) as wallet_total,
      coalesce(et.expected_total, 0) as expected_total,
      ((w.pending_balance + w.locked_earnings + w.paid_balance) - coalesce(et.expected_total, 0)) as diff
    from public.wallets w
    left join expected_totals et on et.user_id = w.user_id
    where (w.pending_balance + w.locked_earnings + w.paid_balance) <> coalesce(et.expected_total, 0)
  )
  select count(*), coalesce(sum(abs(diff)), 0),
    coalesce(jsonb_agg(jsonb_build_object(
      'user_id', user_id, 'wallet_total', wallet_total,
      'expected', expected_total, 'diff', diff
    )), '[]'::jsonb)
  into v_wallet_mismatches, v_wallet_drift, v_wallet_details
  from mism;

  -- Campaigns: stored spent_budget vs computed accepted spend.
  with mism as (
    select c.id, c.name, c.spent_budget,
      public.campaign_accepted_spend(c.id) as computed,
      (c.spent_budget - public.campaign_accepted_spend(c.id)) as diff
    from public.campaigns c
    where c.spent_budget <> public.campaign_accepted_spend(c.id)
  )
  select count(*), coalesce(sum(abs(diff)), 0),
    coalesce(jsonb_agg(jsonb_build_object(
      'campaign_id', id, 'name', name, 'stored', spent_budget,
      'computed', computed, 'diff', diff
    )), '[]'::jsonb)
  into v_campaign_mismatches, v_campaign_drift, v_campaign_details
  from mism;

  -- Paid balances vs paid payouts.
  with paid_sums as (
    select user_id, sum(amount) as paid_sum
    from public.payouts where status = 'paid' group by user_id
  ),
  mism as (
    select w.user_id, w.paid_balance, coalesce(ps.paid_sum, 0) as paid_sum,
      (w.paid_balance - coalesce(ps.paid_sum, 0)) as diff
    from public.wallets w
    left join paid_sums ps on ps.user_id = w.user_id
    where w.paid_balance <> coalesce(ps.paid_sum, 0)
  )
  select count(*), coalesce(sum(abs(diff)), 0),
    coalesce(jsonb_agg(jsonb_build_object(
      'user_id', user_id, 'paid_balance', paid_balance,
      'paid_payouts', paid_sum, 'diff', diff
    )), '[]'::jsonb)
  into v_paid_mismatches, v_paid_drift, v_paid_details
  from mism;

  v_status := case when v_wallet_drift = 0 and v_campaign_drift = 0 and v_paid_drift = 0
    then 'clean' else 'drift' end;

  insert into public.reconciliation_runs (
    wallet_drift, campaign_drift, paid_drift,
    wallet_mismatches, campaign_mismatches, paid_mismatches,
    details, status
  ) values (
    v_wallet_drift, v_campaign_drift, v_paid_drift,
    v_wallet_mismatches, v_campaign_mismatches, v_paid_mismatches,
    jsonb_build_object(
      'wallets', v_wallet_details,
      'campaigns', v_campaign_details,
      'paid', v_paid_details
    ),
    v_status
  ) returning id into v_run_id;

  if v_status = 'drift' then
    perform public.notify_admins(
      'Ledger drift detected',
      format('Reconciliation found drift — wallets $%s (%s rows), campaigns $%s (%s rows), paid $%s (%s rows). Run %s.',
        v_wallet_drift, v_wallet_mismatches,
        v_campaign_drift, v_campaign_mismatches,
        v_paid_drift, v_paid_mismatches, v_run_id),
      'system_alert', v_run_id
    );
  end if;

  return jsonb_build_object(
    'success', true, 'run_id', v_run_id, 'status', v_status,
    'wallet_drift', v_wallet_drift, 'wallet_mismatches', v_wallet_mismatches,
    'campaign_drift', v_campaign_drift, 'campaign_mismatches', v_campaign_mismatches,
    'paid_drift', v_paid_drift, 'paid_mismatches', v_paid_mismatches
  );
end;
$function$;

revoke all on function public.run_reconciliation() from public;
grant execute on function public.run_reconciliation() to postgres, service_role;

-- Admin dashboard aggregates (I-DB-04): one server-side aggregate
-- replaces the dashboard's four unbounded full-table fetches
-- (submissions, payouts, wallets, campaigns). Admin-only.
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null
    or (not public.has_role(auth.uid(), 'admin')
      and not public.has_role(auth.uid(), 'platform_admin')) then
    raise exception 'Forbidden';
  end if;

  select jsonb_build_object(
    'total_submissions', (select count(*) from public.submissions),
    'pending_submissions', (select count(*) from public.submissions where status = 'pending'),
    'approved_submissions', (select count(*) from public.submissions where status in ('approved', 'paid')),
    'total_views_approved', (select coalesce(sum(views), 0) from public.submissions where status in ('approved', 'paid')),
    'total_earnings_approved', (select coalesce(sum(earnings), 0) from public.submissions where status in ('approved', 'paid')),
    'pending_payouts', (select count(*) from public.payouts where status = 'pending'),
    'pending_payout_amount', (select coalesce(sum(amount), 0) from public.payouts where status = 'pending'),
    'total_paid_out', (select coalesce(sum(amount), 0) from public.payouts where status = 'paid'),
    'total_owed_to_creators', (select coalesce(sum(pending_balance), 0) from public.wallets),
    'pending_brand_apps', (select count(*) from public.brand_applications where status = 'pending'),
    'total_campaigns', (select count(*) from public.campaigns),
    'healthy_campaigns', (select count(*) from public.campaigns where health_status = 'healthy' and status = 'active'),
    'needs_attention_campaigns', (select count(*) from public.campaigns where health_status = 'needs_attention' and status = 'active'),
    'underperforming_campaigns', (select count(*) from public.campaigns where health_status = 'underperforming' and status = 'active'),
    'recent_pending_submissions', coalesce((
      select jsonb_agg(t) from (
        select s.id, s.created_at,
          p.full_name as creator_name, c.name as campaign_name
        from public.submissions s
        left join public.profiles p on p.id = s.creator_id
        left join public.campaigns c on c.id = s.campaign_id
        where s.status = 'pending'
        order by s.created_at desc limit 5
      ) t
    ), '[]'::jsonb),
    'recent_pending_payouts', coalesce((
      select jsonb_agg(t) from (
        select py.id, py.amount, py.payout_method, py.created_at,
          p.full_name as creator_name
        from public.payouts py
        left join public.profiles p on p.id = py.user_id
        where py.status = 'pending'
        order by py.created_at desc limit 5
      ) t
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;

-- Per-campaign submission counts for the admin submissions page
-- (I-DB-04): the page needs counts, not rows. Admin-only.
create or replace function public.admin_submission_counts()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null
    or (not public.has_role(auth.uid(), 'admin')
      and not public.has_role(auth.uid(), 'platform_admin')) then
    raise exception 'Forbidden';
  end if;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_result
  from (
    select campaign_id,
      count(*)::integer as total,
      count(*) filter (where status = 'pending')::integer as pending,
      count(*) filter (where status in ('approved', 'paid'))::integer as approved
    from public.submissions
    group by campaign_id
  ) t;
  return v_result;
end;
$function$;

-- =====================================================================
-- 3. Audit-trail hardening (A-OBS-04 / I-DB-06 / I-DB-11 FK)
-- =====================================================================

-- Any admin could insert arbitrary admin_logs rows via PostgREST
-- (H-DB-02). The INSERT policy was dropped in Wave 2 (live check
-- 2026-12-04: only the SELECT policy remains); drop it again if it
-- ever reappears, and keep only the admin SELECT policy. All real rows
-- are written by SECURITY DEFINER RPCs / edge functions with the
-- service-role client, which bypass RLS.
drop policy if exists "Admins can insert logs" on public.admin_logs;

-- Deleting an admin must not delete their audit rows (I-DB-11): the
-- FK was ON DELETE CASCADE. System actions (campaign completion runs,
-- threshold sweeps) also need to log with no admin, so admin_id
-- becomes nullable; every human action still supplies it.
alter table public.admin_logs alter column admin_id drop not null;
alter table public.admin_logs drop constraint if exists admin_logs_admin_id_fkey;
alter table public.admin_logs
  add constraint admin_logs_admin_id_fkey
  foreign key (admin_id) references auth.users (id) on delete set null;

-- Review history is fabricable by any admin (I-DB-06): the ALL policy
-- is revoked. Reviews are written only by accounting_review_final
-- (SECURITY DEFINER, sets reviewer_id = auth.uid()). Admins keep
-- SELECT; creators keep SELECT of their own finals' reviews.
drop policy if exists "Admins can manage reviews" on public.final_submission_reviews;
drop policy if exists "Admins can view reviews" on public.final_submission_reviews;
create policy "Admins can view reviews" on public.final_submission_reviews
  for select using (public.has_role(auth.uid(), 'admin'));

-- =====================================================================
-- 4. Provisioning TOCTOU (I-DB-07)
-- =====================================================================

create or replace function public.ensure_user_setup()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  current_user_id uuid;
  jwt_email text;
  jwt_full_name text;
  jwt_provider text;
begin
  current_user_id := auth.uid();

  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  jwt_email := coalesce(auth.jwt() ->> 'email', '');
  jwt_full_name := coalesce(
    auth.jwt() ->> 'full_name',
    auth.jwt() ->> 'name',
    auth.jwt() -> 'user_metadata' ->> 'full_name',
    jwt_email
  );
  jwt_provider := coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', 'email');

  insert into public.profiles (id, email, full_name, auth_provider)
  values (
    current_user_id,
    coalesce(nullif(jwt_email, ''), current_user_id::text || '@placeholder.local'),
    nullif(jwt_full_name, ''),
    jwt_provider
  )
  on conflict (id) do update
  set
    email = coalesce(nullif(excluded.email, ''), profiles.email),
    full_name = coalesce(profiles.full_name, excluded.full_name),
    auth_provider = coalesce(profiles.auth_provider, excluded.auth_provider);

  insert into public.wallets (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  -- I-DB-07: the old IF NOT EXISTS ... THEN INSERT raced under
  -- concurrent first-logins (23505 on user_roles_user_id_role_key).
  insert into public.user_roles (user_id, role)
  values (current_user_id, 'creator')
  on conflict (user_id, role) do nothing;
end;
$function$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- I-DB-07: plain INSERTs failed the whole user creation when the
  -- auth trigger retried. Upserts make a retry a no-op.
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email)
  )
  on conflict (id) do nothing;

  insert into public.wallets (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'creator')
  on conflict (user_id, role) do nothing;

  return new;
end;
$function$;

-- =====================================================================
-- 5. Money precision (I-DB-08)
-- =====================================================================

-- Verified live 2026-12-04 before applying: 0 rows violate the new
-- bounds (rate_value max 75.00, budget_alert_threshold always 80,
-- no money value anywhere near $99,999,999.99).
--
-- ALTER TYPE is blocked while a policy expression references the
-- column, so the four policies that pin money columns to 0 are
-- dropped here and recreated verbatim below (same names, same
-- expressions — verified against pg_policies 2026-12-04). It is also
-- blocked by the public_campaigns view (depends on
-- max_earnings_per_post / rate_value); the view is dropped here and
-- recreated verbatim below.
drop policy if exists "Authenticated users can submit clips" on public.submissions;
drop policy if exists "Creators can submit clips" on public.submissions;
drop policy if exists "Users can insert own final submission" on public.final_submissions;
drop policy if exists "Users can resubmit rejected final submission" on public.final_submissions;
drop view if exists public.public_campaigns;

alter table public.wallets
  alter column pending_balance type numeric(12,2),
  alter column paid_balance type numeric(12,2),
  alter column locked_earnings type numeric(12,2);
alter table public.payouts
  alter column amount type numeric(12,2),
  alter column reserved_amount type numeric(12,2);
alter table public.submissions
  alter column earnings type numeric(12,2);
alter table public.campaigns
  alter column spent_budget type numeric(12,2),
  alter column max_earnings_per_post type numeric(12,2),
  alter column rate_value type numeric(12,2);
alter table public.final_submissions
  alter column final_earnings type numeric(12,2);

-- A typo (7500 vs 75) used to multiply every earning 100x with no
-- bound; the approve path caps per-clip earnings only by
-- max_earnings_per_post (often NULL) and remaining budget.
alter table public.campaigns
  add constraint campaigns_rate_value_max check (rate_value <= 10000);
alter table public.campaigns
  add constraint campaigns_budget_alert_threshold_range
  check (budget_alert_threshold >= 0 and budget_alert_threshold <= 100);

-- Recreate the public_campaigns view verbatim (pg_get_viewdef
-- 2026-12-04; plain view, security-invoker default, so it inherits
-- the caller's RLS — no separate bypass).
create view public.public_campaigns as
select id, created_by, name, description, requirements, platforms,
  niche, rate_value, rate_unit, min_views, min_payout_views,
  max_earnings_per_post, required_hashtags, required_links,
  duration_days, end_date, status, image_url, created_at, updated_at
from public.campaigns;

-- Recreate the four policies dropped above (verbatim).
create policy "Authenticated users can submit clips" on public.submissions
  for insert with check (
    (creator_id = auth.uid())
    and (status = 'pending'::submission_status)
    and (views = 0) and (earnings = (0)::numeric) and (likes = 0) and (comments = 0)
    and (submitted_views = 0)
    and (exists (select 1 from campaigns c
      where ((c.id = submissions.campaign_id)
        and (c.status = 'active'::campaign_status)
        and (c.total_budget > c.spent_budget))))
    and (not coalesce((select profiles.is_banned from profiles
      where (profiles.id = auth.uid())), false))
  );
create policy "Creators can submit clips" on public.submissions
  for insert with check (
    (creator_id = auth.uid())
    and has_role(auth.uid(), 'creator'::app_role)
    and (views = 0) and (earnings = (0)::numeric) and (submitted_views = 0)
    and (likes = 0) and (comments = 0)
    and (status = 'pending'::submission_status)
    and (exists (select 1 from campaigns c
      where ((c.id = submissions.campaign_id)
        and (c.status = 'active'::campaign_status)
        and (c.total_budget > c.spent_budget))))
    and (not coalesce((select profiles.is_banned from profiles
      where (profiles.id = auth.uid())), false))
  );
create policy "Users can insert own final submission" on public.final_submissions
  for insert with check (
    (user_id = auth.uid())
    and (status = 'submitted'::final_submission_status)
    and (final_earnings = (0)::numeric)
    and (verified_views is null)
    and (client_payment_received = false)
    and (not coalesce((select profiles.is_banned from profiles
      where (profiles.id = auth.uid())), false))
  );
create policy "Users can resubmit rejected final submission" on public.final_submissions
  for update
  using ((user_id = auth.uid()) and (status = 'rejected'::final_submission_status))
  with check (
    (user_id = auth.uid())
    and (status = 'submitted'::final_submission_status)
    and (final_earnings = (0)::numeric)
    and (verified_views is null)
  );

-- =====================================================================
-- 6. Missing indexes (I-DB-09)
-- =====================================================================

create index if not exists idx_final_submission_reviews_final_submission_id
  on public.final_submission_reviews (final_submission_id);
create index if not exists idx_final_submissions_user_id
  on public.final_submissions (user_id);
create index if not exists idx_payouts_user_status_created
  on public.payouts (user_id, status, created_at desc);
create index if not exists idx_submissions_campaign_status_created
  on public.submissions (campaign_id, status, created_at desc);
create index if not exists idx_submissions_creator_created
  on public.submissions (creator_id, created_at desc);
create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);
create index if not exists idx_admin_logs_created
  on public.admin_logs (created_at desc);
create index if not exists idx_campaign_assignments_user_id
  on public.campaign_assignments (user_id, campaign_id);
create index if not exists idx_campaign_disqualifications_payout_id
  on public.campaign_disqualifications (payout_id);
create index if not exists idx_campaigns_end_date_status
  on public.campaigns (end_date, status);

-- =====================================================================
-- 7. Dead tables (I-DB-10)
-- =====================================================================

-- 0 rows live, referenced only in the generated types (removed from
-- src/integrations/supabase/types.ts in the same change). Plain DROP:
-- if anything still depends on them this errors instead of cascading.
drop table if exists public.campaign_analytics;
drop table if exists public.clipper_stats;
drop table if exists public.referrals;
-- account_deletion_requests is KEPT: 0 rows but live code paths exist.

-- =====================================================================
-- 8. Audit-log gaps (I-DB-11)
-- =====================================================================

-- Campaign create is logged by the create-campaign edge function
-- (service-role insert, admin_id = caller). Updates / status changes /
-- completion go through direct admin PostgREST updates or
-- complete_expired_campaigns(), so a trigger covers them all. The
-- trigger is SECURITY DEFINER (the insert into admin_logs bypasses
-- RLS the same way the accounting RPCs' inserts do); spent_budget-only
-- updates (sync_campaign_spent) do not fire it.
create or replace function public.log_campaign_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_action text;
begin
  if old.status is distinct from new.status then
    v_action := 'campaign_' || new.status;
  else
    v_action := 'update_campaign';
  end if;
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(), v_action, 'campaign', new.id,
    jsonb_build_object(
      'name', new.name,
      'old_status', old.status, 'new_status', new.status,
      'old_total_budget', old.total_budget, 'new_total_budget', new.total_budget,
      'old_rate_value', old.rate_value, 'new_rate_value', new.rate_value
    )
  );
  return new;
end;
$function$;

drop trigger if exists trg_campaign_audit on public.campaigns;
create trigger trg_campaign_audit
  after update on public.campaigns
  for each row
  when (old.status is distinct from new.status
    or old.name is distinct from new.name
    or old.total_budget is distinct from new.total_budget
    or old.rate_value is distinct from new.rate_value
    or old.min_views is distinct from new.min_views
    or old.end_date is distinct from new.end_date)
  execute function public.log_campaign_change();

-- Brand-application decisions are direct admin PostgREST updates
-- (useBrandApplications) with no log sender; a trigger covers them.
create or replace function public.log_brand_application_decision()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'brand_application_' || new.status, 'brand_application', new.id,
    jsonb_build_object(
      'user_id', new.user_id, 'company_name', new.company_name,
      'old_status', old.status, 'admin_notes', new.admin_notes
    )
  );
  return new;
end;
$function$;

drop trigger if exists trg_brand_application_audit on public.brand_applications;
create trigger trg_brand_application_audit
  after update of status on public.brand_applications
  for each row
  when (old.status is distinct from new.status)
  execute function public.log_brand_application_decision();

-- Assignment create/delete are direct admin PostgREST writes
-- (useCampaignAssignments) with no log sender; triggers cover them.
create or replace function public.log_assignment_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'assign_campaign', 'campaign', new.campaign_id,
      jsonb_build_object('user_id', new.user_id));
    return new;
  else
    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'unassign_campaign', 'campaign', old.campaign_id,
      jsonb_build_object('user_id', old.user_id));
    return old;
  end if;
end;
$function$;

drop trigger if exists trg_assignment_audit_insert on public.campaign_assignments;
create trigger trg_assignment_audit_insert
  after insert on public.campaign_assignments
  for each row execute function public.log_assignment_change();
drop trigger if exists trg_assignment_audit_delete on public.campaign_assignments;
create trigger trg_assignment_audit_delete
  after delete on public.campaign_assignments
  for each row execute function public.log_assignment_change();

-- complete_expired_campaigns(): per-campaign completion rows now come
-- from trg_campaign_audit; the function adds one run-summary row so a
-- sweep is visible as a run, not just N status rows. (Threshold
-- earnings reversals inside accounting_clip are a sibling's scope and
-- are NOT touched here.)
create or replace function public.complete_expired_campaigns()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  expired_ids uuid[];
  v_pending int := 0;
  v_completed int := 0;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Forbidden';
  end if;
  select array_agg(id) into expired_ids from public.campaigns
  where status in ('active', 'private') and end_date is not null and end_date <= now();
  if expired_ids is null then
    return jsonb_build_object('success', true, 'completed_campaigns', 0, 'campaign_ids', '[]'::jsonb, 'auto_rejected_clips', 0);
  end if;
  select count(*) into v_pending from public.submissions
  where campaign_id = any(expired_ids) and status = 'pending';
  update public.campaigns set status = 'completed' where id = any(expired_ids);
  v_completed := coalesce(array_length(expired_ids, 1), 0);
  insert into public.admin_logs (admin_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'complete_expired_campaigns_run', 'campaign', expired_ids[1],
    jsonb_build_object(
      'completed_campaigns', v_completed,
      'campaign_ids', to_jsonb(expired_ids),
      'auto_rejected_clips', v_pending
    )
  );
  return jsonb_build_object('success', true, 'completed_campaigns', v_completed,
    'campaign_ids', to_jsonb(expired_ids), 'auto_rejected_clips', v_pending);
end;
$function$;

-- =====================================================================
-- 9. campaign_accepted_spend() UNION fix (I-DB-02) + resync
-- =====================================================================

-- The old helper drove off DISTINCT creator_id FROM submissions, so a
-- creator with an approved final and zero submission rows contributed
-- $0 to spent_budget. Live impact was $0 (the 4 such finals all had
-- final_earnings = 0), but the stored figure is what the budget gates
-- and the UI now read, so the helper must count them.
create or replace function public.campaign_accepted_spend(p_campaign uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(sum(
    case when fs.status in ('approved', 'paid') then coalesce(fs.final_earnings, 0)
    else coalesce(cs.creator_approved_sum, 0) end), 0)
  from (
    select creator_id from public.submissions where campaign_id = p_campaign
    union
    select user_id from public.final_submissions where campaign_id = p_campaign
  ) creators
  left join public.final_submissions fs
    on fs.campaign_id = p_campaign and fs.user_id = creators.creator_id
  left join (
    select creator_id, coalesce(sum(earnings), 0) as creator_approved_sum
    from public.submissions
    where campaign_id = p_campaign and status in ('approved', 'paid')
    group by creator_id
  ) cs on cs.creator_id = creators.creator_id
$function$;

-- Resync stored spend from the fixed helper (same statement the
-- sync_campaign_spent trigger runs; spent-only updates do not fire
-- trg_campaign_audit).
update public.campaigns
set spent_budget = public.campaign_accepted_spend(id);
