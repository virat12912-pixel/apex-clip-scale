-- Fix-all Track B, B-09 (HIGH): stop campaign owners reopening completed
-- campaigns and rewriting payout thresholds / end dates via direct update.
--
-- A WITH CHECK on the UPDATE policy cannot express these rules — it sees
-- only the NEW row, not what changed — so they are enforced with a BEFORE
-- UPDATE trigger (guard_campaign_lifecycle), plus a WITH CHECK on the
-- policy itself to stop ownership transfer (an owner could otherwise set
-- created_by to another user, since the old policy had no WITH CHECK).
--
-- Rules (non-admin, non-service-role callers only; admins and the
-- accounting RPCs pass through):
-- * A completed campaign can never be reopened by its owner (mirrors the
--   guard_accounting_write rule in the pending accounting migration).
-- * Once any clip has been submitted, min_views / min_payout_views cannot
--   be lowered (that would make sub-threshold clips payout-eligible) and
--   end_date cannot be extended (that would keep a campaign earning past
--   its close). Before the first submission the owner may still fix them.
-- Legitimate owner actions are unaffected: pausing, completing, raising
-- thresholds, and shortening the end date all still work, as do all
-- admin edits. guard_campaign_money_fields (P0) still guards the money
-- fields themselves.

CREATE OR REPLACE FUNCTION public.guard_campaign_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  has_submissions boolean;
BEGIN
  IF current_setting('app.accounting_rpc', true) = 'on'
    OR auth.uid() IS NULL
    OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'completed' AND NEW.status <> 'completed' THEN
    RAISE EXCEPTION 'Only an admin may reopen a completed campaign';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.submissions WHERE campaign_id = OLD.id
  ) INTO has_submissions;

  IF has_submissions THEN
    IF coalesce(NEW.min_views, 1000) < coalesce(OLD.min_views, 1000)
      OR coalesce(NEW.min_payout_views, 1000) < coalesce(OLD.min_payout_views, 1000) THEN
      RAISE EXCEPTION 'Payout thresholds cannot be lowered after clips have been submitted';
    END IF;
    IF NEW.end_date IS DISTINCT FROM OLD.end_date
      AND (OLD.end_date IS NULL OR NEW.end_date > OLD.end_date) THEN
      RAISE EXCEPTION 'Campaign end date cannot be extended after clips have been submitted';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_campaign_lifecycle ON public.campaigns;
CREATE TRIGGER guard_campaign_lifecycle
  BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.guard_campaign_lifecycle();

-- WITH CHECK so an owner cannot transfer a campaign by rewriting
-- created_by (the old policy had USING only, no WITH CHECK).
DROP POLICY IF EXISTS "Brands can update own campaigns" ON public.campaigns;
CREATE POLICY "Brands can update own campaigns"
  ON public.campaigns
  FOR UPDATE
  TO authenticated
  USING (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));
