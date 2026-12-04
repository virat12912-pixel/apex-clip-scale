/**
 * Security utility to map technical errors to user-friendly messages.
 * This prevents information disclosure through error messages.
 */

export function mapErrorToUserMessage(error: unknown): string {
  if (!error) {
    return "An unexpected error occurred. Please try again.";
  }

  const errorObj = error as { code?: string; message?: string };
  const code = errorObj.code;
  const message = errorObj.message?.toLowerCase() || "";
  const rawMessage = errorObj.message || "";

  // B-MED-01: a duplicate clip must never leak the raw Postgres
  // constraint name ("duplicate key value violates unique constraint
  // "submissions_one_active_clip_per_creator"") to the creator. The
  // insert path wraps the raw message, so match on the constraint name
  // (and on the generic 23505 code for the submissions table) anywhere
  // in the string, not just on `code`.
  // FR-NEW-5: a duplicate final must never leak the raw Postgres
  // constraint name to the creator — same class as B-MED-01, but the
  // message names the final, not the clip. Matches on the table name
  // in the message (the constraint name varies by migration) as well
  // as on the 23505 code for a final_submissions insert.
  if (
    (message.includes("violates unique constraint") ||
      message.includes("duplicate key value")) &&
    message.includes("final_submissions")
  ) {
    return "This final was already submitted.";
  }

  if (
    rawMessage.includes("submissions_one_active_clip_per_creator") ||
    message.includes("submissions_one_active_clip_per_creator") ||
    (code === "23505" && message.includes("submission"))
  ) {
    return "This clip was already submitted.";
  }

  // Double-mapping guard: the submit flow maps a raw error to a friendly
  // message, wraps it ("Could not save <url>: <friendly> ...") and throws
  // — and the UI maps the thrown error AGAIN. The friendly text matches
  // no raw-error branch above, so without these the user saw the generic
  // "An error occurred" banner for a duplicate (Ramon, 2026-12-04: a
  // re-submit of a caption-rule clip showed the generic banner instead
  // of the specific reason). A message that already carries one of the
  // specific user-facing sentences passes through verbatim.
  if (
    message.includes("this clip was already submitted") ||
    message.includes("this clip has already been processed")
  ) {
    return "This clip was already submitted.";
  }

  if (message.includes("this final was already submitted")) {
    return "This final was already submitted.";
  }

  // Same double-mapping guard for the ownership sentence: it is already
  // the exact user-facing message, so return it (from the sentence
  // start, dropping any "Could not save <url>:" wrapper around it).
  const ownershipIdx = message.indexOf("this video is from @");
  if (ownershipIdx >= 0) {
    return rawMessage.slice(ownershipIdx);
  }

  // Earning cap (Ramon, 2026-12-04): the cap sentences are already the
  // exact user-facing message (from the DB trigger, process-submission,
  // or the approve RPC), so pass them through verbatim from the sentence
  // start, dropping any "Could not save <url>:" wrapper around them.
  const capIdx = Math.max(
    message.indexOf("you have reached the earning cap"),
    message.indexOf("this clip would earn more than"),
    message.indexOf("creator has reached the earning cap"),
  );
  if (capIdx >= 0) {
    return rawMessage.slice(capIdx);
  }

  // Any other unique-violation text that slipped through wrapped in a
  // longer message: never show the constraint internals.
  if (
    message.includes("duplicate key value violates unique constraint") ||
    message.includes("violates unique constraint")
  ) {
    return "This record already exists.";
  }

  // Database constraint violations
  if (code === "23505") {
    return "This record already exists.";
  }
  
  if (code === "23503") {
    return "This operation references data that doesn't exist.";
  }

  if (code === "23502") {
    return "Required information is missing.";
  }

  // Permission errors
  if (code === "42501" || message.includes("permission denied")) {
    return "You don't have permission to perform this action.";
  }

  // RLS policy violations
  if (
    message.includes("rls") ||
    message.includes("row-level security") ||
    message.includes("policy")
  ) {
    return "You don't have permission to perform this action.";
  }

  // Authentication errors
  if (message.includes("not authenticated") || message.includes("unauthenticated")) {
    return "Please sign in to continue.";
  }

  if (message.includes("invalid login") || message.includes("invalid password")) {
    return "Invalid email or password.";
  }

  if (message.includes("email already") || message.includes("user already")) {
    return "An account with this email already exists.";
  }

  // Rate limiting
  if (message.includes("rate limit") || message.includes("too many")) {
    return "Too many requests. Please try again later.";
  }

  // Network errors
  if (message.includes("network") || message.includes("fetch")) {
    return "Network error. Please check your connection.";
  }

  // Validation errors (keep these somewhat specific but safe)
  if (message.includes("invalid") && message.includes("email")) {
    return "Please enter a valid email address.";
  }

  if (message.includes("invalid") && message.includes("url")) {
    return "Please enter a valid URL.";
  }

  // Generic fallback - never expose technical details
  return "An error occurred. Please try again.";
}

/**
 * Log error details for debugging (only in development)
 */
export function logError(context: string, error: unknown): void {
  if (import.meta.env.DEV) {
    console.error(`[${context}]`, error);
    return;
  }
  // A-OBS-03: in production the error is reported to the backend
  // (report-frontend-error edge function -> frontend_errors table,
  // admin-visible). Fire-and-forget: reporting must never throw, block,
  // or change the caller's flow, and in tests (DEV) nothing is sent.
  // The call is dynamic-imported so logError stays usable from modules
  // that load before the Supabase client is configured.
  try {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    void import("@/integrations/supabase/client")
      .then(({ supabase }) =>
        supabase.functions.invoke("report-frontend-error", {
          body: {
            message: `[${context}] ${message}`,
            context,
            stack,
            url: typeof window !== "undefined" ? window.location.pathname : undefined,
          },
        }),
      )
      .catch(() => undefined);
  } catch {
    // Reporting must never break the app.
  }
}
