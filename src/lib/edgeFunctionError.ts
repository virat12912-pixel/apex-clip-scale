/**
 * Extract the real server error message from a failed edge-function call
 * (B-ADMIN-02).
 *
 * `supabase.functions.invoke` returns `{ data: null, error }` on a
 * non-2xx response, and the error is a `FunctionsHttpError` whose
 * `.message` is the generic "Edge Function returned a non-2xx status
 * code" — the server's own `{ error: "..." }` body is never surfaced.
 * That generic string is what the admin payout UI used to toast when a
 * payout action failed. The body lives unconsumed on
 * `error.context` (the Response), so read it here first; only fall back
 * to the generic message when there is genuinely no server message.
 *
 * Never returns raw Postgres internals: a body that still looks like a
 * database error is replaced with a safe generic message.
 */
function isSafeMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return !(
    lower.includes("duplicate key") ||
    lower.includes("violates unique constraint") ||
    lower.includes("violates foreign key") ||
    lower.includes("violates check constraint") ||
    lower.includes("permission denied") ||
    lower.includes("row-level security")
  );
}

function pickFromBody(body: unknown): string | null {
  if (typeof body === "string" && body.trim()) return body.trim();
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    for (const key of ["error", "message", "detail"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

export async function extractEdgeFunctionError(
  error: unknown,
  data?: unknown,
): Promise<string> {
  const fromData = pickFromBody(data);
  if (fromData && isSafeMessage(fromData)) return fromData;

  const err = error as
    | { message?: string; context?: unknown }
    | null
    | undefined;

  // FunctionsHttpError carries the unconsumed Response on `.context`.
  const context = err?.context as
    | { json?: () => Promise<unknown>; text?: () => Promise<string>; status?: number }
    | undefined;
  if (context && typeof context.json === "function") {
    try {
      const body = await context.json();
      const message = pickFromBody(body);
      if (message && isSafeMessage(message)) return message;
      if (message) return "The server rejected this request. Please try again.";
    } catch {
      // Body already consumed or not JSON — fall through to the message.
    }
  } else if (context && typeof context.text === "function") {
    try {
      const text = await context.text();
      if (text.trim() && isSafeMessage(text.trim())) return text.trim();
    } catch {
      // Ignore — fall through.
    }
  }

  const message = typeof err?.message === "string" ? err.message : "";
  if (message && !message.includes("non-2xx")) return message;
  return "The server returned an error. Please try again.";
}

/** Synchronous best-effort version for call sites that cannot await. */
export function extractEdgeFunctionErrorSync(error: unknown, data?: unknown): string {
  const fromData = pickFromBody(data);
  if (fromData && isSafeMessage(fromData)) return fromData;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  if (message && !message.includes("non-2xx")) return message;
  return "The server returned an error. Please try again.";
}
