-- Fix-all Track B, B-22 (LOW): give get_user_role a deterministic
-- PRIORITY order instead of an alphabetical accident.
--
-- A user holding several roles previously resolved to whichever role
-- sorts first alphabetically (admin, brand, client_admin, ...), so e.g.
-- brand + creator resolved as brand regardless of which role is primary.
-- Priority now: admin > platform_admin > brand > client_admin >
-- client_manager > client_viewer > creator > clipper. The frontend
-- (src/lib/roles.ts ROLE_PRIORITY + useAuth) resolves with the same
-- order, so the server function and the client agree.
-- get_user_role is used only for logging in admin-change-role, so the
-- impact is cosmetic — but it is now semantically correct, not an
-- alphabetical accident.

CREATE OR REPLACE FUNCTION public.get_user_role(_user_id UUID)
RETURNS app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.user_roles
  WHERE user_id = _user_id
  ORDER BY CASE role
    WHEN 'admin' THEN 1
    WHEN 'platform_admin' THEN 2
    WHEN 'brand' THEN 3
    WHEN 'client_admin' THEN 4
    WHEN 'client_manager' THEN 5
    WHEN 'client_viewer' THEN 6
    WHEN 'creator' THEN 7
    WHEN 'clipper' THEN 8
    ELSE 9
  END
  LIMIT 1
$$;
