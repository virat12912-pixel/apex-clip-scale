-- 20261204140000_no_auto_reopen_campaign.sql
-- Ramon's rule (2026-12-04): an ended campaign STAYS ended. Rejecting a
-- clip still reverses the budget (that part is correct and untouched), but
-- it must NEVER flip a completed campaign back to active. Only a manual
-- admin reopen may bring a campaign back.
--
-- This replaces the UNI-BIZ-03 reopen branch in
-- public.refresh_campaign_budget_status() (20261204010000, "a reversal that
-- drops spend below budget reopens a budget-driven completion to active").
-- That branch is removed: the function now only ever completes a campaign
-- (spend >= budget) and never reopens one, and it never clears
-- budget_completed back to false.
--
-- The function is the single place that owns the campaign status flip and
-- is called by accounting_clip (reject path), accounting_review_final,
-- accounting_process_payout reject, and recalculate_campaign_earnings, so
-- fixing it here fixes every path at once.
--
-- Manual reopen is unchanged: the guard in guard_accounting_write() still
-- restricts completed -> anything-else to admins only. The new trigger
-- below keeps budget_completed truthful when an admin does reopen one: it
-- clears the flag so the next budget-hit is a fresh completion.

CREATE OR REPLACE FUNCTION public.refresh_campaign_budget_status(p_campaign uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_spent numeric; v_total numeric; v_status public.campaign_status;
 v_end timestamptz; v_budget_completed boolean;
BEGIN
 SELECT total_budget, status, end_date, coalesce(budget_completed, false)
   INTO v_total, v_status, v_end, v_budget_completed
   FROM public.campaigns WHERE id = p_campaign;
 IF NOT FOUND THEN RETURN; END IF;
 v_spent := public.campaign_accepted_spend(p_campaign);
 UPDATE public.campaigns SET spent_budget = v_spent,
  status = CASE
    WHEN v_spent >= v_total THEN 'completed'::public.campaign_status
    ELSE v_status END,
  budget_completed = CASE
    WHEN v_spent >= v_total THEN true
    ELSE v_budget_completed END
 WHERE id = p_campaign;
END $$;
REVOKE ALL ON FUNCTION public.refresh_campaign_budget_status(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_campaign_budget_status(uuid) TO service_role;

-- Manual reopen coherence: when an admin reopens a completed campaign,
-- clear budget_completed so the flag means "this completion was
-- budget-driven" and not "it once completed by budget, long ago".
-- Fires only on completed -> non-completed. It runs after
-- accounting_campaign_guard (alphabetical trigger order), so the
-- admin-only reopen check has already passed, and it touches nothing
-- refresh_campaign_budget_status() writes (that function never produces a
-- completed -> active transition any more).
CREATE OR REPLACE FUNCTION public.clear_budget_completed_on_manual_reopen() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF OLD.status = 'completed' AND NEW.status <> 'completed' THEN
    NEW.budget_completed := false;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_clear_budget_completed_on_manual_reopen ON public.campaigns;
CREATE TRIGGER trg_clear_budget_completed_on_manual_reopen
BEFORE UPDATE ON public.campaigns FOR EACH ROW
EXECUTE FUNCTION public.clear_budget_completed_on_manual_reopen();
