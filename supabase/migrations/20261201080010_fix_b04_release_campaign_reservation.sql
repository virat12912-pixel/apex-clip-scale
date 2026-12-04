-- B-04 — Release the reserved campaign budget when a campaign is finalised.
-- (Audit 2026-12-01; fix 2026-12-01.)
--
-- create-campaign reserves the full budget (available_balance -= budget,
-- pending_spend += budget). Nothing ever moved it back, so every launched
-- campaign permanently locked its full budget in pending_spend and brands
-- hit $0 available despite unspent funds.
--
-- This migration releases the reservation in the same transaction that
-- finalises the campaign:
--   pending_spend     -= total_budget         (the whole reservation)
--   available_balance += total_budget - spent  (unspent remainder returns)
--   total_spent       += spent                (accepted spend, read through
--                                               the campaign_accepted_spend
--                                               helper — the same rule
--                                               accounting_clip uses)
-- plus one audit ledger row (type campaign_spend, negative amount: the
-- inverse of the +budget reservation row create-campaign wrote).
--
-- It fires on every path that finalises a campaign, because it is a trigger
-- on the status transition into 'completed' (owner/admin completing in the
-- UI, and update-all-views marking end_date-passed campaigns completed),
-- and on DELETE of a never-finalised campaign (its clips are deleted first
-- through delete-submission, which reverses their earnings, so spent is ~0
-- and the full unspent remainder returns). It fires only on the transition
-- INTO 'completed', so re-updates are no-ops, and it is idempotent: a
-- second call for the same campaign finds OLD.status = 'completed' and
-- does nothing.
--
-- A one-time backfill at the end releases reservations of campaigns that
-- are already completed, conservatively capped at each user's recorded
-- pending_spend (oldest first). Reservations of already-DELETED campaigns
-- cannot be backfilled — no row exists to finalise — and stay locked; an
-- admin can reconcile those from AdminBalances.

CREATE OR REPLACE FUNCTION public.release_campaign_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_campaign public.campaigns;
  spent numeric;
  unspent numeric;
  release_total numeric;
BEGIN
  -- Mark this statement as accounting so the guard trigger (which blocks
  -- direct money writes) lets the balance updates through.
  PERFORM set_config('app.accounting_rpc', 'on', true);

  IF TG_OP = 'DELETE' THEN
    -- A completed campaign's reservation was already released by the
    -- UPDATE trigger; only release for never-finalised campaigns.
    IF OLD.status = 'completed' THEN RETURN OLD; END IF;
    v_campaign := OLD;
  ELSE
    -- Only on the transition INTO 'completed'.
    IF NOT (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed') THEN
      RETURN NEW;
    END IF;
    v_campaign := NEW;
  END IF;

  spent := public.campaign_accepted_spend(v_campaign.id);
  IF spent IS NULL THEN spent := 0; END IF;
  spent := least(greatest(spent, 0), v_campaign.total_budget);

  -- Lock the owner's balance row; skip (with a notice) if none exists —
  -- a reservation implies one, but never fail finalisation over it.
  -- Cap the release at the recorded pending_spend so the books always
  -- balance: pending decrease + available increase + total_spent increase
  -- must sum to the reservation, never more (e.g. if an admin already
  -- adjusted the balance by hand).
  SELECT pending_spend INTO release_total FROM public.client_balances WHERE user_id = v_campaign.created_by FOR UPDATE;
  IF NOT FOUND OR release_total IS NULL OR release_total <= 0 THEN
    RAISE NOTICE 'B-04 release skipped: no pending_spend for user % (campaign %)',
      v_campaign.created_by, v_campaign.id;
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  release_total := least(release_total, v_campaign.total_budget);
  spent := least(spent, release_total);
  unspent := release_total - spent;

  UPDATE public.client_balances SET
    pending_spend = pending_spend - release_total,
    available_balance = available_balance + unspent,
    total_spent = total_spent + spent,
    updated_at = now()
  WHERE user_id = v_campaign.created_by;

  -- Audit ledger row (audit only; balances above are the source of truth).
  -- Negative amount = the inverse of the +budget reservation row.
  INSERT INTO public.balance_transactions (user_id, type, amount, description, related_campaign_id)
  VALUES (v_campaign.created_by, 'campaign_spend', -unspent,
    'Unspent budget released for finalised campaign "' || v_campaign.name || '"',
    v_campaign.id);

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

DROP TRIGGER IF EXISTS release_campaign_reservation_on_complete ON public.campaigns;
CREATE TRIGGER release_campaign_reservation_on_complete
AFTER UPDATE OF status ON public.campaigns
FOR EACH ROW EXECUTE FUNCTION public.release_campaign_reservation();

DROP TRIGGER IF EXISTS release_campaign_reservation_on_delete ON public.campaigns;
CREATE TRIGGER release_campaign_reservation_on_delete
BEFORE DELETE ON public.campaigns
FOR EACH ROW EXECUTE FUNCTION public.release_campaign_reservation();

-- One-time backfill: release reservations of campaigns already completed
-- before this migration. Conservative: never release more than the user's
-- recorded pending_spend, oldest campaign first; a partially-covered
-- campaign releases only the covered part of its reservation (the ledger
-- row records exactly what was released).
DO $$
DECLARE
  r RECORD;
  remaining numeric;
  spent_amt numeric;
  release_amt numeric;
  spend_portion numeric;
BEGIN
  FOR r IN SELECT * FROM public.campaigns WHERE status = 'completed' ORDER BY created_at, id
  LOOP
    SELECT pending_spend INTO remaining FROM public.client_balances WHERE user_id = r.created_by FOR UPDATE;
    IF NOT FOUND OR remaining IS NULL OR remaining <= 0 THEN CONTINUE; END IF;
    spent_amt := public.campaign_accepted_spend(r.id);
    IF spent_amt IS NULL THEN spent_amt := 0; END IF;
    spent_amt := least(greatest(spent_amt, 0), r.total_budget);
    release_amt := least(remaining, r.total_budget);
    spend_portion := least(spent_amt, release_amt);
    UPDATE public.client_balances SET
      pending_spend = pending_spend - release_amt,
      available_balance = available_balance + (release_amt - spend_portion),
      total_spent = total_spent + spend_portion,
      updated_at = now()
    WHERE user_id = r.created_by;
    INSERT INTO public.balance_transactions (user_id, type, amount, description, related_campaign_id)
    VALUES (r.created_by, 'campaign_spend', -(release_amt - spend_portion),
      'Backfill (B-04): unspent budget released for previously completed campaign "' || r.name || '"',
      r.id);
  END LOOP;
END $$;
