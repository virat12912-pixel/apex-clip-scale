-- Enterprise QA audit fixes — SQL/RLS/database batch (2026-12-03).
-- Source findings: enterprise-qa/J-BUG-REGISTER.md (FIN-02, H-DB-01..07,
-- V-SEC-1) and enterprise-qa/H-DATABASE-BACKEND.md.
-- Applies on top of supabase/pending-migrations/20261108020000_atomic_accounting.sql
-- and 20261203110000_qa_backend_sql_fixes.sql; the accounting RPCs below
-- are CREATE OR REPLACE redefinitions whose bodies in those two files were
-- updated to match this file.
-- Idempotent: every statement is CREATE OR REPLACE / DROP IF EXISTS, or a
-- pinned-ID data backfill. Apply live via the Management API SQL endpoint;
-- verify in pg_proc / pg_trigger / pg_policies afterwards.
--
-- DO NOT CHANGE (per task): F18 leaderboard ranking; the required_links
-- fail-open-on-scraper-timeout behaviour; F2/F4 (need Ramon's action).
--
-- H-DB-07 (migration history): the live DB was built by applying migration
-- files directly, not via `supabase db push`, so there is no
-- supabase_migrations history to reconstruct — no baseline row is recorded
-- here (fabricating one would assert an application order that was never
-- recorded). config.toml project_id is fixed separately (old project
-- htkcortbngtlkjkmgbca -> live ycvgjzbfsatzymqxbdpr).
--
-- V-SEC-1 (SVG stored-XSS via the avatars bucket): fixed OUTSIDE this file
-- via the Storage API — the avatars bucket's allowed_mime_types is set to
-- image/jpeg, image/png, image/webp, image/gif (no image/svg+xml, no
-- text/html), enforced server-side by Storage on upload. No SQL can do
-- that; see the verification report.
-- =====================================================================
-- FIN-02 (HIGH): a paid global payout permanently blocked all future
-- final reviews and clip reversals for that user. The guards matched ANY
-- paid payout with campaign_id IS NULL regardless of campaign. The three
-- guards below are now scoped to what the payout actually settled; the
-- messages are unchanged (they are on the edge-function SAFE_RPC_MESSAGES
-- allowlist).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.accounting_review_final(p_final uuid,p_action text,p_views bigint DEFAULT NULL,p_notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE f public.final_submissions; c public.campaigns; w public.wallets; baseline numeric; earned numeric:=0; delta numeric:=0;
 raw_earned numeric:=0;
BEGIN
 -- B-15: accept admin OR platform_admin, consistent with the other admin
 -- paths (admin-change-role, admin-update-user, refresh-views,
 -- update-all-views) and the accounting-handler pre-check.
 IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'platform_admin')) THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO f FROM public.final_submissions WHERE id=p_final;
 IF NOT FOUND THEN RAISE EXCEPTION 'Final submission not found'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=f.campaign_id FOR UPDATE;
 SELECT * INTO w FROM public.wallets WHERE user_id=f.user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
 SELECT * INTO f FROM public.final_submissions WHERE id=p_final FOR UPDATE;
 IF f.status NOT IN ('submitted','under_review') THEN RAISE EXCEPTION 'Analytics already reviewed'; END IF;
 IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=f.user_id AND campaign_id=f.campaign_id) THEN RAISE EXCEPTION 'Creator disqualified from this campaign'; END IF;
 -- FIN-02: scope the payout guard to THIS campaign. A global payout
 -- (campaign_id IS NULL) never settles a specific final submission: the
 -- final under review is submitted/under_review, so it never contributed
 -- to any payout's eligibility (only approved finals do), and a paid
 -- global payout leaves finals 'approved' while future global eligibility
 -- subtracts paid globals. The old (campaign_id = f.campaign_id OR
 -- campaign_id IS NULL) leg meant one paid global payout permanently
 -- blocked every future final review for the user. The wallet delta check
 -- below still guards the arithmetic.
 IF EXISTS(SELECT 1 FROM public.payouts WHERE user_id=f.user_id AND status IN ('pending','approved','paid') AND campaign_id=f.campaign_id) THEN RAISE EXCEPTION 'Cannot reconcile analytics while payout is processing or paid'; END IF;
 SELECT coalesce(sum(earnings),0) INTO baseline FROM public.submissions WHERE creator_id=f.user_id AND campaign_id=f.campaign_id AND status IN ('approved','paid');
 IF p_action='approve' THEN
  IF p_views IS NULL OR p_views<=0 THEN RAISE EXCEPTION 'Verified views must be positive'; END IF;
  -- B-BE-01: the payout is verified against the demographics screenshot,
  -- so a final without the required screenshots can never be approved.
  IF f.demographics_screenshot IS NULL OR f.account_analytics_screenshot IS NULL THEN
   RAISE EXCEPTION 'Final submission is missing required verification screenshots';
  END IF;
  -- DECISION (H-14): verified views can only LOWER earnings, never raise them
  -- above the approval-time baseline. The baseline is the sum of this
  -- creator's approved/paid clip earnings in this campaign, already capped
  -- at approval time by max_earnings_per_post and by the remaining campaign
  -- budget, and already credited to the wallet. Verified views above the
  -- baseline are therefore DISCARDED, not banked or credited: the upside is
  -- intentionally not paid out, and the caller can see this happened via
  -- capped_to_baseline=true in the returned JSON (earnings < baseline alone
  -- cannot distinguish a genuine shortfall from the cap). Keep this cap;
  -- paying above the baseline would need a fresh budget check.
  raw_earned:=round((p_views::numeric/c.rate_unit)*c.rate_value,2);
  earned:=least(baseline,raw_earned);
 ELSIF p_action<>'reject' THEN RAISE EXCEPTION 'Invalid action'; END IF;
 -- Reject releases the baseline (H-14): earned stays 0, so delta nets the
 -- baseline out of the wallet. Previously delta was 0 on reject and the
 -- approved baseline stayed stranded in pending_balance while the final
 -- record said $0 (and request-payout, which requires an approved final,
 -- could never release it).
 delta:=earned-baseline;
 IF w.pending_balance+delta<0 THEN RAISE EXCEPTION 'Insufficient available funds for analytics reconciliation'; END IF;
 PERFORM set_config('app.accounting_rpc','on',true);
 UPDATE public.wallets SET pending_balance=pending_balance+delta WHERE id=w.id;
 INSERT INTO public.final_submission_reviews(final_submission_id,reviewer_id,action,previous_verified_views,new_verified_views,previous_earnings,new_earnings,notes)
 VALUES(f.id,auth.uid(),CASE p_action WHEN 'approve' THEN 'approved' ELSE 'rejected' END,f.verified_views,p_views,f.final_earnings,earned,p_notes);
 UPDATE public.final_submissions SET status=CASE p_action WHEN 'approve' THEN 'approved'::public.final_submission_status ELSE 'rejected'::public.final_submission_status END,
 verified_views=CASE WHEN p_action='approve' THEN p_views ELSE verified_views END,final_earnings=earned,admin_notes=p_notes,reviewed_at=now(),approved_at=CASE WHEN p_action='approve' THEN now() ELSE NULL END WHERE id=f.id;
 -- Keep campaigns.spent_budget in the same transaction (H-14, reconciled
 -- B-05): the final row is updated FIRST, then spend is recomputed through
 -- the shared campaign_accepted_spend helper, so the reviewed figure
 -- (earned, or 0 on reject) replaces this creator's baseline contribution
 -- and later accounting_clip calls keep it instead of restoring the
 -- pre-review clip sum.
 UPDATE public.campaigns SET spent_budget=public.campaign_accepted_spend(c.id) WHERE id=c.id;
 -- A2: audit trail for final review (who approved / rejected which
 -- creator's final analytics, for how much against which baseline).
 INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
 VALUES(auth.uid(), 'review_final_' || p_action, 'final_submission', f.id,
  jsonb_strip_nulls(jsonb_build_object(
   'user_id', f.user_id, 'campaign_id', f.campaign_id,
   'verified_views', p_views, 'earnings', earned, 'baseline', baseline,
   'notes', p_notes)));
 -- B-BE-05: a final review notifies the creator (previously only the admin
 -- UI sent one, best-effort from the browser; API reviews notified nobody).
 INSERT INTO public.notifications(user_id,type,title,message,related_id)
 VALUES(f.user_id,
  CASE p_action WHEN 'approve' THEN 'final_submission_approved' ELSE 'final_submission_rejected' END,
  CASE p_action WHEN 'approve' THEN 'Final Analytics Approved' ELSE 'Final Analytics Rejected' END,
  CASE p_action WHEN 'approve' THEN 'Your final analytics for '||c.name||' were approved for $'||earned||'.'
  ELSE 'Your final analytics for '||c.name||' were rejected.'||coalesce(' Reason: '||p_notes,'') END,
  f.id);
 RETURN jsonb_build_object('success',true,'earnings',earned,'baseline',baseline,'capped_to_baseline',raw_earned>baseline);
END $$;
REVOKE ALL ON FUNCTION public.accounting_review_final(uuid,text,bigint,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.accounting_review_final(uuid,text,bigint,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.accounting_clip(p_actor uuid, p_submission uuid, p_action text,
 p_views bigint DEFAULT NULL, p_reason text DEFAULT NULL, p_likes bigint DEFAULT NULL, p_comments bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.submissions; c public.campaigns; w public.wallets; f public.final_submissions;
 delta numeric := 0; earned numeric; spent numeric; creator_campaign_sum numeric; resulting numeric;
BEGIN
 SELECT * INTO s FROM public.submissions WHERE id=p_submission;
 IF NOT FOUND THEN RAISE EXCEPTION 'Submission not found'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=s.campaign_id FOR UPDATE;
 SELECT * INTO w FROM public.wallets WHERE user_id=s.creator_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Creator wallet not found'; END IF;
 SELECT * INTO s FROM public.submissions WHERE id=p_submission FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Submission not found'; END IF;
 IF p_action NOT IN ('approve','reject','delete','refresh','threshold') THEN RAISE EXCEPTION 'Invalid action'; END IF;
 IF p_action='delete' THEN
  IF p_actor<>s.creator_id AND NOT public.has_role(p_actor,'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 ELSIF NOT public.accounting_reviewer(p_actor,c.id) AND NOT (p_actor IS NULL AND p_action IN ('refresh','threshold')) THEN
  RAISE EXCEPTION 'Forbidden';
 END IF;
 SELECT * INTO f FROM public.final_submissions WHERE user_id=s.creator_id AND campaign_id=c.id FOR UPDATE;
 -- H-DB-03: a banned creator's pending clips can no longer be approved
 -- and wallet-credited. Reject/delete still work (cleanup must stay
 -- possible); the ban is checked here and in the submit gate, so a banned
 -- creator cannot get new earnings into the wallet.
 IF p_action='approve' AND EXISTS(SELECT 1 FROM public.profiles WHERE id=s.creator_id AND is_banned) THEN
  RAISE EXCEPTION 'Creator account is banned';
 END IF;
 -- Accepted-only spend (B-05): read through the shared helper so a final
 -- review that lowered earnings is honoured here too.
 SELECT public.campaign_accepted_spend(c.id) INTO spent;
 PERFORM set_config('app.accounting_rpc','on',true);
 IF p_action='approve' THEN
  IF s.status<>'pending' THEN
   -- E7: surface the budget reason when the clip was auto-rejected by a
   -- budget-exhausted completion instead of the generic status message.
   IF s.status='rejected' AND coalesce(s.auto_rejected,false) AND c.status='completed' AND spent>=c.total_budget THEN
    RAISE EXCEPTION 'Campaign budget is exhausted';
   END IF;
   RAISE EXCEPTION 'Only pending clips can be approved';
  END IF;
  IF c.status NOT IN ('active','private') OR (c.end_date IS NOT NULL AND c.end_date<=now()) THEN
   -- E7: same reason when a still-pending clip sits in a campaign whose
   -- accepted spend has already reached the budget.
   IF spent>=c.total_budget THEN RAISE EXCEPTION 'Campaign budget is exhausted'; END IF;
   RAISE EXCEPTION 'Campaign is closed or paused; pending clips cannot be approved';
  END IF;
  -- Rule enforcement (server-side): the clip's platform must be one the
  -- campaign accepts. The submit gate (process-submission) enforces this
  -- too; the approve path re-checks it so a clip processed before the
  -- rule was set cannot be approved into a disallowed platform.
  IF coalesce(array_length(c.platforms, 1), 0) > 0 AND NOT (s.platform = ANY(c.platforms)) THEN
   RAISE EXCEPTION 'This campaign does not accept clips from this platform'; END IF;
  IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=s.creator_id AND campaign_id=c.id)
   OR f.status IN ('approved','paid') THEN RAISE EXCEPTION 'Campaign earnings are finalized or creator is disqualified'; END IF;
  IF p_views IS NULL OR p_views<=0 OR c.rate_unit<=0 THEN RAISE EXCEPTION 'Verified views must be positive'; END IF;
  IF spent>=c.total_budget THEN RAISE EXCEPTION 'Campaign budget is exhausted'; END IF;
  -- F17: per-clip min_views (server-side). A clip earns only if its
  -- verified views >= the campaign's min_views; below the threshold it is
  -- approved with $0 earnings. Once qualified, ALL views count. The submit
  -- path checks this client-side, but the admin approve path must enforce
  -- it too so a below-threshold approval cannot credit earnings.
  IF p_views < coalesce(c.min_views, 0) THEN earned := 0;
  ELSE earned := round((p_views::numeric/c.rate_unit)*c.rate_value,2); END IF;
  IF c.max_earnings_per_post IS NOT NULL THEN earned:=least(earned,c.max_earnings_per_post); END IF;
  earned:=least(earned,c.total_budget-spent);
  delta:=earned;
  UPDATE public.submissions SET status='approved',views=p_views,earnings=earned WHERE id=s.id;
 ELSIF p_action IN ('reject','delete','threshold') THEN
  IF s.status='paid' THEN RAISE EXCEPTION 'Paid clips cannot be reversed'; END IF;
  IF p_action='reject' AND s.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'Clip already reviewed'; END IF;
  IF p_action='threshold' AND (s.status<>'approved' OR s.views>=coalesce(c.min_payout_views,1000)
   OR NOT (c.status='completed' OR c.end_date<=now())) THEN RETURN jsonb_build_object('success',true,'reversed_earnings',0); END IF;
  IF s.status='approved' THEN
   -- FIN-02: scope the payout guard. A global payout only blocks a
   -- reversal when it actually settled (or is settling) THIS campaign's
   -- earnings: (a) a payout for this campaign in any live status; (b) a
   -- global payout still pending/approved, requested after this
   -- campaign's final was approved (the final's earnings are inside the
   -- payout's eligibility basis); (c) a paid global payout requested
   -- after this campaign's final was approved (that payout consumed the
   -- final's earnings; a global payout requested before the approval
   -- cannot have included it). A paid global payout for other campaigns'
   -- earnings no longer blocks reversals here.
   IF EXISTS(SELECT 1 FROM public.payouts WHERE user_id=s.creator_id AND status IN ('pending','approved','paid') AND campaign_id=c.id)
    OR (f.status='approved' AND f.approved_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.payouts WHERE user_id=s.creator_id AND campaign_id IS NULL AND status IN ('pending','approved') AND created_at >= f.approved_at))
    OR (f.status='approved' AND f.approved_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.payouts WHERE user_id=s.creator_id AND campaign_id IS NULL AND status='paid' AND created_at >= f.approved_at))
   THEN RAISE EXCEPTION 'Cannot reverse clips with a processing or paid payout'; END IF;
   -- INVARIANT (H-16): the amount actually in the wallet for this clip.
   -- Approval credited exactly s.earnings to the wallet. If a final review
   -- ran afterwards, the wallet was re-based from this creator's campaign
   -- clip sum (the baseline) to f.final_earnings, so the wallet now holds
   -- final_earnings for the whole creator+campaign, not s.earnings.
   -- Reversing this clip invalidates the final (back to under_review, $0),
   -- so the wallet must end up holding only the creator's REMAINING
   -- approved clips in this campaign (creator_campaign_sum - s.earnings).
   -- delta is therefore (target wallet amount) - (current wallet amount
   -- for this creator+campaign). When no final was approved the target is
   -- 0 for this clip and delta is simply -s.earnings.
   delta:=-s.earnings;
   IF f.status='approved' THEN
    SELECT coalesce(sum(earnings),0) INTO creator_campaign_sum FROM public.submissions WHERE campaign_id=c.id AND creator_id=s.creator_id AND status IN ('approved','paid');
    delta:=(creator_campaign_sum-s.earnings)-coalesce(f.final_earnings,0);
    UPDATE public.final_submissions SET status='under_review', final_earnings=0, approved_at=NULL WHERE id=f.id;
   END IF;
  END IF;
  IF p_action='delete' THEN DELETE FROM public.submissions WHERE id=s.id;
  ELSE UPDATE public.submissions SET status=CASE WHEN p_action='reject' THEN 'rejected'::public.submission_status ELSE status END,
   earnings=0,rejection_reason=p_reason WHERE id=s.id; END IF;
 ELSIF p_action='refresh' THEN
  IF p_views IS NULL OR p_views<0 OR coalesce(p_likes,0)<0 OR coalesce(p_comments,0)<0 THEN RAISE EXCEPTION 'Invalid metrics'; END IF;
  earned:=s.earnings;
  IF s.status='pending' THEN
   IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=s.creator_id AND campaign_id=c.id) THEN RAISE EXCEPTION 'Creator disqualified'; END IF;
   -- F17: same min_views gate on refresh of a pending clip — below the
   -- threshold the pending estimate stays $0.
   IF p_views < coalesce(c.min_views, 0) THEN earned:=0;
   ELSE earned:=round((p_views::numeric/c.rate_unit)*c.rate_value,2); END IF;
   IF c.max_earnings_per_post IS NOT NULL THEN earned:=least(earned,c.max_earnings_per_post); END IF;
  ELSIF s.status='approved' AND c.status='active' AND (c.end_date IS NULL OR c.end_date>now()) AND
   coalesce(f.status::text,'') NOT IN ('approved','paid') AND NOT EXISTS(SELECT 1 FROM public.payouts WHERE user_id=s.creator_id AND status IN ('pending','approved','paid') AND (campaign_id=c.id OR campaign_id IS NULL)) THEN
   -- F17: an approved clip only accrues more earnings while its effective
   -- views stay at/above min_views. (A clip approved above threshold can
   -- only grow via greatest(), so this is a safety net for clips approved
   -- before the gate existed.)
   IF greatest(p_views,s.views) < coalesce(c.min_views, 0) THEN earned:=s.earnings;
   ELSE earned:=round((greatest(p_views,s.views)::numeric/c.rate_unit)*c.rate_value,2); END IF;
   IF c.max_earnings_per_post IS NOT NULL THEN earned:=least(earned,c.max_earnings_per_post); END IF;
   delta:=least(greatest(0,earned-s.earnings),greatest(0,c.total_budget-spent)); earned:=s.earnings+delta;
  END IF;
  UPDATE public.submissions SET views=p_views,likes=coalesce(p_likes,likes),comments=coalesce(p_comments,comments),earnings=earned WHERE id=s.id;
 END IF;
 IF w.pending_balance+delta<0 THEN RAISE EXCEPTION 'Insufficient available wallet funds to reverse; reconcile this campaign first'; END IF;
 UPDATE public.wallets SET pending_balance=pending_balance+delta WHERE id=w.id;
 -- Accepted-only spend (B-05): recompute through the shared helper, so a
 -- reviewed final keeps its reviewed figure instead of being restored to
 -- the raw clip sum by the next clip action.
 SELECT public.campaign_accepted_spend(c.id) INTO resulting;
 UPDATE public.campaigns SET spent_budget=resulting,
 status=CASE WHEN resulting>=total_budget THEN 'completed'::public.campaign_status ELSE status END WHERE id=c.id;
 -- A2: audit trail for admin money actions. Approve/reject are admin-only
 -- (accounting_reviewer); delete is logged only when the actor is an admin
 -- (a creator deleting their own clip is not an admin action). Refresh and
 -- threshold are system actions and are not logged here.
 IF p_action IN ('approve','reject') OR (p_action='delete' AND public.has_role(p_actor,'admin')) THEN
  INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
  VALUES(p_actor, p_action || '_submission', 'submission', s.id,
   jsonb_strip_nulls(jsonb_build_object(
    'campaign_id', c.id, 'creator_id', s.creator_id,
    'views', p_views, 'earnings', earned, 'earnings_before', s.earnings,
    'status_before', s.status, 'reason', p_reason)));
 END IF;
 -- B-BE-05: clip approve / reject notify the creator (previously silent).
 IF p_action='approve' THEN
  INSERT INTO public.notifications(user_id,type,title,message,related_id)
  VALUES(s.creator_id,'submission_approved','Clip Approved','Your clip in '||c.name||' was approved for $'||coalesce(earned,0)||'.',s.id);
 ELSIF p_action='reject' THEN
  INSERT INTO public.notifications(user_id,type,title,message,related_id)
  VALUES(s.creator_id,'submission_rejected','Clip Rejected','Your clip in '||c.name||' was rejected.'||coalesce(' Reason: '||p_reason,''),s.id);
 END IF;
 RETURN jsonb_build_object('success',true,'submission_id',s.id,'earnings',coalesce(earned,0),'verified_views',p_views,
 'reversed_earnings',CASE WHEN s.status='approved' AND p_action IN ('reject','delete','threshold') THEN s.earnings ELSE 0 END);
