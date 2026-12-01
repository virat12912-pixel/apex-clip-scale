-- Fix-all Track B, B-08 (HIGH): narrow the admin / client-manager
-- direct-write RLS policies so they cannot bypass the accounting RPCs.
--
-- What changes, and why each is safe:
-- * wallets "System can update wallets" (admin UPDATE): DROPPED. No
--   legitimate path writes wallets directly — the frontend only SELECTs
--   wallets, and every balance movement goes through the accounting RPCs
--   (service role, bypasses RLS). Admin reads keep working via the
--   "Admins can view all wallets" SELECT policy.
-- * payouts "Admins can manage payouts" (FOR ALL): replaced with an
--   admin SELECT-only policy. Payout rows are created/approved/paid/
--   rejected only by accounting_request_payout / accounting_process_payout
--   (service role). Admin UI reads (AdminPayouts, AdminUserDetail) keep
--   working; direct status/amount writes are now rejected by RLS.
-- * client_balances "Admins can manage balances" (FOR ALL): DROPPED.
--   Admin reads keep working via "Admins can view all balances"; writes
--   go through admin_adjust_balance (SECURITY DEFINER RPC).
-- * balance_transactions "Admins can manage transactions" (FOR ALL):
--   DROPPED. Admin reads keep working via "Admins can view all
--   transactions"; ledger rows are written only by admin_adjust_balance.
-- * submissions / final_submissions admin + client-manager UPDATE
--   policies: KEPT, because admins and client managers legitimately
--   write admin_notes directly from the UI (useUpdateSubmission /
--   useUpdateFinalSubmission), and Postgres RLS has no column list to
--   express "admin_notes only". The money-field narrowing for these two
--   tables is enforced one layer down by the guard_direct_money_write
--   trigger below (second layer; the guard_accounting_write trigger in
--   the pending accounting migration is the backstop, and both enforce
--   the same rule). The trigger blocks status / earnings / views / likes
--   / comments / submitted_views changes on submissions and status /
--   final_earnings / verified_views / client_payment_received changes on
--   final_submissions by any authenticated caller; service-role /
--   accounting-RPC callers (auth.uid() IS NULL or app.accounting_rpc
--   set) pass through. The one owner-driven status transition the
--   frontend performs directly — resubmission after rejection
--   (rejected -> submitted, earnings reset to 0, views cleared) — is
--   explicitly allowed so useResubmitFinalSubmission keeps working.

-- ---------------------------------------------------------------- wallets
DROP POLICY IF EXISTS "System can update wallets" ON public.wallets;

-- ---------------------------------------------------------------- payouts
DROP POLICY IF EXISTS "Admins can manage payouts" ON public.payouts;
CREATE POLICY "Admins can view all payouts"
  ON public.payouts
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- ------------------------------------------------------- client balances
DROP POLICY IF EXISTS "Admins can manage balances" ON public.client_balances;
DROP POLICY IF EXISTS "Admins can manage transactions" ON public.balance_transactions;

-- ------------------------------------------- money-field guard (triggers)
CREATE OR REPLACE FUNCTION public.guard_direct_money_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Service-role / accounting-RPC context: the accounting RPCs run as
  -- service_role (auth.uid() IS NULL) and set app.accounting_rpc='on'.
  IF current_setting('app.accounting_rpc', true) = 'on' OR auth.uid() IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Accounting rows must be deleted through the accounting RPCs';
  END IF;

  IF TG_TABLE_NAME = 'submissions' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
      OR NEW.earnings IS DISTINCT FROM OLD.earnings
      OR NEW.views IS DISTINCT FROM OLD.views
      OR NEW.likes IS DISTINCT FROM OLD.likes
      OR NEW.comments IS DISTINCT FROM OLD.comments
      OR NEW.submitted_views IS DISTINCT FROM OLD.submitted_views THEN
      RAISE EXCEPTION 'Submission money fields must change through the accounting RPCs';
    END IF;
  ELSIF TG_TABLE_NAME = 'final_submissions' THEN
    -- Resubmission after rejection (useResubmitFinalSubmission):
    -- rejected -> submitted with earnings reset to 0 and views cleared.
    -- That is the one owner-driven status transition the frontend
    -- performs directly; allow it and nothing else money-related.
    IF OLD.status = 'rejected' AND NEW.status = 'submitted'
      AND coalesce(NEW.final_earnings, 0) = 0 AND NEW.verified_views IS NULL THEN
      RETURN NEW;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
      OR NEW.final_earnings IS DISTINCT FROM OLD.final_earnings
      OR NEW.verified_views IS DISTINCT FROM OLD.verified_views
      OR NEW.client_payment_received IS DISTINCT FROM OLD.client_payment_received THEN
      RAISE EXCEPTION 'Final submission money fields must change through the accounting RPCs';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_direct_money_write ON public.submissions;
CREATE TRIGGER guard_direct_money_write
  BEFORE UPDATE OR DELETE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_direct_money_write();

DROP TRIGGER IF EXISTS guard_direct_money_write ON public.final_submissions;
CREATE TRIGGER guard_direct_money_write
  BEFORE UPDATE ON public.final_submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_direct_money_write();
