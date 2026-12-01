-- Fix-all Track B, B-21 (LOW): extend guard_profile_trust_fields to also
-- block owner updates to email and referral_code (the P0 trigger covered
-- only is_banned, payment_verified, clipper_tier, approval_rate,
-- total_views_generated).
--
-- email: an owner could set an arbitrary display email (impersonation /
-- confusion — the auth email is unchanged, but the profile email is what
-- admins and brands see). The one legitimate owner-driven email write is
-- ensure_user_setup's login-time sync, which copies the caller's OWN auth
-- JWT email into profiles.email — so the trigger allows an email change
-- exactly when the new value equals auth.jwt() ->> 'email', and blocks
-- anything else.
-- referral_code: server-generated (APEX + 8 hex), UNIQUE, never written
-- by any frontend flow (grep: only the column default and a select in
-- useAuth) and read by no money logic today — but if referrals ever pay
-- out, an owner-set code is a payout vector. Blocked outright for owners.
-- Admins and the service role still pass through, as before.

CREATE OR REPLACE FUNCTION public.guard_profile_trust_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.is_banned IS DISTINCT FROM OLD.is_banned
    OR NEW.payment_verified IS DISTINCT FROM OLD.payment_verified
    OR NEW.clipper_tier IS DISTINCT FROM OLD.clipper_tier
    OR NEW.approval_rate IS DISTINCT FROM OLD.approval_rate
    OR NEW.total_views_generated IS DISTINCT FROM OLD.total_views_generated
    -- B-21: email may only be synced to the caller's own auth email
    -- (ensure_user_setup); any other value is blocked. referral_code is
    -- server-generated and never owner-editable.
    OR (NEW.email IS DISTINCT FROM OLD.email
        AND NEW.email IS DISTINCT FROM auth.jwt() ->> 'email')
    OR NEW.referral_code IS DISTINCT FROM OLD.referral_code THEN
    RAISE EXCEPTION 'Trust fields on profiles can only be changed by an admin';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_trust_fields ON public.profiles;
CREATE TRIGGER guard_profile_trust_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_trust_fields();