END $$;
REVOKE ALL ON FUNCTION public.accounting_clip(uuid,uuid,text,bigint,text,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_clip(uuid,uuid,text,bigint,text,bigint,bigint) TO service_role;
CREATE OR REPLACE FUNCTION public.accounting_request_payout(p_user uuid,p_amount numeric,p_method text,p_destination text,
 p_campaign uuid DEFAULT NULL,p_discord text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE w public.wallets; f public.final_submissions; p public.payouts; c public.campaigns; amount numeric; eligible numeric;
BEGIN
 IF p_campaign IS NOT NULL THEN SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE; END IF;
 SELECT * INTO w FROM public.wallets WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
 -- B-BE-11: 'rejected' no longer blocks a new request (see header). 'paid'
 -- still blocks a second campaign payout for the same campaign.
 IF EXISTS(SELECT 1 FROM public.payouts WHERE user_id=p_user AND
 ((campaign_id IS NOT DISTINCT FROM p_campaign AND (status IN ('pending','approved') OR (p_campaign IS NOT NULL AND status = 'paid')))
 OR (status IN ('pending','approved') AND (p_campaign IS NULL OR campaign_id IS NULL)))) THEN
 RAISE EXCEPTION 'A payout already exists for this campaign or overlaps an active global request'; END IF;
 IF p_method NOT IN ('paypal','usdc_solana') OR p_destination IS NULL OR length(p_destination)>255 OR
 (p_method='paypal' AND p_destination !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') OR
 (p_method='usdc_solana' AND p_destination !~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') THEN RAISE EXCEPTION 'Invalid payout destination'; END IF;
 IF p_campaign IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=p_user AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'You are disqualified from this campaign'; END IF;
  SELECT * INTO f FROM public.final_submissions WHERE user_id=p_user AND campaign_id=p_campaign FOR UPDATE;
  IF NOT FOUND OR f.status<>'approved' THEN RAISE EXCEPTION 'Final analytics approval required before payout'; END IF;
  -- Rule enforcement (server-side): the member's total approved views in
  -- this campaign (the admin-verified figure on the approved final) must
  -- reach the campaign's min_payout_views before a campaign payout
  -- unlocks. The UI hides the Request Payout button below the threshold,
  -- but the RPC must enforce it so a direct call cannot bypass it.
  IF coalesce(f.verified_views, 0) < coalesce(c.min_payout_views, 0) THEN
   RAISE EXCEPTION 'Total approved views are below the campaign minimum for payout'; END IF;
  -- E1: the payout amount is the amount REQUESTED (was: f.final_earnings,
  -- so a $0.01 request locked the whole final and partial payouts were
  -- impossible). The requested amount is capped by the approved campaign
  -- earnings: asking for more than the approved final is an over-balance
  -- request. The $10 minimum and the wallet-balance checks below still
  -- apply to the requested amount.
  amount:=round(p_amount,2);
  IF amount>coalesce(f.final_earnings,0) THEN RAISE EXCEPTION 'Insufficient available balance'; END IF;
  -- FIN-02: a paid global payout only blocks a campaign payout when it
  -- may have settled THIS campaign's final — i.e. the final was approved
  -- at or before the global payout was requested (its earnings were
  -- inside the global payout's eligibility basis). A final approved after
  -- the global payout was requested cannot have been settled by it, so a
  -- campaign payout for it is allowed. (approved_at NULL is treated
  -- conservatively as possibly settled.) Without this scoping, one paid
  -- global payout permanently blocked every future campaign payout.
  IF EXISTS(SELECT 1 FROM public.payouts WHERE user_id=p_user AND campaign_id IS NULL AND status='paid'
   AND (f.approved_at IS NULL OR created_at >= f.approved_at)) THEN
   RAISE EXCEPTION 'Previous global payout needs campaign reconciliation before requesting a campaign payout'; END IF;
 ELSE
  amount:=round(p_amount,2);
  SELECT coalesce(sum(final_earnings),0) INTO eligible FROM public.final_submissions fs WHERE user_id=p_user AND status='approved'
   -- H-17: 'rejected' is deliberately NOT in this exclusion list. A rejected
   -- campaign payout must not permanently remove the campaign from global
   -- eligibility; only payouts still pending/approved/paid block it.
   AND NOT EXISTS(SELECT 1 FROM public.payouts WHERE user_id=p_user AND campaign_id=fs.campaign_id AND status IN ('pending','approved','paid'));
  -- H-17: COALESCE-guard the outer subtraction. sum(amount) over zero paid
  -- global payouts is NULL, and eligible - NULL would be NULL, silently
  -- skipping the eligibility check below (amount > eligible would be NULL,
  -- not true). With the guard, no paid global payouts means eligible is
  -- unchanged.
  -- QA-SQL FIX (2026-12-03): the unqualified sum(amount) was ambiguous —
  -- `amount` is both a PL/pgSQL variable and a payouts column — so EVERY
  -- global payout request died with 42702 (surfaced as the generic
  -- "Accounting operation failed"). The global path had never been
  -- live-tested, so this latent bug was never caught. Qualify the column.
  SELECT coalesce(eligible,0)-coalesce(sum(pay.amount),0) INTO eligible FROM public.payouts pay WHERE pay.user_id=p_user AND pay.campaign_id IS NULL AND pay.status='paid';
  IF amount>eligible THEN RAISE EXCEPTION 'Insufficient approved analytics earnings for global payout'; END IF;
 END IF;
 IF amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity') OR amount<10 THEN RAISE EXCEPTION 'Minimum payout is $10'; END IF;
 IF w.pending_balance<amount THEN RAISE EXCEPTION 'Insufficient available balance'; END IF;
 PERFORM set_config('app.accounting_rpc','on',true);
 UPDATE public.wallets SET pending_balance=pending_balance-amount,locked_earnings=locked_earnings+amount WHERE id=w.id;
 INSERT INTO public.payouts(user_id,amount,payout_method,payout_email,campaign_id,discord_username,status,reserved_amount)
 VALUES(p_user,amount,p_method,p_destination,p_campaign,nullif(left(trim(p_discord),64),''),'pending',amount) RETURNING * INTO p;
 -- B-BE-05: a payout request notifies the requester (previously silent).
 INSERT INTO public.notifications(user_id,type,title,message,related_id)
 VALUES(p_user,'payout_requested','Payout Requested','Your payout request of $'||amount||' has been submitted and is pending review.',p.id);
 RETURN jsonb_build_object('success',true,'payout',to_jsonb(p));
END $$;
REVOKE ALL ON FUNCTION public.accounting_request_payout(uuid,numeric,text,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_request_payout(uuid,numeric,text,text,uuid,text) TO service_role;
-- =====================================================================
-- H-DB-01 (MEDIUM): service_role could directly mutate a pending
-- submission's views/earnings via PostgREST (guard_accounting_write
-- passed pending-row metric changes; guard_direct_money_write explicitly
-- allowed writes when auth.uid() IS NULL). Both guards now reject direct
-- metric changes on pending rows. The ONE legitimate direct write is
-- process-submission's pristine transition (zeroed pending row -> fetched
-- metrics, submitted_views = views, freshly set assertion hash) — it is
-- carved out by shape in both guards because process-submission writes
-- via PostgREST, not via an RPC (moving that write into an RPC is the
-- follow-up; the edge function is owned by another agent). Residual: a
-- service_role holder can still forge the pristine-transition shape; it
-- can no longer edit metrics on any already-processed row.
-- NOTE for direct-SQL maintenance: raw SQL sessions have auth.uid() NULL,
-- so metric fixes on submissions/final_submissions must set
-- app.accounting_rpc='on' first (same mechanism the RPCs use).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.guard_accounting_write() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF current_setting('app.accounting_rpc',true)='on' THEN
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='wallets' THEN
  IF (NEW.pending_balance,NEW.locked_earnings,NEW.paid_balance) IS DISTINCT FROM (OLD.pending_balance,OLD.locked_earnings,OLD.paid_balance) THEN RAISE EXCEPTION 'Wallet accounting must use transactional RPC'; END IF;
 ELSIF TG_TABLE_NAME='payouts' THEN RAISE EXCEPTION 'Payout accounting must use transactional RPC';
 ELSIF TG_TABLE_NAME='submissions' THEN
  IF TG_OP='DELETE' OR NEW.status IS DISTINCT FROM OLD.status OR
   (OLD.status IN ('approved','paid') AND NEW.earnings IS DISTINCT FROM OLD.earnings) THEN RAISE EXCEPTION 'Clip accounting must use transactional RPC'; END IF;
  -- H-DB-01: metric changes on a pending row are accounting writes too.
  -- The one legitimate direct write is process-submission's pristine
  -- transition (a zeroed pending row -> fetched metrics, with
  -- submitted_views = views and a freshly set assertion hash). Anything
  -- else must go through the accounting RPCs (app.accounting_rpc flag).
  IF (NEW.views IS DISTINCT FROM OLD.views OR NEW.earnings IS DISTINCT FROM OLD.earnings
   OR NEW.likes IS DISTINCT FROM OLD.likes OR NEW.comments IS DISTINCT FROM OLD.comments
   OR NEW.submitted_views IS DISTINCT FROM OLD.submitted_views)
   AND NOT (OLD.status='pending' AND OLD.views=0 AND OLD.earnings=0 AND OLD.submitted_views=0
    AND NEW.status='pending' AND NEW.submitted_views=NEW.views
    AND NEW.processed_assertion_hash IS NOT NULL
    AND NEW.processed_assertion_hash IS DISTINCT FROM OLD.processed_assertion_hash)
  THEN RAISE EXCEPTION 'Clip accounting must use transactional RPC'; END IF;
 ELSIF TG_TABLE_NAME='campaigns' THEN
  IF NEW.spent_budget IS DISTINCT FROM OLD.spent_budget THEN RAISE EXCEPTION 'Campaign spending must use transactional RPC'; END IF;
  IF OLD.status='completed' AND NEW.status<>'completed' AND NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Only an admin may manually reopen a campaign'; END IF;
 ELSIF TG_TABLE_NAME='final_submissions' THEN
  IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=NEW.user_id AND campaign_id=NEW.campaign_id) THEN RAISE EXCEPTION 'Creator disqualified from this campaign'; END IF;
  IF NEW.status IN ('approved','paid') OR OLD.status IN ('approved','paid') OR NEW.final_earnings IS DISTINCT FROM OLD.final_earnings AND NEW.final_earnings<>0 THEN RAISE EXCEPTION 'Final analytics accounting must use transactional RPC'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.guard_direct_money_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- H-DB-01: the old `auth.uid() IS NULL` escape let ANY service_role
  -- caller rewrite pending-row metrics without the accounting flag (the
  -- accounting RPCs set the flag themselves, so they never needed the
  -- escape). service_role now passes only for process-submission's
  -- pristine transition on submissions (zeroed pending row -> fetched
  -- metrics with submitted_views = views and a freshly set assertion
  -- hash — see guard_accounting_write for the shape); every other
  -- service_role money write needs the flag. NOTE for direct-SQL
  -- maintenance: raw SQL sessions have auth.uid() NULL, so metric
  -- fixes on submissions/final_submissions must set
  -- app.accounting_rpc='on' first (same mechanism the RPCs use).
  IF current_setting('app.accounting_rpc', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF auth.uid() IS NULL AND TG_TABLE_NAME = 'submissions' AND TG_OP = 'UPDATE'
    AND OLD.status = 'pending' AND OLD.views = 0 AND OLD.earnings = 0 AND OLD.submitted_views = 0
    AND NEW.status = 'pending' AND NEW.submitted_views = NEW.views
    AND NEW.processed_assertion_hash IS NOT NULL
    AND NEW.processed_assertion_hash IS DISTINCT FROM OLD.processed_assertion_hash THEN
    RETURN NEW;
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
-- =====================================================================
-- H-DB-02 (MEDIUM): any admin could fabricate admin_logs rows via
-- PostgREST (201). The admin INSERT policy is dropped: only the system
-- writes admin_logs now. The accounting RPCs run SECURITY DEFINER as the
-- table owner and bypass RLS, so money-action logging keeps working.
-- Frontend impact (for the frontend agent): useCreateAdminLog callers
-- lose their direct write path — AdminSocialAccounts verify/revoke will
-- show an error toast (the action itself succeeds; only the log write
-- fails) and useUpdateUserStatus already treats log failure as non-fatal;
-- the role-change hook holds createLog but never calls it. Those three
-- call sites need an RPC-backed log path; do not re-add the policy.
-- =====================================================================
DROP POLICY IF EXISTS "Admins can insert logs" ON public.admin_logs;
-- =====================================================================
-- H-DB-03 (MEDIUM) + H-DB-04 (MEDIUM): banned creators could still
-- submit clips (201), and creators could submit into paused/private
-- campaigns (201). Two layers:
-- (1) the "Creators can submit clips" INSERT policy had neither a ban
-- check nor a campaign check (permissive policies are OR'd, so it let
-- through everything the stricter "Authenticated users can submit clips"
-- policy refused). It now mirrors the stricter policy: not banned, and
-- the campaign must be active with budget remaining.
-- (2) guard_submission_campaign_open() is now SECURITY DEFINER (the old
-- SECURITY INVOKER version was RLS-blind) and refuses anything but
-- 'active', plus a ban check as defence in depth behind RLS (service_role
-- bypasses RLS). accounting_clip 'approve' also refuses banned creators
-- (see the FIN-02 section above); reject/delete still work for cleanup.
-- Private campaigns: there is NO visibility/private flag column on
-- campaigns — 'private' is a campaign_status value. Only 'active' is
-- submittable anywhere in the stack (client hook, process-submission,
-- stricter INSERT policy), so the gate is status = 'active'.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.guard_submission_campaign_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.campaigns;
BEGIN
 -- H-DB-03: banned creators cannot submit. Defence in depth behind the
 -- RLS INSERT policies (which service_role bypasses): a direct insert for
 -- a banned creator is refused here too.
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=NEW.creator_id AND is_banned) THEN
  RAISE EXCEPTION 'Creator account is banned';
 END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=NEW.campaign_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 -- H-DB-04: SECURITY DEFINER so the campaign row is visible regardless
 -- of the caller's RLS. The old SECURITY INVOKER version was RLS-blind:
 -- campaigns the caller could not see returned no row, so the gate
 -- passed silently for paused/private campaigns. Only 'active'
 -- campaigns accept submissions — the client hook, process-submission
 -- and the stricter INSERT policy all require 'active'; a clip in a
 -- paused/completed/private campaign can never be processed, so a submit
 -- into one is a stuck row by construction. There is no separate
 -- visibility/private flag column on campaigns ('private' is a
 -- campaign_status value); the status itself is the gate.
 IF c.status <> 'active' OR (c.end_date IS NOT NULL AND c.end_date<=now()) THEN
  RAISE EXCEPTION 'Campaign is closed or has ended; new submissions are not accepted';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_submission_campaign_open ON public.submissions;
CREATE TRIGGER trg_submission_campaign_open BEFORE INSERT ON public.submissions
 FOR EACH ROW EXECUTE FUNCTION public.guard_submission_campaign_open();
DROP POLICY IF EXISTS "Creators can submit clips" ON public.submissions;
CREATE POLICY "Creators can submit clips" ON public.submissions FOR INSERT TO authenticated
 WITH CHECK ((creator_id = auth.uid()) AND has_role(auth.uid(), 'creator'::app_role) AND (views = 0) AND (earnings = (0)::numeric) AND (submitted_views = 0) AND (likes = 0) AND (comments = 0) AND (status = 'pending'::submission_status) AND (EXISTS ( SELECT 1 FROM campaigns c WHERE ((c.id = submissions.campaign_id) AND (c.status = 'active'::campaign_status) AND (c.total_budget > c.spent_budget)))) AND (NOT COALESCE(( SELECT profiles.is_banned FROM profiles WHERE (profiles.id = auth.uid())), false)));
-- =====================================================================
-- H-DB-05 (LOW): a campaign_assignment alone granted cross-user
-- submission reads with no role check. The assignment SELECT policy now
-- also requires a client-side role (brand / client_admin /
-- client_manager / client_viewer) — matching the CLIENT_ROLES set in
-- src/lib/roles.ts. (The sibling campaigns assignment SELECT policy is
-- untouched: campaign rows are semi-public anyway.)
-- =====================================================================
DROP POLICY IF EXISTS "Client users can view submissions for assigned campaigns" ON public.submissions;
CREATE POLICY "Client users can view submissions for assigned campaigns" ON public.submissions FOR SELECT TO authenticated
 USING ((public.has_role(auth.uid(), 'brand'::app_role) OR public.has_role(auth.uid(), 'client_admin'::app_role) OR public.has_role(auth.uid(), 'client_manager'::app_role) OR public.has_role(auth.uid(), 'client_viewer'::app_role)) AND (EXISTS ( SELECT 1 FROM campaign_assignments WHERE ((campaign_assignments.campaign_id = submissions.campaign_id) AND (campaign_assignments.user_id = auth.uid())))));
-- =====================================================================
-- H-DB-06 (LOW): surviving validation gaps.
-- (a) Backfill: 12 of the 16 legacy un-normalized social_accounts rows
-- are normalized here (trim, strip @, lowercase — same rule as the
-- normalize trigger). 4 rows are NOT backfilled and are reported, not
-- silently merged: 09453b27 (QA-BE-CaseTest -> qa-be-casetest collides
-- with cb880962), b24d14a1 (ZachKing -> zachking collides with 71afdfc3),
-- 88ef7d95 (Bhavishya.behal -> bhavishya.behal collides with e750b99c),
-- 3a4ff6d7 ('@' -> '' — empty is rejected by the normalize trigger, and
-- an empty-username row 319250a2 already exists for that user/platform).
-- (b) Campaign validation: a BEFORE INSERT OR UPDATE trigger enforces,
-- on INSERT always and on UPDATE only when one of the four columns
-- changes: total_budget > 0, name non-empty, min_views <=
-- min_payout_views. INSERT-only semantics are deliberate: existing rows
-- already violate (one $0-budget campaign UNICORN-FRAUD-ZERO, one
-- empty-name row 799f9b69, several min_views > min_payout_views incl.
-- real campaign cs2 with min_payout_views=1) and must keep working,
-- including spent_budget sync updates that touch the row. A plain CHECK
-- constraint would break those rows on any UPDATE, so a trigger is used.
-- =====================================================================
-- H-DB-06(a): one-time backfill of the 12 normalizable legacy rows.
UPDATE public.social_accounts SET username = lower(ltrim(btrim(username), '@'))
 WHERE id IN (
  '641f4c11-b908-436e-a142-48c09c15569c',
  'ce09d3a8-4690-4c93-ba1e-84e88d298393',
  'bf730bc6-a30e-408c-93f7-b50632e465bd',
  '48172ae9-3788-449c-af51-0afe54b84fcd',
  'a9896e3b-8ff4-4651-ac28-d6b096261cd0',
  '074ec7dc-d8b3-433f-8c99-2233d4976a2a',
  'c189d2cb-a748-4dfc-966d-57303889c861',
  '0b3b95d7-f946-495e-9956-e4f484986059',
  '292f5f50-cbb3-4afc-99da-0cfd34675ee4',
  'ac7ae9be-586e-442d-a52a-feb78a7722af',
  '9927adba-8364-4c3c-a092-6e143ddb1a26',
  '6c5a428b-d31f-4882-81d5-1bbc7204d6fb'
 );

CREATE OR REPLACE FUNCTION public.guard_campaign_validity() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.total_budget IS DISTINCT FROM OLD.total_budget
   OR NEW.name IS DISTINCT FROM OLD.name OR NEW.min_views IS DISTINCT FROM OLD.min_views
   OR NEW.min_payout_views IS DISTINCT FROM OLD.min_payout_views THEN
  IF coalesce(NEW.total_budget, 0) <= 0 THEN
   RAISE EXCEPTION 'Campaign total budget must be greater than zero';
  END IF;
  IF NEW.name IS NULL OR btrim(NEW.name) = '' THEN
   RAISE EXCEPTION 'Campaign name must not be empty';
  END IF;
  IF coalesce(NEW.min_views, 0) > coalesce(NEW.min_payout_views, 0) THEN
   RAISE EXCEPTION 'Campaign min views must not exceed min payout views';
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_campaign_validity ON public.campaigns;
CREATE TRIGGER trg_campaign_validity BEFORE INSERT OR UPDATE ON public.campaigns
 FOR EACH ROW EXECUTE FUNCTION public.guard_campaign_validity();
