-- Fix-all Track B, B-18 (MEDIUM): scope admin_adjust_balance idempotency
-- keys per user.
--
-- The P0 migration created a UNIQUE index on idempotency_key ALONE, so a
-- repeat call with the same key returned the ORIGINAL result without
-- moving money — even for a different user or amount. Safety rested
-- entirely on caller discipline (fresh uuid per click). The index is now
-- (user_id, idempotency_key) and the RPC's replay lookup is scoped the
-- same way, so a key replay for another user is a fresh adjustment, not
-- a silent no-op returning someone else's receipt.
--
-- Safe to swap: the old index enforced global uniqueness, so no two rows
-- can share (user_id, idempotency_key) today — the new index cannot fail
-- on legacy duplicates. Callers are unchanged: AdminBalances still
-- generates a fresh uuid per manual adjustment and
-- `topup-approval:<txId>` per top-up approval.

DROP INDEX IF EXISTS public.balance_transactions_idempotency_key_uidx;

CREATE UNIQUE INDEX balance_transactions_idempotency_key_uidx
  ON public.balance_transactions (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Same RPC as 20261121010004, except the replay lookup is scoped per
-- user (see WHERE clause) and the header comment reflects the scoping.
CREATE OR REPLACE FUNCTION public.admin_adjust_balance(
  p_user_id uuid,
  p_amount numeric,
  p_kind text,
  p_note text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  b public.client_balances;
  prior_tx public.balance_transactions;
  new_available numeric;
  new_funded numeric;
  new_spent numeric;
  tx_id uuid;
BEGIN
  -- The admin UI calls this directly as the signed-in admin, so the admin
  -- check must live inside the function (it is SECURITY DEFINER and
  -- bypasses RLS). Service-role callers cannot use this RPC as written —
  -- auth.uid() is NULL for them — by design: admin actions go through a
  -- signed-in admin session.
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden: only admins can adjust client balances';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required';
  END IF;
  IF p_kind NOT IN ('credit', 'debit') THEN
    RAISE EXCEPTION 'kind must be credit or debit';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be a positive number';
  END IF;
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) = 0 THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;
  IF length(p_idempotency_key) > 128 THEN
    RAISE EXCEPTION 'idempotency_key is too long';
  END IF;

  -- Lock the balance row FIRST: concurrent adjustments for the same user
  -- serialise here, so the idempotency check below cannot race a duplicate.
  SELECT * INTO b FROM public.client_balances WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client balance not found for user';
  END IF;

  -- Idempotency (B-18): scoped per user. A repeat call with the same key
  -- FOR THE SAME USER returns the original result and moves no money
  -- again. The same key for a DIFFERENT user is a fresh adjustment.
  SELECT * INTO prior_tx
  FROM public.balance_transactions
  WHERE idempotency_key = p_idempotency_key AND user_id = p_user_id;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent_replay', true,
      'user_id', prior_tx.user_id,
      'kind', prior_tx.type,
      'amount', prior_tx.amount,
      'transaction_id', prior_tx.id,
      'available_balance', b.available_balance,
      'total_funded', b.total_funded,
      'total_spent', b.total_spent
    );
  END IF;

  IF p_kind = 'credit' THEN
    new_available := b.available_balance + p_amount;
    new_funded := b.total_funded + p_amount;
    new_spent := b.total_spent;
  ELSE
    -- Reject an over-debit. Do NOT clamp: the old client-side clamp set
    -- available to 0 while still adding the FULL amount to total_spent,
    -- breaking the available + spent = funded invariant (H-08).
    IF p_amount > b.available_balance THEN
      RAISE EXCEPTION 'Insufficient available balance for debit';
    END IF;
    new_available := b.available_balance - p_amount;
    new_funded := b.total_funded;
    new_spent := b.total_spent + p_amount;
  END IF;

  UPDATE public.client_balances
  SET available_balance = new_available,
      total_funded = new_funded,
      total_spent = new_spent
  WHERE user_id = p_user_id;

  INSERT INTO public.balance_transactions
    (user_id, type, amount, description, notes, idempotency_key)
  VALUES (
    p_user_id,
    p_kind,
    p_amount,
    CASE WHEN p_kind = 'credit' THEN 'Admin credit' ELSE 'Admin debit' END,
    p_note,
    p_idempotency_key
  )
  RETURNING id INTO tx_id;

  RETURN jsonb_build_object(
    'success', true,
    'idempotent_replay', false,
    'user_id', p_user_id,
    'kind', p_kind,
    'amount', p_amount,
    'transaction_id', tx_id,
    'available_balance', new_available,
    'total_funded', new_funded,
    'total_spent', new_spent
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_adjust_balance(uuid, numeric, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text, text, text) TO authenticated;
