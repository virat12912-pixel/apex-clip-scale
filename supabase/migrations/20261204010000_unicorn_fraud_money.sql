-- Unicorn audit — fraud + payout-rules batch (2026-12-04).
-- Source findings: unicorn-audit/FRAUD-ABUSE-REPORT.md (FRAUD-1/2/3/5/8),
-- unicorn-audit/D-BUSINESS-WORKFLOW.md (UNI-BIZ-01/03/04),
-- unicorn-audit/F-FINANCIAL-INTEGRITY.md (FIN-02 re-verify only),
-- unicorn-audit/I-DATABASE.md (I-DB-01/02/03), A-ARCH-05 (payment ref).
-- Applies on top of supabase/pending-migrations/20261108020000_atomic_accounting.sql,
-- 20261203110000_qa_backend_sql_fixes.sql and 20261203120000_enterprise_qa_db_fixes.sql.
-- Idempotent where a re-apply is possible (CREATE OR REPLACE / IF NOT EXISTS /
-- DROP IF EXISTS). The data backfills are written to be safe to re-run.
-- Apply live via the Management API SQL endpoint; verify in pg_proc /
-- pg_trigger / pg_indexes afterwards. Do NOT edit the accounting files in
-- place — this file is the single record of the batch.
--
-- POLICY DECISIONS (Ramon's call needed — see the fix report):
-- (1) UNI-BIZ-01: a partial campaign payout NO LONGER strands the
--     remainder. The remainder stays payable via further campaign partials
--     (until sum(paid campaign payouts) reaches final_earnings) and via
--     the global path (the un-withdrawn remainder counts in global
--     eligibility). Same-money double-payment is still blocked by the
--     pending/approved overlap guard + the remainder cap.
-- (2) I-DB-03: legacy over-budget spend (Hh $2,620.73/$1,000, cs2
--     $1,416.67/$500) is NOT clawed back and no wallet balance is changed.
--     It is flagged in the admin UI + an admin_logs note. Honor vs
--     reconcile is Ramon's business decision.
-- (3) UNI-BIZ-03: a campaign completed ONLY because its budget was hit
--     reopens to active when a reversal drops spend below budget again.
--     End-date and manual completions never reopen. The distinction is
--     recorded in campaigns.budget_completed.
--
-- FRAUD-1 note on the unique index: the task asks for a unique partial
-- index on submissions.clip_key WHERE status <> 'rejected'. It CANNOT be
-- built today: 31 live rows share clip_key tiktok:7714348533188463902
-- (and 23 share tiktok:7710636682755738893), almost all QA/audit test rows
-- in non-rejected states, and no test data may be deleted. The migration
-- ATTEMPTS the index in a DO block (and keeps it if it ever succeeds) and
-- enforces the same rule for all new rows with the BEFORE INSERT trigger
-- below, which is not blocked by legacy rows. Do not "fix" this by
-- deleting the legacy rows without authorization.

-- =====================================================================
-- FRAUD-1: canonical clip identity.
-- TS twins: supabase/functions/_shared/normalize-clip-url.ts and
-- src/lib/urlValidation.ts (canonicalClipKey). Keep all three in sync;
-- tests/canonicalClipKey.test.ts asserts the TS copies agree.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.canonical_clip_key(p_url text, p_platform text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE v text; v_host text; v_path text; v_m text[];
BEGIN
  IF p_url IS NULL OR btrim(p_url) = '' THEN RETURN NULL; END IF;
  v := btrim(p_url);
  -- Platform video IDs: the URL spelling (scheme, www, handle case,
  -- query, fragment, trailing slash) is cosmetic; the ID is the video.
  -- The '/video/' segment is matched case-insensitively (the audit's
  -- WWW.TIKTOK.COM/@ZACHKING/VIDEO/… variant); the captured ID keeps
  -- its own case (Instagram shortcodes are case-sensitive).
  IF lower(coalesce(p_platform, '')) = 'tiktok' THEN
    v_m := regexp_match(v, '/video/([0-9]+)', 'i');
    IF v_m IS NOT NULL THEN RETURN 'tiktok:' || v_m[1]; END IF;
  ELSIF lower(coalesce(p_platform, '')) = 'instagram' THEN
    v_m := regexp_match(v, '/(?:p|reel|reels)/([A-Za-z0-9_-]+)', 'i');
    IF v_m IS NOT NULL THEN RETURN 'instagram:' || v_m[1]; END IF;
  ELSIF lower(coalesce(p_platform, '')) = 'youtube' THEN
    v_m := regexp_match(v, '[?&]v=([A-Za-z0-9_-]+)', 'i');
    IF v_m IS NOT NULL THEN RETURN 'youtube:' || v_m[1]; END IF;
    v_m := regexp_match(v, '/shorts/([A-Za-z0-9_-]+)', 'i');
    IF v_m IS NOT NULL THEN RETURN 'youtube:' || v_m[1]; END IF;
    v_m := regexp_match(v, 'youtu\.be/([A-Za-z0-9_-]+)', 'i');
    IF v_m IS NOT NULL THEN RETURN 'youtube:' || v_m[1]; END IF;
  END IF;
  -- Fallback (no extractable ID, e.g. vm.tiktok.com short links, which
  -- only resolve to an ID after a redirect): normalize the URL itself —
  -- scheme/www stripped, host lowercased, query + fragment dropped,
  -- trailing slash stripped, path case kept.
  v := regexp_replace(v, '^https?://', '', 'i');
  v := split_part(v, '?', 1);
  v := split_part(v, '#', 1);
  v := regexp_replace(v, '/+$', '');
  v_host := lower(regexp_replace(split_part(v, '/', 1), '^www\.', ''));
  IF position('/' in v) > 0 THEN v_path := substr(v, position('/' in v)); ELSE v_path := ''; END IF;
  RETURN lower(coalesce(p_platform, 'other')) || ':url:' || v_host || v_path;
END $$;

-- FRAUD-1 + FRAUD-5 + FRAUD-8: stored identity + resubmission signals.
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS clip_key text;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS resubmission_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS has_prior_rejection boolean NOT NULL DEFAULT false;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS metrics_flagged boolean NOT NULL DEFAULT false;
-- A-ARCH-05: external payment reference for mark-paid.
ALTER TABLE public.payouts ADD COLUMN IF NOT EXISTS payment_reference text;
-- UNI-BIZ-03: was this completion budget-driven (reopenable) or not?
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS budget_completed boolean NOT NULL DEFAULT false;

-- Backfill: every existing row gets its canonical key. "Prior" is by
-- (created_at, id) order. resubmission_count counts ALL prior submissions
-- of the same video; has_prior_rejection is true when any prior one was
-- rejected. Legacy duplicate rows keep their keys (no data is deleted);
-- the insert trigger below enforces the rule for new rows only.
UPDATE public.submissions s SET clip_key = public.canonical_clip_key(s.clip_url, s.platform::text)
 WHERE s.clip_key IS NULL;
UPDATE public.submissions s SET
  resubmission_count = (
    SELECT count(*) FROM public.submissions p
    WHERE p.clip_key = s.clip_key AND p.clip_key IS NOT NULL
      AND (p.created_at < s.created_at OR (p.created_at = s.created_at AND p.id < s.id))),
  has_prior_rejection = EXISTS (
    SELECT 1 FROM public.submissions p
    WHERE p.clip_key = s.clip_key AND p.clip_key IS NOT NULL AND p.status = 'rejected'
      AND (p.created_at < s.created_at OR (p.created_at = s.created_at AND p.id < s.id)));

-- UNI-BIZ-03 backfill: a completed campaign whose spend is at/over budget
-- and whose end date has not passed completed on budget, so a later
-- reversal reopens it. End-date-completed and manually-completed rows
-- stay non-reopenable (budget_completed = false).
UPDATE public.campaigns SET budget_completed = true
 WHERE status = 'completed' AND spent_budget >= total_budget
   AND (end_date IS NULL OR end_date > now());

-- FRAUD-1 (insert gate) + FRAUD-5 (resubmission signals): one video, one
-- live submission, GLOBALLY — not per creator, not per campaign. A
-- rejected row never blocks a later legitimate resubmission: the flag is
-- surfaced, the resubmission is not forbidden.
CREATE OR REPLACE FUNCTION public.set_submission_clip_key() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.clip_key := public.canonical_clip_key(NEW.clip_url, NEW.platform::text);
    IF NEW.clip_key IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.submissions
      WHERE clip_key = NEW.clip_key AND status <> 'rejected') THEN
      RAISE EXCEPTION 'This video has already been submitted';
    END IF;
    SELECT count(*) INTO NEW.resubmission_count FROM public.submissions
      WHERE clip_key = NEW.clip_key AND NEW.clip_key IS NOT NULL;
    NEW.has_prior_rejection := EXISTS (
      SELECT 1 FROM public.submissions
      WHERE clip_key = NEW.clip_key AND NEW.clip_key IS NOT NULL AND status = 'rejected');
    RETURN NEW;
  END IF;
  -- UPDATE OF clip_url / platform: keep the stored key in sync. Counts
  -- are insert-time facts and are not recomputed here.
  NEW.clip_key := public.canonical_clip_key(NEW.clip_url, NEW.platform::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_submission_clip_key ON public.submissions;
CREATE TRIGGER trg_submission_clip_key BEFORE INSERT OR UPDATE OF clip_url, platform ON public.submissions
 FOR EACH ROW EXECUTE FUNCTION public.set_submission_clip_key();

-- FRAUD-1: the unique partial index. Attempted (and kept if it succeeds);
-- it fails today on the legacy duplicate rows (see the header note) and
-- the DO block lets the migration continue with the trigger as the
-- enforcement for new rows. Re-run the CREATE by hand once the legacy
-- duplicates are resolved by an authorized cleanup.
DO $$
BEGIN
  CREATE UNIQUE INDEX submissions_one_active_clip_key ON public.submissions(clip_key)
    WHERE clip_key IS NOT NULL AND status <> 'rejected';
  RAISE NOTICE 'unicorn-fraud: unique clip_key index created';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'unicorn-fraud: unique clip_key index NOT created - legacy duplicate clip_key rows exist; the BEFORE INSERT trigger enforces the rule for new rows';
END $$;
CREATE INDEX IF NOT EXISTS idx_submissions_clip_key ON public.submissions(clip_key);

-- =====================================================================
-- FRAUD-2: one verified owner per (platform, handle).
-- The verify-*-bio edge functions check this first and return a clean
-- 409; this trigger is the backstop for any other writer (including a
-- direct verified=true write). Existing duplicate verified rows stay in
-- place — the trigger only fires on writes.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.guard_social_verified_unique() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.verified IS TRUE)
     OR (TG_OP = 'UPDATE' AND NEW.verified IS TRUE AND OLD.verified IS NOT TRUE) THEN
    IF EXISTS (
      SELECT 1 FROM public.social_accounts
      WHERE platform = NEW.platform AND lower(username) = lower(NEW.username)
        AND verified IS TRUE AND id <> NEW.id) THEN
      RAISE EXCEPTION 'This account is already verified by another creator';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_social_verified_unique ON public.social_accounts;
CREATE TRIGGER guard_social_verified_unique BEFORE INSERT OR UPDATE ON public.social_accounts
 FOR EACH ROW EXECUTE FUNCTION public.guard_social_verified_unique();

-- =====================================================================
-- FRAUD-3: block silent direct moves of submissions.
-- campaign_id / creator_id / status / views / earnings may change ONLY
-- through the accounting RPCs (flagged via app.accounting_rpc) — or, for
-- views/earnings, through process-submission's pristine transition (a
-- zeroed pending row -> fetched metrics with submitted_views = views and
-- a freshly set assertion hash; same shape guard_accounting_write allows).
-- Everything else is blocked AND logged: the trigger writes an admin_logs
-- row (action 'blocked_submission_write') and returns NULL, so the UPDATE
-- affects 0 rows (PostgREST answers 200 with []) and the move never
-- lands. A hard RAISE cannot coexist with a durable log row in one
-- Postgres transaction — the raise rolls the whole statement back,
-- including the log insert — and this project has no autonomous-transaction
-- mechanism (dblink is installed but its connections require the DB
-- password, which the app does not hold). 0 rows + log row is the
-- enforceable shape; the audit's "0 rows" expectation is exactly this.
--
-- Ordering: this trigger is named so it fires BEFORE accounting_clip_guard
-- (Postgres fires same-timing triggers alphabetically), so blocked
-- attempts on status/views/earnings are logged here instead of dying
-- silently in the later guards. Non-money columns (admin_notes, clip_url,
-- likes/comments are still refused by guard_direct_money_write) pass
-- through untouched, as do the refresh freshness stamps
-- (metrics_fetched_at / fetch_failure_count / last_fetch_error).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.guard_submission_direct_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_changed text[];
BEGIN
  IF current_setting('app.accounting_rpc', true) = 'on' THEN RETURN NEW; END IF;
  -- process-submission's pristine transition (see guard_accounting_write).
  IF OLD.status = 'pending' AND OLD.views = 0 AND OLD.earnings = 0 AND OLD.submitted_views = 0
    AND NEW.status = 'pending' AND NEW.submitted_views = NEW.views
    AND NEW.processed_assertion_hash IS NOT NULL
    AND NEW.processed_assertion_hash IS DISTINCT FROM OLD.processed_assertion_hash THEN
    RETURN NEW;
  END IF;
  IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id THEN v_changed := array_append(v_changed, 'campaign_id'); END IF;
  IF NEW.creator_id IS DISTINCT FROM OLD.creator_id THEN v_changed := array_append(v_changed, 'creator_id'); END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN v_changed := array_append(v_changed, 'status'); END IF;
  IF NEW.views IS DISTINCT FROM OLD.views THEN v_changed := array_append(v_changed, 'views'); END IF;
  IF NEW.earnings IS DISTINCT FROM OLD.earnings THEN v_changed := array_append(v_changed, 'earnings'); END IF;
  IF v_changed IS NOT NULL THEN
    -- admin_logs.admin_id is NOT NULL: unattributed (raw-SQL, no JWT)
    -- attempts are blocked without a log row rather than failing the
    -- whole statement on the log insert itself.
    IF auth.uid() IS NOT NULL THEN
      INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
      VALUES(auth.uid(), 'blocked_submission_write', 'submission', OLD.id,
        jsonb_build_object(
          'columns', to_jsonb(v_changed),
          'campaign_id_before', OLD.campaign_id, 'campaign_id_after', NEW.campaign_id,
          'creator_id_before', OLD.creator_id, 'creator_id_after', NEW.creator_id,
          'status_before', OLD.status, 'status_after', NEW.status,
          'views_before', OLD.views, 'views_after', NEW.views,
          'earnings_before', OLD.earnings, 'earnings_after', NEW.earnings));
    END IF;
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS accounting_audit_block_guard ON public.submissions;
CREATE TRIGGER accounting_audit_block_guard BEFORE UPDATE ON public.submissions
 FOR EACH ROW EXECUTE FUNCTION public.guard_submission_direct_write();

