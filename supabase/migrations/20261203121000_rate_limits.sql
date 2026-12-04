-- Wave 2: DB-backed rate limiter (V2 / V-SEC-3).
--
-- The rate_limits table + check_rate_limit RPC were created live by the
-- wave-2 edge agent but in NO migration file. This file records the exact
-- live DDL (read back from pg_tables / pg_proc / pg_class on
-- 2026-12-03) so a future project recreate keeps the limiter.
-- DO NOT re-apply against the live project: it is already live there.
-- Table shape (verified live 2026-12-03):
--   key text PRIMARY KEY, window_start timestamptz NOT NULL,
--   count integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now().
-- RLS is ENABLED with no policies: only the SECURITY DEFINER RPC below
-- touches the table (edge functions call it via the service-role client).

CREATE TABLE IF NOT EXISTS public.rate_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- Match the live grants (full table privileges to anon / authenticated /
-- service_role; RLS with no policies still blocks direct access).
GRANT ALL ON TABLE public.rate_limits TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer DEFAULT 60)
 RETURNS TABLE(allowed boolean, retry_after_seconds integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_start timestamptz;
  v_count integer;
  v_allowed boolean;
  v_retry integer;
BEGIN
  p_limit := GREATEST(p_limit, 1);
  p_window_seconds := GREATEST(p_window_seconds, 1);
  DELETE FROM public.rate_limits
   WHERE window_start < v_now - make_interval(secs => p_window_seconds);
  INSERT INTO public.rate_limits(key, window_start, count, updated_at)
  VALUES (p_key, v_now, 1, v_now)
  ON CONFLICT (key) DO UPDATE SET
    window_start = CASE WHEN rate_limits.window_start <= v_now - make_interval(secs => p_window_seconds)
                        THEN v_now ELSE rate_limits.window_start END,
    count = CASE WHEN rate_limits.window_start <= v_now - make_interval(secs => p_window_seconds)
                 THEN 1 ELSE rate_limits.count + 1 END,
    updated_at = v_now
  RETURNING rate_limits.window_start, rate_limits.count INTO v_start, v_count;
  v_allowed := v_count <= p_limit;
  IF v_allowed THEN
    v_retry := 0;
  ELSE
    v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_start + make_interval(secs => p_window_seconds) - v_now)))::integer);
  END IF;
  RETURN QUERY SELECT v_allowed, v_retry;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO anon, authenticated, service_role;
