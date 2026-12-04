-- STAGED ONLY: reviewed code change; do not apply to production without a separate release.
-- Preflight indexes intentionally fail on legacy duplicates rather than modifying production records.
CREATE UNIQUE INDEX payouts_one_campaign ON public.payouts(user_id, campaign_id)
  WHERE campaign_id IS NOT NULL AND status IN ('pending','approved','paid');
CREATE UNIQUE INDEX payouts_one_open_global ON public.payouts(user_id)
  WHERE campaign_id IS NULL AND status IN ('pending','approved');
ALTER TABLE public.payouts ADD COLUMN reserved_amount numeric;
CREATE TABLE public.campaign_disqualifications (
  user_id uuid NOT NULL, campaign_id uuid NOT NULL REFERENCES public.campaigns(id),
  payout_id uuid NOT NULL REFERENCES public.payouts(id), created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, campaign_id)
);
GRANT SELECT ON public.campaign_disqualifications TO authenticated;
GRANT ALL ON public.campaign_disqualifications TO service_role;
ALTER TABLE public.campaign_disqualifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY disqualifications_read ON public.campaign_disqualifications FOR SELECT TO authenticated
 USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE FUNCTION public.accounting_reviewer(p_actor uuid, p_campaign uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT public.has_role(p_actor,'admin') OR
 ((public.has_role(p_actor,'client_admin') OR public.has_role(p_actor,'client_manager')) AND
 EXISTS(SELECT 1 FROM public.campaign_assignments WHERE user_id=p_actor AND campaign_id=p_campaign))
$$;
REVOKE ALL ON FUNCTION public.accounting_reviewer(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_reviewer(uuid,uuid) TO service_role;

-- Accepted-only campaign spend (B-05 / AGENTS.md house rule): the SINGLE
-- source of truth for "how much of a campaign's budget is spent", used by
-- accounting_clip, accounting_review_final and accounting_process_payout.
-- Rule: sum over creators of ACCEPTED (approved/paid) clip earnings only —
-- EXCEPT a creator whose final analytics were approved/paid counts at
-- final_earnings instead of the clip sum (final review re-bases the
-- creator's campaign earnings from the clip baseline to the reviewed
-- figure, and can only lower it). Before this helper, review_final set
-- spent_budget = campaign_spent - baseline + earned while accounting_clip
-- recomputed it from the raw submissions sum, so the next clip action
-- silently restored the pre-review figure and re-opened budget headroom
-- the review had closed. All three RPCs now read spend through here.
-- TypeScript twin: supabase/functions/_shared/accepted-budget.ts
-- (calculateAcceptedBudgetChange), used by process-submission for the same
-- accepted-only cap — keep the two in sync.
CREATE OR REPLACE FUNCTION public.campaign_accepted_spend(p_campaign uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT coalesce(sum(
   CASE WHEN fs.status IN ('approved','paid') THEN coalesce(fs.final_earnings, 0)
   ELSE coalesce(cs.creator_approved_sum, 0) END), 0)
 FROM (SELECT DISTINCT creator_id FROM public.submissions WHERE campaign_id = p_campaign) creators
 LEFT JOIN public.final_submissions fs
   ON fs.campaign_id = p_campaign AND fs.user_id = creators.creator_id
 LEFT JOIN (
   SELECT creator_id, coalesce(sum(earnings), 0) AS creator_approved_sum
   FROM public.submissions
   WHERE campaign_id = p_campaign AND status IN ('approved','paid')
   GROUP BY creator_id
 ) cs ON cs.creator_id = creators.creator_id
$$;
REVOKE ALL ON FUNCTION public.campaign_accepted_spend(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.campaign_accepted_spend(uuid) TO service_role;

-- All accounting mutations use campaign -> wallet -> submission/final/payout lock order.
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

CREATE OR REPLACE FUNCTION public.accounting_process_payout(p_actor uuid,p_payout uuid,p_action text,p_notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.payouts; w public.wallets; f public.final_submissions; reserved numeric; accepted numeric; entitlement numeric;
BEGIN
 IF NOT public.has_role(p_actor,'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO p FROM public.payouts WHERE id=p_payout;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout not found'; END IF;
 IF p.campaign_id IS NOT NULL THEN PERFORM 1 FROM public.campaigns WHERE id=p.campaign_id FOR UPDATE; END IF;
 SELECT * INTO w FROM public.wallets WHERE user_id=p.user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
 SELECT * INTO p FROM public.payouts WHERE id=p_payout FOR UPDATE;
 IF p_action NOT IN ('approve','paid','reject') THEN RAISE EXCEPTION 'Invalid action'; END IF;
 IF (p_action='paid' AND p.status='paid') OR (p_action='reject' AND p.status='rejected') THEN
  RETURN jsonb_build_object('success',true,'status',p.status,'already_processed',true); END IF;
 IF (p_action='approve' AND p.status<>'pending') OR (p_action='paid' AND p.status<>'approved') OR
 (p_action='reject' AND p.status NOT IN ('pending','approved')) THEN RAISE EXCEPTION 'Payout has already been processed or is not in the required status'; END IF;
 SELECT coalesce(sum(coalesce(reserved_amount,amount)),0) INTO reserved FROM public.payouts WHERE user_id=p.user_id AND status IN ('pending','approved');
 IF coalesce(p.reserved_amount,p.amount)<>p.amount OR w.locked_earnings<p.amount OR w.locked_earnings<reserved THEN
  RAISE EXCEPTION 'Insufficient locked funds: full payout and other payout reservations must be covered. Nothing was marked paid; reconcile the wallet first'; END IF;
 PERFORM set_config('app.accounting_rpc','on',true);
 IF p_action='approve' THEN UPDATE public.payouts SET status='approved',admin_notes=p_notes WHERE id=p.id;
 ELSIF p_action='paid' THEN
  UPDATE public.wallets SET locked_earnings=locked_earnings-p.amount,paid_balance=paid_balance+p.amount WHERE id=w.id;
  UPDATE public.payouts SET status='paid',reserved_amount=0,processed_at=now(),admin_notes=p_notes WHERE id=p.id;
  IF p.campaign_id IS NOT NULL THEN UPDATE public.final_submissions SET status='paid',paid_at=now()
   WHERE user_id=p.user_id AND campaign_id=p.campaign_id AND status='approved'; END IF;
 ELSE
  IF p.campaign_id IS NULL THEN
   -- Preserve the existing global rejection behavior; it disqualifies no campaign.
   UPDATE public.wallets SET locked_earnings=locked_earnings-p.amount,pending_balance=pending_balance+p.amount WHERE id=w.id;
  ELSE
   SELECT * INTO f FROM public.final_submissions WHERE user_id=p.user_id AND campaign_id=p.campaign_id FOR UPDATE;
   SELECT coalesce(sum(earnings),0) INTO accepted FROM public.submissions WHERE creator_id=p.user_id AND campaign_id=p.campaign_id AND status IN ('approved','paid');
   entitlement:=CASE WHEN f.status IN ('approved','paid') THEN coalesce(f.final_earnings,0) ELSE accepted END;
   IF entitlement<p.amount OR w.pending_balance<entitlement-p.amount THEN RAISE EXCEPTION 'Campaign wallet accounting needs reconciliation before disqualification'; END IF;
   INSERT INTO public.campaign_disqualifications(user_id,campaign_id,payout_id) VALUES(p.user_id,p.campaign_id,p.id)
   ON CONFLICT (user_id, campaign_id) DO NOTHING;
   UPDATE public.wallets SET locked_earnings=locked_earnings-p.amount,pending_balance=pending_balance-(entitlement-p.amount) WHERE id=w.id;
   UPDATE public.submissions SET status='rejected',earnings=0,rejection_reason=coalesce(p_notes,'Campaign payout rejected: disqualified') WHERE creator_id=p.user_id AND campaign_id=p.campaign_id AND status IN ('approved','pending');
   UPDATE public.final_submissions SET status='rejected',final_earnings=0,verified_views=0,admin_notes=coalesce(p_notes,'Campaign payout rejected: disqualified'),reviewed_at=now(),approved_at=NULL WHERE user_id=p.user_id AND campaign_id=p.campaign_id;
   -- Accepted-only spend (B-05): recompute through the shared helper so a
   -- reviewed final for another creator keeps its reviewed figure.
   UPDATE public.campaigns SET spent_budget=public.campaign_accepted_spend(p.campaign_id) WHERE id=p.campaign_id;
  END IF;
  UPDATE public.payouts SET status='rejected',reserved_amount=0,processed_at=NULL,admin_notes=p_notes WHERE id=p.id;
 END IF;
 -- B-BE-10: 'reject' writes 'payout_rejected' (the type the UI expects),
 -- not 'payout_reject'.
 INSERT INTO public.notifications(user_id,type,title,message,related_id) VALUES(p.user_id,CASE WHEN p_action='reject' THEN 'payout_rejected' ELSE 'payout_'||p_action END,
 CASE p_action WHEN 'paid' THEN 'Payout Sent' WHEN 'approve' THEN 'Payout Approved' ELSE 'Payout Rejected' END,
 CASE p_action WHEN 'paid' THEN 'Your full payout of $'||p.amount||' has been marked sent.'
 WHEN 'approve' THEN 'Your payout of $'||p.amount||' is approved for processing.'
 ELSE CASE WHEN p.campaign_id IS NULL THEN 'Your global payout was rejected; reserved funds were released.' ELSE 'You are disqualified from this campaign. Its earnings are $0; no campaign funds were returned to available balance.' END||coalesce(' Reason: '||p_notes,'') END,p.id);
 -- A2: audit trail for payout processing (who approved / marked paid /
 -- rejected which payout, for how much).
 INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
 VALUES(p_actor, 'process_payout_' || p_action, 'payout', p.id,
  jsonb_strip_nulls(jsonb_build_object(
   'user_id', p.user_id, 'campaign_id', p.campaign_id,
   'amount', p.amount,
   'status', CASE p_action WHEN 'approve' THEN 'approved' WHEN 'paid' THEN 'paid' ELSE 'rejected' END,
   'notes', p_notes)));
 RETURN jsonb_build_object('success',true,'status',CASE p_action WHEN 'approve' THEN 'approved' WHEN 'paid' THEN 'paid' ELSE 'rejected' END);
END $$;
REVOKE ALL ON FUNCTION public.accounting_process_payout(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_process_payout(uuid,uuid,text,text) TO service_role;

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

-- Close direct accounting bypasses, including old sequential service-role handlers.
CREATE FUNCTION public.guard_accounting_write() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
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
CREATE TRIGGER accounting_wallet_guard BEFORE UPDATE ON public.wallets FOR EACH ROW EXECUTE FUNCTION public.guard_accounting_write();
CREATE TRIGGER accounting_payout_guard BEFORE INSERT OR UPDATE OR DELETE ON public.payouts FOR EACH ROW EXECUTE FUNCTION public.guard_accounting_write();
CREATE TRIGGER accounting_clip_guard BEFORE UPDATE OR DELETE ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.guard_accounting_write();
CREATE TRIGGER accounting_campaign_guard BEFORE UPDATE ON public.campaigns FOR EACH ROW EXECUTE FUNCTION public.guard_accounting_write();
CREATE TRIGGER accounting_final_guard BEFORE UPDATE ON public.final_submissions FOR EACH ROW EXECUTE FUNCTION public.guard_accounting_write();

-- F16: auto-reject pending clips when a campaign is completed.
-- Covers ALL completion paths (admin manual status change, budget
-- exhaustion in accounting_clip, end_date pass in update-all-views) so no
-- submission is ever left in limbo in a completed campaign.
-- Sets app.accounting_rpc='on' for the transaction so the submission update
-- passes guard_accounting_write (same mechanism the accounting RPCs use).
CREATE OR REPLACE FUNCTION public.auto_reject_pending_on_campaign_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    PERFORM set_config('app.accounting_rpc', 'on', true);
    -- B-BE-05: notify the creators whose pending clips are auto-rejected.
    INSERT INTO public.notifications(user_id, type, title, message, related_id)
    SELECT creator_id, 'submission_rejected', 'Clip Auto-Rejected',
           'Your clip in '||NEW.name||' was auto-rejected because the campaign ended before review.',
           id
    FROM public.submissions
    WHERE campaign_id = NEW.id AND status = 'pending';
    UPDATE public.submissions
    SET status = 'rejected',
        earnings = 0,
        rejection_reason = 'Campaign ended before review',
        auto_rejected = true
    WHERE campaign_id = NEW.id AND status = 'pending';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_auto_reject_pending_on_campaign_complete ON public.campaigns;
CREATE TRIGGER trg_auto_reject_pending_on_campaign_complete
AFTER UPDATE OF status ON public.campaigns
FOR EACH ROW
EXECUTE FUNCTION public.auto_reject_pending_on_campaign_complete();