-- =====================================================================
-- I-DB-02: campaign_accepted_spend() missed creators with a final but
-- zero submissions — it drove off submission creators only. Drive it off
-- the UNION of submission creators and final users.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.campaign_accepted_spend(p_campaign uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT coalesce(sum(
   CASE WHEN fs.status IN ('approved','paid') THEN coalesce(fs.final_earnings, 0)
   ELSE coalesce(cs.creator_approved_sum, 0) END), 0)
 FROM (
   SELECT creator_id FROM public.submissions WHERE campaign_id = p_campaign
   UNION
   SELECT user_id FROM public.final_submissions WHERE campaign_id = p_campaign
 ) creators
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

-- =====================================================================
-- UNI-BIZ-03: one place that owns the campaign status flip, used by all
-- three RPCs that recompute spend (accounting_clip, accounting_review_final,
-- accounting_process_payout reject). Budget-hit completes the campaign and
-- marks it budget-driven; a reversal that drops spend below budget reopens
-- a budget-driven completion to active — and ONLY a budget-driven one.
-- End-date and manual completions (budget_completed = false) never reopen.
-- Callers must already hold the campaign row lock (all three RPCs do).
-- =====================================================================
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
    WHEN v_status = 'completed' AND v_budget_completed AND (v_end IS NULL OR v_end > now())
      THEN 'active'::public.campaign_status
    ELSE v_status END,
  budget_completed = CASE
    WHEN v_spent >= v_total THEN true
    WHEN v_status = 'completed' AND v_budget_completed AND (v_end IS NULL OR v_end > now())
      THEN false
    ELSE v_budget_completed END
 WHERE id = p_campaign;
END $$;
REVOKE ALL ON FUNCTION public.refresh_campaign_budget_status(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_campaign_budget_status(uuid) TO service_role;

-- =====================================================================
-- accounting_clip (UNI-BIZ-03 + FRAUD-1 + FRAUD-8).
-- Changes vs the live body (20261203120000_enterprise_qa_db_fixes.sql):
-- (a) approve: a second row for the same canonical video (any creator,
--     any campaign) can no longer be approved for payment — FRAUD-1's
--     money gate, behind process-submission's identical check.
-- (b) refresh: every refresh writes an admin_logs row (metrics_refresh);
--     a views jump >3x in one refresh also writes a metrics_spike log row,
--     notifies every admin, and flags the submission (metrics_flagged).
--     The refresh itself is never blocked — flag + log + notify only.
-- (c) spent/status recompute goes through refresh_campaign_budget_status,
--     so a reversal can reopen a budget-driven completion (UNI-BIZ-03).
-- Everything else is the live body, unchanged.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.accounting_clip(p_actor uuid, p_submission uuid, p_action text,
 p_views bigint DEFAULT NULL, p_reason text DEFAULT NULL, p_likes bigint DEFAULT NULL, p_comments bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.submissions; c public.campaigns; w public.wallets; f public.final_submissions;
 delta numeric := 0; earned numeric; spent numeric; creator_campaign_sum numeric;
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
 'reversed_earnings',CASE WHEN s.status='approved' AND p_action IN ('reject','delete','threshold') THEN s.earnings ELSE 0 END);
END $$;
REVOKE ALL ON FUNCTION public.accounting_clip(uuid,uuid,text,bigint,text,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_clip(uuid,uuid,text,bigint,text,bigint,bigint) TO service_role;

-- =====================================================================
-- accounting_request_payout (UNI-BIZ-01 / I-DB-01).
-- POLICY: the remainder stays payable. A partial campaign payout no
-- longer strands the rest: further campaign partials are allowed until
-- sum(paid campaign payouts) reaches final_earnings, and the
-- un-withdrawn remainder counts in global eligibility. The double-payment
-- guards stay: an open (pending/approved) payout still blocks any
-- overlapping request, and every request is capped by the remainder.
-- The three blocks are reconciled to agree on "same money" vs "remainder":
-- (a) payouts_one_campaign no longer includes 'paid' (see below);
-- (b) the RPC existence check now blocks only pending/approved overlaps,
--     and paid payouts are accounted for by the remainder cap instead;
-- (c) the final-status flip in accounting_process_payout leaves the final
--     'approved' until the remainder is fully paid (and this RPC accepts
--     a 'paid' final that still has a remainder — which also un-strands
--     the $90 / $26 legacy finals from the unicorn audit);
-- (d) the global branch sums per-final remainders instead of excluding
--     every campaign that ever had a payout.
-- Also fixed: the existence check used to fire before the balance check,
-- so an over-balance request reported "A payout already exists…". The
-- checks now run amount/eligibility FIRST, overlap LAST.
-- Everything else (FIN-02 scoping, H-17, min-views gate, disqualification)
-- is the live body, unchanged.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.accounting_request_payout(p_user uuid,p_amount numeric,p_method text,p_destination text,
 p_campaign uuid DEFAULT NULL,p_discord text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE w public.wallets; f public.final_submissions; p public.payouts; c public.campaigns; amount numeric; eligible numeric;
 paid_sum numeric; remainder numeric;
BEGIN
 IF p_campaign IS NOT NULL THEN SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE; END IF;
 SELECT * INTO w FROM public.wallets WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
 IF p_method NOT IN ('paypal','usdc_solana') OR p_destination IS NULL OR length(p_destination)>255 OR
 (p_method='paypal' AND p_destination !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') OR
 (p_method='usdc_solana' AND p_destination !~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') THEN RAISE EXCEPTION 'Invalid payout destination'; END IF;
 IF p_campaign IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.campaign_disqualifications WHERE user_id=p_user AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'You are disqualified from this campaign'; END IF;
  SELECT * INTO f FROM public.final_submissions WHERE user_id=p_user AND campaign_id=p_campaign FOR UPDATE;
  -- UNI-BIZ-01: a 'paid' final with an un-withdrawn remainder is still
  -- payable — the flip to 'paid' in accounting_process_payout now only
  -- happens when the remainder is fully paid, and legacy 'paid' finals
  -- with a remainder are accepted here on the same rule.
  IF NOT FOUND OR f.status NOT IN ('approved','paid') THEN RAISE EXCEPTION 'Final analytics approval required before payout'; END IF;
  -- Rule enforcement (server-side): the member's total approved views in
  -- this campaign (the admin-verified figure on the approved final) must
  -- reach the campaign's min_payout_views before a campaign payout
  -- unlocks. The UI hides the Request Payout button below the threshold,
  -- but the RPC must enforce it so a direct call cannot bypass it.
  IF coalesce(f.verified_views, 0) < coalesce(c.min_payout_views, 0) THEN
   RAISE EXCEPTION 'Total approved views are below the campaign minimum for payout'; END IF;
  -- E1: the payout amount is the amount REQUESTED (was: f.final_earnings,
  -- so a $0.01 request locked the whole final and partial payouts were
  -- impossible). The requested amount is capped by the UN-WITHDRAWN
  -- REMAINDER: asking for more than final_earnings minus already-paid
  -- campaign payouts is an over-balance request.
  SELECT coalesce(sum(pay.amount),0) INTO paid_sum FROM public.payouts pay
   WHERE pay.user_id=p_user AND pay.campaign_id=p_campaign AND pay.status='paid';
  remainder := coalesce(f.final_earnings,0) - paid_sum;
  amount:=round(p_amount,2);
  IF amount>remainder THEN RAISE EXCEPTION 'Insufficient available balance'; END IF;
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
  -- UNI-BIZ-01: global eligibility is the sum of the UN-WITHDRAWN
  -- remainders of the creator's approved/paid finals. A campaign with an
  -- open (pending/approved) payout is excluded entirely — its money is
  -- locked in that request — but a campaign whose payouts are all paid
  -- contributes its remainder instead of being excluded outright (the old
  -- rule excluded every campaign that ever had a payout, which stranded
  -- partial remainders from the global path too).
  SELECT coalesce(sum(greatest(0, coalesce(fs.final_earnings,0) - coalesce(cp.paid_sum,0))),0) INTO eligible
  FROM public.final_submissions fs
  LEFT JOIN (
   -- 42702: qualify the column (pay.amount). The bare sum(amount) is
   -- ambiguous here because this function declares an `amount` variable —
   -- the same trap the 2026-12-03 QA fix caught in the statement below.
   SELECT campaign_id, coalesce(sum(pay.amount),0) AS paid_sum FROM public.payouts pay
   WHERE pay.user_id=p_user AND pay.campaign_id IS NOT NULL AND pay.status IN ('pending','approved','paid')
   GROUP BY campaign_id
  ) cp ON cp.campaign_id = fs.campaign_id
  WHERE fs.user_id=p_user AND fs.status IN ('approved','paid')
   AND NOT EXISTS(SELECT 1 FROM public.payouts WHERE user_id=p_user AND campaign_id=fs.campaign_id AND status IN ('pending','approved'));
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
 -- UNI-BIZ-01 (masked error): the overlap check runs AFTER the amount /
 -- eligibility checks, so an over-balance request reports 'Insufficient
 -- available balance' instead of 'A payout already exists…'. B-BE-11
 -- still holds: 'rejected' never blocks a new request; only an OPEN
 -- (pending/approved) payout overlaps. A 'paid' campaign payout no longer
 -- blocks a further partial for the same campaign.
 IF EXISTS(SELECT 1 FROM public.payouts WHERE user_id=p_user AND
 ((campaign_id IS NOT DISTINCT FROM p_campaign AND status IN ('pending','approved'))
 OR (status IN ('pending','approved') AND (p_campaign IS NULL OR campaign_id IS NULL)))) THEN
 RAISE EXCEPTION 'A payout already exists for this campaign or overlaps an active global request'; END IF;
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

-- UNI-BIZ-01 (a): the one-campaign unique index must stop including
-- 'paid', or a second campaign payout can never be inserted however much
-- remainder is left. Pending/approved are still unique per campaign.
DROP INDEX IF EXISTS public.payouts_one_campaign;
CREATE UNIQUE INDEX payouts_one_campaign ON public.payouts(user_id, campaign_id)
  WHERE campaign_id IS NOT NULL AND status IN ('pending','approved');

-- =====================================================================
-- accounting_process_payout (A-ARCH-05 + UNI-BIZ-01 + UNI-BIZ-03).
-- Changes vs the live body:
-- (a) A-ARCH-05: 'paid' requires an external payment reference (PayPal
--     payout-batch id / transaction hash / payment note), new parameter
--     p_reference. It is stored on the payout row and in the admin log.
--     Existing paid rows are untouched (they show up in the
--     paid_payouts_missing_reference view below as no-reference).
-- (b) UNI-BIZ-01 (c): the final flips to 'paid' ONLY when the cumulative
--     paid campaign payouts reach final_earnings. While a remainder is
--     left, the final stays 'approved' so the remainder can be requested.
-- (c) UNI-BIZ-03: the reject path recomputes spend through
--     refresh_campaign_budget_status, so a rejection that frees budget
--     can reopen a budget-driven completion.
-- Everything else is the live body, unchanged.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.accounting_process_payout(p_actor uuid,p_payout uuid,p_action text,p_notes text DEFAULT NULL,p_reference text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.payouts; w public.wallets; f public.final_submissions; reserved numeric; accepted numeric; entitlement numeric;
 v_paid_sum numeric; v_final_earnings numeric;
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
 -- A-ARCH-05: "paid" is no longer a self-asserted flag — the admin must
 -- record where the money actually went. The reference is stored on the
 -- payout row (payouts.payment_reference).
 IF p_action='paid' AND (p_reference IS NULL OR btrim(p_reference)='') THEN
  RAISE EXCEPTION 'Payment reference is required to mark a payout paid';
 END IF;
 SELECT coalesce(sum(coalesce(reserved_amount,amount)),0) INTO reserved FROM public.payouts WHERE user_id=p.user_id AND status IN ('pending','approved');
 IF coalesce(p.reserved_amount,p.amount)<>p.amount OR w.locked_earnings<p.amount OR w.locked_earnings<reserved THEN
  RAISE EXCEPTION 'Insufficient locked funds: full payout and other payout reservations must be covered. Nothing was marked paid; reconcile the wallet first'; END IF;
 PERFORM set_config('app.accounting_rpc','on',true);
 IF p_action='approve' THEN UPDATE public.payouts SET status='approved',admin_notes=p_notes WHERE id=p.id;
 ELSIF p_action='paid' THEN
  UPDATE public.wallets SET locked_earnings=locked_earnings-p.amount,paid_balance=paid_balance+p.amount WHERE id=w.id;
  UPDATE public.payouts SET status='paid',reserved_amount=0,processed_at=now(),admin_notes=p_notes,payment_reference=p_reference WHERE id=p.id;
  -- UNI-BIZ-01 (c): flip the final to 'paid' only when the remainder is
  -- fully paid. A partial leaves the final 'approved' so the remainder
  -- stays requestable (accounting_request_payout accepts 'approved' and
  -- legacy 'paid' finals with a remainder alike).
  IF p.campaign_id IS NOT NULL THEN
   SELECT coalesce(sum(pay.amount),0) INTO v_paid_sum FROM public.payouts pay
    WHERE pay.user_id=p.user_id AND pay.campaign_id=p.campaign_id AND pay.status='paid';
   SELECT final_earnings INTO v_final_earnings FROM public.final_submissions
    WHERE user_id=p.user_id AND campaign_id=p.campaign_id;
   IF v_paid_sum >= coalesce(v_final_earnings,0) THEN
    UPDATE public.final_submissions SET status='paid',paid_at=now()
     WHERE user_id=p.user_id AND campaign_id=p.campaign_id AND status='approved';
   END IF;
  END IF;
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
   -- Accepted-only spend (B-05) through the shared helper, so a reviewed
   -- final for another creator keeps its reviewed figure — and a
   -- rejection that frees budget can reopen a budget-driven completion
   -- (UNI-BIZ-03).
   PERFORM public.refresh_campaign_budget_status(p.campaign_id);
  END IF;
  UPDATE public.payouts SET status='rejected',reserved_amount=0,processed_at=NULL,admin_notes=p_notes WHERE id=p.id;
 END IF;
 -- B-BE-10: 'reject' writes 'payout_rejected' (the type the UI expects),
 -- not 'payout_reject'.
 INSERT INTO public.notifications(user_id,type,title,message,related_id) VALUES(p.user_id,CASE WHEN p_action='reject' THEN 'payout_rejected' ELSE 'payout_'||p_action END,
 CASE p_action WHEN 'paid' THEN 'Payout Sent' WHEN 'approve' THEN 'Payout Approved' ELSE 'Payout Rejected' END,
 CASE p_action WHEN 'paid' THEN 'Your payout of $'||p.amount||' has been marked sent.'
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
   'notes', p_notes, 'payment_reference', p_reference)));
 RETURN jsonb_build_object('success',true,'status',CASE p_action WHEN 'approve' THEN 'approved' WHEN 'paid' THEN 'paid' ELSE 'rejected' END);
END $$;
REVOKE ALL ON FUNCTION public.accounting_process_payout(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_process_payout(uuid,uuid,text,text,text) TO service_role;
-- The old 4-argument signature is a different function in Postgres (it
-- would still be callable and would bypass the payment-reference check),
-- so it is dropped: only the 5-argument form remains.
DROP FUNCTION IF EXISTS public.accounting_process_payout(uuid,uuid,text,text);

-- A-ARCH-05: reconciliation view — paid payouts with no external payment
-- reference. Existing paid rows (marked before this batch) are listed
-- here as no-reference; they are flagged, not rewritten.
CREATE OR REPLACE VIEW public.paid_payouts_missing_reference AS
SELECT p.id, p.user_id, p.campaign_id, p.amount, p.payout_method, p.payout_email,
 p.status, p.processed_at, p.created_at
FROM public.payouts p
WHERE p.status = 'paid' AND (p.payment_reference IS NULL OR btrim(p.payment_reference) = '');
GRANT SELECT ON public.paid_payouts_missing_reference TO authenticated;

-- =====================================================================
-- accounting_review_final (UNI-BIZ-03 only).
-- Change vs the live body: the spend recompute goes through
-- refresh_campaign_budget_status, so rejecting a final (which releases
-- its baseline from spend) can reopen a budget-driven completion.
-- Everything else is the live body, unchanged.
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
 -- pre-review clip sum. UNI-BIZ-03: the helper also reopens a
 -- budget-driven completion when the review releases spend below budget.
 PERFORM public.refresh_campaign_budget_status(c.id);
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

-- =====================================================================
-- UNI-BIZ-04: a final insert with fewer than 3 video links used to leak
-- the raw Postgres 23502 ("null value in column video_link_3 violates
-- not-null constraint"). The BEFORE INSERT trigger below raises a clean
-- validation message instead. INSERT-only: resubmits update the existing
-- row and are unaffected.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.guard_final_video_links() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP = 'INSERT' THEN
  IF NEW.video_link_1 IS NULL OR btrim(NEW.video_link_1) = ''
   OR NEW.video_link_2 IS NULL OR btrim(NEW.video_link_2) = ''
   OR NEW.video_link_3 IS NULL OR btrim(NEW.video_link_3) = '' THEN
   RAISE EXCEPTION 'Please provide all three video links for the final submission';
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_final_video_links_required ON public.final_submissions;
CREATE TRIGGER trg_final_video_links_required BEFORE INSERT ON public.final_submissions
 FOR EACH ROW EXECUTE FUNCTION public.guard_final_video_links();

-- =====================================================================
-- I-DB-03: legacy over-budget spend (Hh, cs2) is live and payable. No
-- money is clawed back and no wallet balance is changed here — this is an
-- audit-trail note only, plus the "Over budget (legacy)" flag in the admin
-- UI. Honor vs reconcile is Ramon's business decision.
-- =====================================================================
INSERT INTO public.admin_logs(admin_id, action, target_type, target_id, details)
SELECT (SELECT user_id FROM public.user_roles WHERE role = 'admin' ORDER BY user_id LIMIT 1),
 'over_budget_legacy', 'campaign', c.id,
 jsonb_build_object(
  'name', c.name, 'total_budget', c.total_budget, 'spent_budget', c.spent_budget,
  'note', 'Legacy accepted spend exceeds the campaign budget. No money was clawed back and no wallet balance was changed. Needs a business decision: honor vs reconcile.')
FROM public.campaigns c
WHERE c.spent_budget > c.total_budget
 AND EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin')
 AND NOT EXISTS (
  SELECT 1 FROM public.admin_logs a
  WHERE a.action = 'over_budget_legacy' AND a.target_type = 'campaign' AND a.target_id = c.id);
