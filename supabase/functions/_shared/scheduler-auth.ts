// _shared/scheduler-auth.ts — authorization primitives + run history
// for the scheduled ops functions (health-check, scraper-health-probe,
// reconcile-ledger, backup-database).
//
// Two caller shapes, both deliberate:
//   1. The pg_cron jobs call with `x-scheduler-token: <SCHEDULER_TOKEN>`
//      (project secret, set via the Management API; never in the repo).
//   2. A human calls with their JWT. backup-database and
//      reconcile-ledger require an admin / platform_admin JWT;
//      health-check and scraper-health-probe accept any authenticated
//      (non-banned) user, but their force_fail test hooks stay
//      admin-only.
//
// The JWT check lives in each function's own index.ts — it calls
// authenticateRequest(req) directly — because the CI auth check
// (scripts/check-edge-auth.mjs, audit B-12) verifies per-file that
// every function authenticates in code. A shared wrapper that hid
// the call would pass the runtime but fail the check, and the check
// exists precisely so a forgotten auth call is caught. This module
// only holds the two pieces that are safe to share: the scheduler
// token compare and the admin-role check on an already-authenticated
// caller. The scheduler token is compared with timingSafeEqualString
// (audit L-06). No other caller shape is accepted.

import {
  hasRole,
  timingSafeEqualString,
  type AuthContext,
  type Client,
} from "./security.ts";

/** True when the request carries the correct pg_cron scheduler token. */
export function isSchedulerToken(req: Request): boolean {
  const token = req.headers.get("x-scheduler-token");
  const expected = Deno.env.get("SCHEDULER_TOKEN");
  return !!token && !!expected && timingSafeEqualString(token, expected);
}

/** True when an already-authenticated caller holds admin or
 *  platform_admin. Takes the AuthContext from authenticateRequest. */
export async function isAdminAuth(auth: AuthContext): Promise<boolean> {
  return (
    (await hasRole(auth.serviceClient, auth.user.id, "admin")) ||
    (await hasRole(auth.serviceClient, auth.user.id, "platform_admin"))
  );
}

/** Write one row to the sibling background-processing workstream's
 *  job_runs table, so scheduled ops runs share its run history (the
 *  observability floor: one job_runs table, not one per workstream).
 *  Never throws — a failed history write must not fail the run. */
export async function recordJobRun(
  serviceClient: Client,
  kind: string,
  opts: {
    triggeredBy: string;
    triggeredByUserId?: string | null;
    status: "completed" | "failed";
    errors?: number;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await serviceClient.from("job_runs").insert({
      kind,
      scope: "global",
      triggered_by: opts.triggeredBy,
      triggered_by_user_id: opts.triggeredByUserId ?? null,
      status: opts.status,
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      total: 1,
      processed: 1,
      updated: 0,
      skipped: 0,
      errors: opts.errors ?? 0,
      details: opts.details ?? {},
    });
  } catch {
    // History is best-effort; the run's own tables are the record.
  }
}
