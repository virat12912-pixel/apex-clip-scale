-- Discord/Google display rule (Ramon, 2026-12-04).
--
-- A user who signed in via Discord or Google never typed their email into
-- the site; the provider handed it over. Showing that email in the UI
-- looks like leaking private info, so everywhere except Manage Users the
-- UI shows only the provider username (profiles.full_name) plus a
-- provider label, never the email. Manage Users (admin) still shows both
-- name and email, plus a provider badge.
--
-- auth_provider records how the account was created: 'discord', 'google'
-- or 'email'. It is set from the JWT app_metadata.provider at profile
-- creation (ensure_user_setup) and preserved afterwards, so the backfill
-- below stays authoritative for existing rows.
-- Backfill priority: discord if any discord identity exists, else google
-- if any google identity exists, else 'email'.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'email';

UPDATE public.profiles p
SET auth_provider = (
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = p.id AND i.provider = 'discord') THEN 'discord'
    WHEN EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = p.id AND i.provider = 'google') THEN 'google'
    ELSE 'email'
  END
);

-- ensure_user_setup: record the sign-in provider on profile creation,
-- preserve an existing value on conflict (never overwrite).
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
  jwt_provider text;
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
  jwt_provider := COALESCE(auth.jwt() -> 'app_metadata' ->> 'provider', 'email');

  INSERT INTO public.profiles (id, email, full_name, auth_provider)
  VALUES (
    current_user_id,
    COALESCE(NULLIF(jwt_email, ''), current_user_id::text || '@placeholder.local'),
    NULLIF(jwt_full_name, ''),
    jwt_provider
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(NULLIF(EXCLUDED.email, ''), profiles.email),
    full_name = COALESCE(profiles.full_name, EXCLUDED.full_name),
    auth_provider = COALESCE(profiles.auth_provider, EXCLUDED.auth_provider);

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
