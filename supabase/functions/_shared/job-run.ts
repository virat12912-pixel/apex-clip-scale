// Unicorn audit background processing (A-BG-01..06, F-NEW-01/07, I-DB-05).
// Pure helpers shared by update-all-views and the vitest suite — no I/O
// here, so the caller contract is testable without a live database.

export type RefreshScopeKind = "campaign" | "user" | "all";

export interface ParsedRefreshScope {
  ok: true;
  campaignId: string | null;
  userId: string | null;
  scope: RefreshScopeKind;
  resumeRunId: string | null;
  /** Max rows this invocation processes; hitting it ends the run partial. */
  limit: number;
}

export type ScopeParseError = { ok: false; status: number; error: string };

const UUID_RE = /^[0-9a-f-]{36}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * Caller contract for update-all-views (F-NEW-01 / F-NEW-07):
 * - a run needs campaign_id, user_id, or scope:"all";
 * - scope:"all" (every campaign) is cron-only — an admin JWT may refresh
 *   one campaign (or one creator) at a time, never the whole platform;
 * - resume_run_id continues a partial run from its persisted cursor.
 * A body with neither scope is rejected (400) instead of running globally.
 */
export function parseRefreshScope(
  body: unknown,
  trustedCron: boolean,
): ParsedRefreshScope | ScopeParseError {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const campaignId = typeof b.campaign_id === "string" && b.campaign_id ? b.campaign_id : null;
  const userId = typeof b.user_id === "string" && b.user_id ? b.user_id : null;
  const scopeAll = b.scope === "all";
  const resumeRunId = isUuid(b.resume_run_id) ? (b.resume_run_id as string) : null;
  const rawLimit = typeof b.limit === "number" && Number.isFinite(b.limit) ? Math.floor(b.limit) : 100;
  const limit = Math.min(200, Math.max(1, rawLimit));

  if (scopeAll && !trustedCron) {
    return { ok: false, status: 403, error: "scope \"all\" is only available to the scheduled cron caller." };
  }
  if (scopeAll) {
    return { ok: true, campaignId: null, userId: null, scope: "all", resumeRunId, limit };
  }
  if (!campaignId && !userId) {
    return {
      ok: false,
      status: 400,
      error: "campaign_id (or user_id) is required — global view refresh is disabled. Refresh one campaign at a time.",
    };
  }
  if ((campaignId && !isUuid(campaignId)) || (userId && !isUuid(userId))) {
    return { ok: false, status: 400, error: "campaign_id / user_id must be a valid UUID." };
  }
  return {
    ok: true,
    campaignId,
    userId,
    scope: campaignId ? "campaign" : "user",
    resumeRunId,
    limit,
  };
}

export type RunStatus = "completed" | "partial" | "failed";

/**
 * Honest run reporting (A-BG-01): a run is 'completed' only when every
 * in-scope row was processed AND none errored. A timed-out tail, any
 * error, or a crash is 'partial' / 'failed' — never success.
 */
export function computeRunStatus(args: {
  total: number;
  processed: number;
  errors: number;
  timedOut: boolean;
  crashed?: boolean;
}): RunStatus {
  if (args.crashed) return "failed";
  if (args.timedOut || args.processed < args.total || args.errors > 0) return "partial";
  return "completed";
}

/**
 * Monotonicity (A-BG-04): a fetch that STARTED before the stored
 * metrics_fetched_at is stale — a slower earlier fetch must not
 * overwrite a newer one. Equal timestamps are not stale.
 */
export function isStaleFetch(
  storedFetchedAt: string | null | undefined,
  fetchStartedAt: Date,
): boolean {
  if (!storedFetchedAt) return false;
  const stored = new Date(storedFetchedAt).getTime();
  if (Number.isNaN(stored)) return false;
  return stored > fetchStartedAt.getTime();
}

/** Dead-letter threshold (A-BG-05): 3 consecutive fetch failures. */
export const DEAD_LETTER_THRESHOLD = 3;

export function shouldDeadLetter(consecutiveFailures: number): boolean {
  return consecutiveFailures >= DEAD_LETTER_THRESHOLD;
}

/** Provenance (A-BG-06): one string for the run record + admin_logs. */
export function triggeredByLabel(trustedCron: boolean, adminUserId: string | null): string {
  if (trustedCron) return "cron";
  return adminUserId ? `admin:${adminUserId}` : "manual";
}

/** Stable idempotency key for one logical notification (A-BG-02). */
export function buildIdempotencyKey(
  origin: string,
  userId: string,
  type: string,
  relatedId: string,
): string {
  return `${origin}:${userId}:${type}:${relatedId}`;
}
