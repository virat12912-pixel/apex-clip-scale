-- Earning caps (Ramon, 2026-12-04).
--
-- Two dollar caps, both enforced in the earnings calculation itself:
--  * earning_cap (NEW, per creator per campaign): a creator's total
--    approved|paid earnings in a campaign can never exceed it. Once
--    reached, more views add $0 and the creator cannot submit more clips
--    or have pending clips approved.
--  * max_earnings_per_post (EXISTING, per clip): one clip can never earn
--    more than this. Already a column + enforced in accounting_clip /
--    process-submission; this migration only wires the creator cap next
--    to it.
--
-- Cap math (Ramon's rule): caps count from DOLLAR EARNINGS, never from
-- views. On accept, dollars are capped first —
--   earnings = min(full earnings, per-video max, creator headroom,
--                  remaining campaign budget)
-- and only then are the counted/paid views derived
-- (counted views = capped earnings / RPM). The stored `views` stay the
-- raw verified views; counted views are a derived value returned by the
-- RPC and shown in the UI.
--
-- Enforcement points:
--  * accounting_clip approve: partial accept (dollars first) + block
--    approve when the creator is already at the cap.
--  * accounting_clip refresh: a capped creator's clips are a no-op
--    (views and earnings frozen); otherwise the refresh delta is capped
--    at the remaining headroom.
--  * BEFORE INSERT trigger on submissions: a capped creator cannot insert
--    a new clip at all (server-side submit gate, cannot be bypassed).
--  * process-submission (edge fn) + the client: the single-clip submit
--    block (a clip alone worth more than the whole cap is refused) and
--    the pending-estimate cap — see the edge-function change.
--  * recalculate_campaign_earnings: when caps are set on a live campaign,
--    existing accepted clips are recomputed with the caps from the
--    campaign's start (oldest clip first, per creator).

-- 1. New column.
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS earning_cap NUMERIC(12,2) NULL;

-- 2. Public view exposes the cap (creators see it in the campaign rules).
-- New columns must be appended at the END: CREATE OR REPLACE VIEW cannot
-- rename or reorder existing columns.
CREATE OR REPLACE VIEW public.public_campaigns
WITH (security_invoker = true) AS
SELECT
  id, created_by, name, description, requirements, platforms, niche,
  rate_value, rate_unit, min_views, min_payout_views,
  max_earnings_per_post, required_hashtags, required_links,
  duration_days, end_date, status, image_url, created_at, updated_at,
  earning_cap
FROM public.campaigns;

GRANT SELECT ON public.public_campaigns TO authenticated;

-- 3. Per-creator approved|paid earnings in a campaign (the cap basis).
CREATE OR REPLACE FUNCTION public.creator_campaign_earnings(p_creator uuid, p_campaign uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(earnings), 0)
  FROM public.submissions
  WHERE campaign_id = p_campaign
    AND creator_id = p_creator
    AND status IN ('approved', 'paid');
$$;
REVOKE ALL ON FUNCTION public.creator_campaign_earnings(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creator_campaign_earnings(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.creator_is_capped(p_creator uuid, p_campaign uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.campaigns
    WHERE id = p_campaign
      AND earning_cap IS NOT NULL
      AND public.creator_campaign_earnings(p_creator, p_campaign) >= earning_cap
  );
$$;
REVOKE ALL ON FUNCTION public.creator_is_capped(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creator_is_capped(uuid, uuid) TO authenticated, service_role;

-- 4. Submit gate (server-side, cannot be bypassed): a creator who has
-- reached the earning cap cannot insert a new clip in that campaign.
CREATE OR REPLACE FUNCTION public.enforce_earning_cap_on_submit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_cap numeric;
  v_sum numeric;
BEGIN
  SELECT earning_cap INTO v_cap FROM public.campaigns WHERE id = NEW.campaign_id;
  IF v_cap IS NULL THEN RETURN NEW; END IF;
  SELECT coalesce(sum(earnings), 0) INTO v_sum
  FROM public.submissions
  WHERE campaign_id = NEW.campaign_id
    AND creator_id = NEW.creator_id
    AND status IN ('approved', 'paid');
  IF v_sum >= v_cap THEN
    RAISE EXCEPTION 'You have reached the earning cap of $% for this campaign. You cannot submit more clips to it.', v_cap;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_enforce_earning_cap_on_submit ON public.submissions;
CREATE TRIGGER trg_enforce_earning_cap_on_submit
BEFORE INSERT ON public.submissions
FOR EACH ROW EXECUTE FUNCTION public.enforce_earning_cap_on_submit();

-- 5. accounting_clip with earning-cap enforcement.
-- Base: the 20261204010000 (unicorn) version, unchanged except for the
-- cap blocks marked below. The per-video max (max_earnings_per_post)
-- behaviour is untouched.
CREATE OR REPLACE FUNCTION public.accounting_clip(p_actor uuid, p_submission uuid, p_action text,
 p_views bigint DEFAULT NULL, p_reason text DEFAULT NULL, p_likes bigint DEFAULT NULL, p_comments bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.submissions; c public.campaigns; w public.wallets; f public.final_submissions;
 delta numeric := 0; earned numeric; spent numeric; creator_campaign_sum numeric;
 creator_sum numeric := 0; counted_views bigint := NULL;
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
  -- EARNING CAP: the creator's approved|paid earnings in this campaign.
  -- Once they reach the cap, their pending clips are automatically
  -- capped — the admin can no longer review/approve them. The accept is
  -- BLOCKED (not approved for $0), so a capped creator's queue is visibly
  -- stuck at the cap instead of silently earning nothing.
  SELECT public.creator_campaign_earnings(s.creator_id, c.id) INTO creator_sum;
  IF c.earning_cap IS NOT NULL AND creator_sum >= c.earning_cap THEN
   RAISE EXCEPTION 'Creator has reached the earning cap for this campaign';
  END IF;
  -- F17: per-clip min_views (server-side). A clip earns only if its
  -- verified views >= the campaign's min_views; below the threshold it is
  -- approved with $0 earnings. Once qualified, ALL views count. The submit
  -- path checks this client-side, but the admin approve path must enforce
  -- it too so a below-threshold approval cannot credit earnings.
  IF p_views < coalesce(c.min_views, 0) THEN earned := 0;
  ELSE earned := round((p_views::numeric/c.rate_unit)*c.rate_value,2); END IF;
  -- DOLLAR CAPS FIRST (never cap views first): per-video max, then the
  -- creator's remaining headroom, then the remaining campaign budget.
  -- Partial accept: a clip under the cap that would push the creator's
  -- TOTAL over it only counts its headroom (e.g. $450 + $500 cap + 100k
  -- views at $1 RPM = $50 on 50k counted views, creator lands at $500).
  IF c.max_earnings_per_post IS NOT NULL THEN earned:=least(earned,c.max_earnings_per_post); END IF;
  IF c.earning_cap IS NOT NULL THEN earned:=least(earned, greatest(0, c.earning_cap - creator_sum)); END IF;
  earned:=least(earned,c.total_budget-spent);
  -- Counted/paid views, derived from the capped dollars AFTER the dollar
  -- caps (counted = earned / RPM). Only differs from verified views when
  -- a dollar cap bound; otherwise it is the verified views.
  counted_views := p_views;
  IF earned > 0 AND c.rate_value > 0 THEN
   counted_views := floor(earned * c.rate_unit / c.rate_value);
   IF counted_views > p_views THEN counted_views := p_views; END IF;
   IF counted_views < 0 THEN counted_views := 0; END IF;
  END IF;
  -- FRAUD-1 (money gate): the same video must not be approved twice —
  -- same creator via a URL variant, another creator, or another campaign.
  -- The insert trigger and process-submission already refuse new
  -- duplicates; this catches rows that predate them (the legacy
  -- audit-test duplicates) and any path that bypasses the edge function.
  -- A rejected row never blocks: only approved/paid rows, or a pending
  -- row that was already processed (views > 0), count as "already paid".
  IF s.clip_key IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.submissions o
    WHERE o.id <> s.id AND o.clip_key = s.clip_key
      AND (o.status IN ('approved','paid') OR (o.status = 'pending' AND o.views > 0))) THEN
    RAISE EXCEPTION 'This video has already been approved for payment';
  END IF;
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
  -- EARNING CAP: a capped creator's clips are excluded from ALL refresh
  -- operations. Views and earnings stay exactly as they are — a refresh
  -- attempt on a capped creator's clip is a no-op (the caller still gets
  -- success, marked skipped, so a bulk refresh keeps going).
  SELECT public.creator_campaign_earnings(s.creator_id, c.id) INTO creator_sum;
  IF c.earning_cap IS NOT NULL AND creator_sum >= c.earning_cap THEN
   RETURN jsonb_build_object('success',true,'submission_id',s.id,'earnings',coalesce(s.earnings,0),
    'verified_views',s.views,'counted_views',s.views,'skipped',true,
    'reason','Creator has reached the earning cap for this campaign');
  END IF;
  earned:=s.earnings;
  IF s.status='pending' THEN
   IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=s.creator_id AND campaign_id=c.id) THEN RAISE EXCEPTION 'Creator disqualified'; END IF;
   -- F17: same min_views gate on refresh of a pending clip — below the
   -- threshold the pending estimate stays $0.
   IF p_views < coalesce(c.min_views, 0) THEN earned:=0;
   ELSE earned:=round((p_views::numeric/c.rate_unit)*c.rate_value,2); END IF;
   IF c.max_earnings_per_post IS NOT NULL THEN earned:=least(earned,c.max_earnings_per_post); END IF;
   -- Pending estimate respects the creator's remaining headroom too.
   IF c.earning_cap IS NOT NULL THEN earned:=least(earned, greatest(0, c.earning_cap - creator_sum)); END IF;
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
   -- Creator cap: the refresh delta cannot push the creator past the cap.
   -- creator_sum already includes this clip's current earnings.
   IF c.earning_cap IS NOT NULL THEN
    delta:=least(delta, greatest(0, c.earning_cap - creator_sum));
    earned:=s.earnings+delta;
   END IF;
  END IF;
  UPDATE public.submissions SET views=p_views,likes=coalesce(p_likes,likes),comments=coalesce(p_comments,comments),earnings=earned WHERE id=s.id;
  -- FRAUD-8: every refresh is logged, and a >3x views jump in one
  -- refresh is flagged. The refresh itself is NEVER blocked (a hold
  -- would break the refresh flow) — flag + log + notify only. A jump
  -- from 0 views is a first measurement, not a spike. admin_logs.admin_id
  -- is NOT NULL, so a system refresh (p_actor NULL) is attributed to the
  -- clip's creator in the id column and marked system in the details.
  INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
  VALUES(coalesce(p_actor, s.creator_id), 'metrics_refresh', 'submission', s.id,
   jsonb_strip_nulls(jsonb_build_object(
    'campaign_id', c.id, 'creator_id', s.creator_id,
    'views_before', s.views, 'views_after', p_views,
    'earnings_before', s.earnings, 'earnings_after', earned,
    'actor', coalesce(p_actor::text, 'system'))));
  IF s.views > 0 AND p_views > 3 * s.views THEN
   UPDATE public.submissions SET metrics_flagged = true WHERE id = s.id;
   INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
   VALUES(coalesce(p_actor, s.creator_id), 'metrics_spike', 'submission', s.id,
    jsonb_build_object(
     'campaign_id', c.id, 'creator_id', s.creator_id,
     'views_before', s.views, 'views_after', p_views,
     'multiple', CASE WHEN s.views > 0 THEN round(p_views::numeric / s.views, 2) ELSE NULL END,
     'actor', coalesce(p_actor::text, 'system')));
   INSERT INTO public.notifications(user_id, type, title, message, related_id)
   SELECT ur.user_id, 'metrics_spike', 'Metrics spike flagged',
     'Views on a clip in ' || c.name || ' jumped from ' || s.views || ' to ' || p_views ||
     ' in one refresh. The clip is flagged for review.', s.id
   FROM public.user_roles ur WHERE ur.role = 'admin';
  END IF;
 END IF;
 IF w.pending_balance+delta<0 THEN RAISE EXCEPTION 'Insufficient available wallet funds to reverse; reconcile this campaign first'; END IF;
 UPDATE public.wallets SET pending_balance=pending_balance+delta WHERE id=w.id;
 -- Accepted-only spend (B-05) + status, through the shared helper — so a
 -- reviewed final keeps its reviewed figure, and a reversal that frees
 -- budget can reopen a budget-driven completion (UNI-BIZ-03).
 PERFORM public.refresh_campaign_budget_status(c.id);
 -- A2: audit trail for admin money actions. Approve/reject are admin-only
 -- (accounting_reviewer); delete is logged only when the actor is an admin
 -- (a creator deleting their own clip is not an admin action). Refresh and
 -- threshold are system actions; refresh is logged above (metrics_refresh),
 -- threshold reversals are covered by the reject path only when they move
 -- money — a no-op threshold return exits before this point.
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
 'counted_views',counted_views,
 'reversed_earnings',CASE WHEN s.status='approved' AND p_action IN ('reject','delete','threshold') THEN s.earnings ELSE 0 END);
END $$;
REVOKE ALL ON FUNCTION public.accounting_clip(uuid,uuid,text,bigint,text,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_clip(uuid,uuid,text,bigint,text,bigint,bigint) TO service_role;

-- 6. Recalc: when caps are set on a live campaign, existing accepted
-- clips are recomputed with the caps from the campaign's start (oldest
-- clip first, per creator). Dollar caps first, views follow.
--  * Creators WITHOUT an approved final: the wallet pending balance is
--    adjusted by (new clip sum - old clip sum). Money already paid out
--    cannot be clawed back — a negative delta only reduces the pending
--    balance, never below $0.
--  * Creators WITH an approved final: clip earnings are still
--    recomputed, but the wallet is NOT touched — it holds final_earnings,
--    which only changes via a final re-review. Those creators are
--    reported as skipped_final.
-- The campaign budget is NOT re-applied here (it was already enforced
-- when each clip was approved); refresh_campaign_budget_status recomputes
-- the campaign spend afterwards.
CREATE OR REPLACE FUNCTION public.recalculate_campaign_earnings(p_campaign uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.campaigns;
  v_creator uuid;
  r record;
  v_full numeric;
  v_new numeric;
  v_remaining numeric;
  v_old_sum numeric;
  v_new_sum numeric;
  v_delta numeric;
  v_final public.final_submissions;
  v_wallet public.wallets;
  v_clips int := 0;
  v_creators int := 0;
  v_skipped_final int := 0;
  v_skipped_payout int := 0;
  v_total_delta numeric := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  -- The recalc IS a transactional RPC doing accounting (it rewrites clip
  -- earnings and wallet balances), so it sets the same flag
  -- accounting_clip uses — the money guards (guard_accounting_write /
  -- guard_direct_money_write) only allow money writes with it on.
  PERFORM set_config('app.accounting_rpc', 'on', true);
  SELECT * INTO c FROM public.campaigns WHERE id = p_campaign;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found'; END IF;

  FOR v_creator IN
    SELECT DISTINCT creator_id FROM public.submissions
    WHERE campaign_id = p_campaign AND status IN ('approved', 'paid')
  LOOP
    v_remaining := c.earning_cap;
    v_old_sum := 0;
    v_new_sum := 0;
    FOR r IN
      SELECT id, views, earnings
      FROM public.submissions
      WHERE campaign_id = p_campaign AND creator_id = v_creator AND status IN ('approved', 'paid')
      ORDER BY created_at, id
    LOOP
      v_old_sum := v_old_sum + coalesce(r.earnings, 0);
      IF coalesce(r.views, 0) < coalesce(c.min_views, 0) THEN
        v_full := 0;
      ELSE
        v_full := round((r.views::numeric / c.rate_unit) * c.rate_value, 2);
      END IF;
      v_new := v_full;
      IF c.max_earnings_per_post IS NOT NULL THEN v_new := least(v_new, c.max_earnings_per_post); END IF;
      IF v_remaining IS NOT NULL THEN v_new := least(v_new, greatest(0, v_remaining)); END IF;
      v_new := greatest(0, v_new);
      IF v_remaining IS NOT NULL THEN v_remaining := v_remaining - v_new; END IF;
      v_new_sum := v_new_sum + v_new;
      IF v_new <> coalesce(r.earnings, 0) THEN
        UPDATE public.submissions SET earnings = v_new WHERE id = r.id;
        v_clips := v_clips + 1;
      END IF;
    END LOOP;

    v_creators := v_creators + 1;
    v_delta := v_new_sum - v_old_sum;
    SELECT * INTO v_final FROM public.final_submissions
    WHERE user_id = v_creator AND campaign_id = p_campaign AND status = 'approved';
    IF FOUND THEN
      -- Wallet holds final_earnings; do not touch it.
      v_skipped_final := v_skipped_final + 1;
    ELSIF EXISTS(SELECT 1 FROM public.payouts WHERE user_id = v_creator AND status IN ('pending', 'approved')) THEN
      -- An in-flight payout was computed from the old balance; the wallet
      -- must not move under it. Clip earnings are still recomputed.
      v_skipped_payout := v_skipped_payout + 1;
    ELSIF v_delta <> 0 THEN
      SELECT * INTO v_wallet FROM public.wallets WHERE user_id = v_creator FOR UPDATE;
      IF FOUND THEN
        IF v_delta < 0 AND v_wallet.pending_balance + v_delta < 0 THEN
          v_delta := -v_wallet.pending_balance;
        END IF;
        UPDATE public.wallets SET pending_balance = pending_balance + v_delta WHERE id = v_wallet.id;
        v_total_delta := v_total_delta + v_delta;
      END IF;
    END IF;
  END LOOP;

  PERFORM public.refresh_campaign_budget_status(p_campaign);
  RETURN jsonb_build_object(
    'success', true,
    'campaign_id', p_campaign,
    'clips_updated', v_clips,
    'creators_updated', v_creators,
    'creators_skipped_final', v_skipped_final,
    'creators_skipped_payout', v_skipped_payout,
    'total_wallet_delta', v_total_delta
  );
END;
$$;
REVOKE ALL ON FUNCTION public.recalculate_campaign_earnings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_campaign_earnings(uuid) TO authenticated, service_role;
