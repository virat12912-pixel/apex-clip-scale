-- F-10: account deletion requests. "Delete account" in Settings used to
-- only show a toast and sign the user out — no request was ever created,
-- so nothing would ever happen. This table is the request: the client
-- inserts its own row (RLS: own user_id only), support/admins see all
-- pending requests and act on them, and every request is audit-logged.
-- Follows the codebase's pattern for user-initiated records (direct insert
-- with a restrictive RLS policy; no new edge function needed).
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  email text NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processed_by uuid REFERENCES auth.users (id),
  admin_notes text
);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

-- The requester can insert their own request and read their own requests.
CREATE POLICY "Users can insert their own deletion request"
  ON public.account_deletion_requests
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can read their own deletion requests"
  ON public.account_deletion_requests
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Admins (admin + platform_admin) can read and process all requests.
CREATE POLICY "Admins can read all deletion requests"
  ON public.account_deletion_requests
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'platform_admin'));

CREATE POLICY "Admins can update deletion requests"
  ON public.account_deletion_requests
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'platform_admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'platform_admin'));

CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_user
  ON public.account_deletion_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_status
  ON public.account_deletion_requests (status);
