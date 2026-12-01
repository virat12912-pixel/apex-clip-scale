-- Fix-all Track B, B-27 (LOW): negative/zero top-up requests can be
-- inserted directly (harmless today — approval rejects them via
-- admin_adjust_balance — but a pending negative request is a trap for
-- the next admin who approves it). Reject at the DB layer.
--
-- NOT VALID on purpose: legacy rows are untouched until they are
-- cleaned up and VALIDATE CONSTRAINT runs (same pattern as the P0
-- money CHECKs in 20261121010005). New inserts/updates are enforced
-- immediately despite NOT VALID.
ALTER TABLE public.balance_transactions
  ADD CONSTRAINT balance_transactions_topup_amount_positive
  CHECK (type <> 'topup_request' OR amount > 0) NOT VALID;
