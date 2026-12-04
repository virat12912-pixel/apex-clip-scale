-- Unicorn audit fixes — rate limits + session revocation (2026-12-04).
--
-- FRAUD-4: no rate limit on submission inserts (audit: 20/20 inserts in
-- 18.5s, 0x429). Submission inserts go direct via PostgREST, so the cap
-- is enforced in the DB, not in an edge function: a BEFORE INSERT trigger
-- rejects inserts above 10 per rolling 60s per creator with a clean
-- message (PostgREST surfaces trigger exceptions as HTTP 400).
--   - Per-creator advisory lock serializes concurrent inserts for one
--     creator inside the transaction, so the count check is exact under
--     a burst (no check-then-insert race).
--   - service_role callers (admin tooling, edge functions) and direct-SQL
--     sessions (no JWT context) are exempt — the cap targets
--     end-user PostgREST inserts only.
--
-- UNI-D-02 / FR-NEW-2: see guard_submission_session() below (added after
-- the live session-row probe; kept as a separate trigger so each guard
-- can be dropped independently).

-- ─── FRAUD-4: submission insert burst cap ───────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_submission_insert_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text;
  v_recent integer;
BEGIN
  -- Only end-user PostgREST inserts are capped.
  BEGIN
    v_role := coalesce((current_setting('request.jwt.claims', true)::jsonb)->>'role', '');
  EXCEPTION WHEN OTHERS THEN
    v_role := '';
  END;
  IF v_role IN ('service_role', '') THEN
    RETURN NEW;
  END IF;

  -- Serialize inserts for this creator so concurrent bursts cannot all
  -- observe a stale count (lock is released at transaction end).
  PERFORM pg_advisory_xact_lock(hashtext('submission-rate:' || NEW.creator_id::text));

  SELECT count(*) INTO v_recent
    FROM public.submissions
   WHERE creator_id = NEW.creator_id
     AND created_at > now() - interval '60 seconds';

  IF v_recent >= 10 THEN
    RAISE EXCEPTION 'Too many submissions. Please wait a moment and try again.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_submission_insert_rate ON public.submissions;
CREATE TRIGGER trg_submission_insert_rate
  BEFORE INSERT ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_insert_rate();

-- ─── UNI-D-02 / FR-NEW-2: reject inserts from signed-out sessions ───────
-- PostgREST validates the JWT cryptographically (signature + expiry) but
-- never consults GoTrue's session store, so a token stays usable for
-- PostgREST writes until its 300s expiry even after logout (verified
-- live 2026-12-04: logout 204, then POST /submissions 201 with the dead
-- token; GoTrue itself 403s the same token as session_not_found, and
-- PostgREST 401s it only after expiry, PGRST303 "JWT expired").
-- GoTrue deletes the auth.sessions row on logout (verified live: 1 row
-- before logout, 0 after), so this trigger closes the window for the
-- common single-session case: an insert is rejected unless the caller
-- still has a live session row. A caller signed in on another device
-- still has a session row, so their token keeps working there — that is
-- correct, not a bypass: they are still signed in.
--   - service_role callers and direct-SQL sessions are exempt (same as
--     the rate guard above).
--   - Fail OPEN on any lookup error: a broken session check must never
--     block legitimate submissions; the 300s JWT expiry remains the
--     backstop. (If this ever fails open in production, the insert still
--     succeeds — the failure mode is the old behaviour, not an outage.)
--   - Residual: other PostgREST writes (e.g. profile updates) with a
--     dead token inside the 300s window are NOT covered — only submission
--     inserts are, because that is the money-row path the audit proved.
CREATE OR REPLACE FUNCTION public.guard_submission_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text;
  v_uid uuid;
  v_has_session boolean;
BEGIN
  BEGIN
    v_role := coalesce((current_setting('request.jwt.claims', true)::jsonb)->>'role', '');
  EXCEPTION WHEN OTHERS THEN
    v_role := '';
  END;
  IF v_role IN ('service_role', '') THEN
    RETURN NEW;
  END IF;

  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT EXISTS(
      SELECT 1 FROM auth.sessions
       WHERE user_id = v_uid
         AND (not_after IS NULL OR not_after > now())
    ) INTO v_has_session;
  EXCEPTION WHEN OTHERS THEN
    -- Fail open: never block a legitimate insert on a lookup error.
    RETURN NEW;
  END;

  IF NOT v_has_session THEN
    RAISE EXCEPTION 'Session expired. Please sign in again.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_submission_session ON public.submissions;
CREATE TRIGGER trg_submission_session
  BEFORE INSERT ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_session();
