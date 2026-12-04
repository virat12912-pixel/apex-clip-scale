-- =====================================================================
-- FIX (2026-12-04, screen-recording report): social-account usernames
-- must be stored EXACTLY as the user types them. The 2026-12-03 QA
-- migration (20261203110000) lowercased every username at insert
-- ("Theunfiltredroomm" -> "theunfiltredroomm"), which breaks YouTube
-- verification: YouTube handles are case-sensitive for the channel
-- lookup, so the lowercased name fails to resolve the channel.
--
-- This replaces public.normalize_social_username() so it only trims
-- whitespace and strips a leading @ — no lowercasing. All comparisons
-- elsewhere (fetch-social-profile, fetch-youtube-views ownership check,
-- useSubmissions) already compare case-insensitively, so existing
-- lowercased rows keep matching. Existing rows are NOT rewritten here.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.normalize_social_username() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v text;
BEGIN
 IF TG_OP='UPDATE' AND NEW.username IS NOT DISTINCT FROM OLD.username THEN RETURN NEW; END IF;
 v := ltrim(btrim(NEW.username), '@');
 IF v IS NULL OR v = '' THEN RAISE EXCEPTION 'Social account username must not be empty'; END IF;
 IF length(v) > 64 THEN RAISE EXCEPTION 'Social account username is too long (maximum 64 characters)'; END IF;
 NEW.username := v;
 RETURN NEW;
END $$;
