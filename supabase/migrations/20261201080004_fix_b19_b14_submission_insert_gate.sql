-- Fix-all Track B, B-19 (MEDIUM) + B-14 RLS layer (MEDIUM): close the
-- direct-insert paths that the frontend-only gates never covered.
--
-- B-19: the submissions INSERT policy constrained only the zeroed-pending
-- row shape, not the campaign's state — a direct insert for a paused /
-- completed / exhausted campaign succeeded as a zeroed pending row that
-- process-submission then 409s forever. The policy now also requires the
-- campaign to be active with budget remaining (same gate the
-- useCreateSubmission hook enforces client-side, H-12). 'private'
-- campaigns are excluded, matching process-submission, which only
-- processes clips for active campaigns.
--
-- B-14 (RLS layer): bans were enforced only in edge functions, so a
-- banned user could still insert submissions / final submissions /
-- campaigns directly. The campaigns INSERT policy is gone entirely
-- (B-03 migration), and the submissions + final_submissions INSERT
-- policies now refuse banned callers. Reads are deliberately NOT
-- restricted: a banned user can still read what their role allows; the
-- ban blocks money actions, not visibility. (Full RLS ban enforcement
-- across every write path is a bigger change; this covers the two
-- money-adjacent insert paths.)

DROP POLICY IF EXISTS "Authenticated users can submit clips" ON public.submissions;
CREATE POLICY "Authenticated users can submit clips"
  ON public.submissions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    creator_id = auth.uid()
    AND status = 'pending'::public.submission_status
    AND views = 0
    AND earnings = 0
    AND likes = 0
    AND comments = 0
    AND submitted_views = 0
    AND EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = campaign_id
        AND c.status = 'active'
        AND c.total_budget > c.spent_budget
    )
    AND NOT coalesce(
      (SELECT is_banned FROM public.profiles WHERE id = auth.uid()),
      false
    )
  );

DROP POLICY IF EXISTS "Users can insert own final submission" ON public.final_submissions;
CREATE POLICY "Users can insert own final submission"
  ON public.final_submissions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'submitted'::public.final_submission_status
    AND final_earnings = 0
    AND verified_views IS NULL
    AND client_payment_received = false
    AND NOT coalesce(
      (SELECT is_banned FROM public.profiles WHERE id = auth.uid()),
      false
    )
  );
