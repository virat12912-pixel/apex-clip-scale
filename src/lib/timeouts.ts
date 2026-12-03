/**
 * Bounded waits for the slow platform-fetch paths (B-CRIT-01, B-ADMIN-03).
 *
 * A real Instagram views fetch takes ~39s and a failed one up to ~84s
 * (QA E5), so these deadlines are deliberately generous — they exist to
 * guarantee the UI always resolves with a result, never to cut off a
 * healthy fetch. All three are passed to `supabase.functions.invoke`
 * as its native `timeout` option (AbortController-based).
 */

/** One views-fetch attempt in the submit / reprocess path. */
export const SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS = 60_000;
/** Max fetch attempts per clip in the submit / reprocess path. */
export const SUBMIT_FETCH_MAX_ATTEMPTS = 2;
/** The process-submission call after views are fetched. */
export const SUBMIT_PROCESS_TIMEOUT_MS = 60_000;
/** The admin global / per-clip views refresh (60–90s server-side). */
export const REFRESH_VIEWS_TIMEOUT_MS = 120_000;
