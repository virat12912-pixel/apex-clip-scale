-- Drop the brand-funding system (2026-12-01).
--
-- Model change: brands never fund campaigns through the site and never
-- create campaigns. Money is handled off-site in the backend; an admin
-- sets the campaign up through the site. The client_balances /
-- balance_transactions tables, their triggers and their RPCs are dead:
-- nothing creates a balance row anymore (the create-campaign function no
-- longer gates on or reserves a balance, the balance UI and the top-up
-- flows are gone from the frontend).
--
-- Kept working:
--   * ensure_user_setup() is still called from useAuth on sign-in. It is
--     redefined here WITHOUT the client_balances insert; it still creates
--     the profile, the creator wallet and the default creator role.
--   * Creator wallets / locked_earnings / paid_balance (the payout side)
--     are untouched — this migration drops only the brand-funding tables.
--   * The B-03 direct-insert policy on campaigns stays dropped; campaign
--     creation still goes through the create-campaign edge function only.
--
-- NOT applied live by this file. It joins the pending migration queue;
-- the live DB apply is blocked on the separate C-4 duplicate-submissions
-- decision.

-- ---------------------------------------------------------------- triggers
DROP TRIGGER IF EXISTS release_campaign_reservation_on_complete ON public.campaigns;
DROP TRIGGER IF EXISTS release_campaign_reservation_on_delete ON public.campaigns;
DROP TRIGGER IF EXISTS ensure_client_balance_row ON public.profiles;

-- ---------------------------------------------------------------- functions
DROP FUNCTION IF EXISTS public.release_campaign_reservation();
DROP FUNCTION IF EXISTS public.ensure_client_balance_row();
DROP FUNCTION IF EXISTS public.admin_adjust_balance(uuid, numeric, text, text, text);

-- ensure_user_setup, redefined without the client_balances insert.
-- (Same body as 20261121010004_audit_p0_client_balances.sql, minus the
-- balance insert. Profiles, wallets and the default role stay.)
CREATE OR REPLACE FUNCTION public.ensure_user_setup()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id uuid;
  jwt_email text;
  jwt_full_name text;
BEGIN
  current_user_id := auth.uid();

  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  jwt_email := COALESCE(auth.jwt() ->> 'email', '');
  jwt_full_name := COALESCE(
    auth.jwt() ->> 'full_name',
    auth.jwt() ->> 'name',
    auth.jwt() -> 'user_metadata' ->> 'full_name',
    jwt_email
  );

  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    current_user_id,
    COALESCE(NULLIF(jwt_email, ''), current_user_id::text || '@placeholder.local'),
    NULLIF(jwt_full_name, '')
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(NULLIF(EXCLUDED.email, ''), profiles.email),
    full_name = COALESCE(profiles.full_name, EXCLUDED.full_name);

  INSERT INTO public.wallets (user_id)
  VALUES (current_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = current_user_id
  ) THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (current_user_id, 'creator');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_user_setup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_user_setup() TO authenticated;

-- ---------------------------------------------------------------- tables
-- CASCADE drops the tables' CHECK constraints, RLS policies and the
-- balance_transactions idempotency unique index with them.
DROP TABLE IF EXISTS public.balance_transactions CASCADE;
DROP TABLE IF EXISTS public.client_balances CASCADE;
