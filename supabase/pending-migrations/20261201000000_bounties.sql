-- New UI branch: bounties table + self-service role picker.
-- PENDING MIGRATION — not applied. Do not apply it here; the
-- fix-all work on main owns database changes. This file ships with
-- the new-ui branch so the bounties model and the role picker have
-- their server side ready when the branch is reviewed.
--
-- 1. bounties: one paid slot pool inside a campaign. Until this lands,
--    the UI derives bounties from campaign fields (see src/lib/bounties.ts).
-- 2. set_my_role: lets a signed-in user pick creator or brand for
--    themselves after a social sign-in, which carries no role.
--    It refuses admin, client and platform_admin roles outright, and
--    refuses to touch an account that already holds one of those.

-- ---------------------------------------------------------------- bounties
CREATE TABLE IF NOT EXISTS public.bounties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pool_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (pool_amount >= 0),
  min_views INTEGER NOT NULL DEFAULT 0 CHECK (min_views >= 0),
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'cap_reached', 'ended')),
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bounties_campaign_id_idx ON public.bounties (campaign_id);

ALTER TABLE public.bounties ENABLE ROW LEVEL SECURITY;

-- Reads are public to signed-in users; writes stay server-side
-- (edge functions / admin) until a client flow needs them.
DROP POLICY IF EXISTS "Anyone authenticated can view bounties" ON public.bounties;
CREATE POLICY "Anyone authenticated can view bounties"
  ON public.bounties FOR SELECT TO authenticated USING (true);

-- ------------------------------------------------------------- set_my_role
CREATE OR REPLACE FUNCTION public.set_my_role(new_role app_role)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_role app_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF new_role NOT IN ('creator', 'brand') THEN
    RAISE EXCEPTION 'Role not allowed';
  END IF;

  SELECT role INTO current_role
  FROM public.user_roles
  WHERE user_id = auth.uid()
  ORDER BY role
  LIMIT 1;

  -- An account holding an admin, client or platform role is managed
  -- by an admin. Never let self-service touch it.
  IF current_role IS NOT NULL AND current_role NOT IN ('creator', 'brand') THEN
    RAISE EXCEPTION 'Role is managed by an admin';
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (auth.uid(), new_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Keep exactly one self-service role on the account.
  DELETE FROM public.user_roles
  WHERE user_id = auth.uid()
    AND role <> new_role
    AND role IN ('creator', 'brand');
END;
$$;

REVOKE ALL ON FUNCTION public.set_my_role(app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_my_role(app_role) TO authenticated;
