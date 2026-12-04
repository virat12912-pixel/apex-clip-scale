// reconcile-ledger — scheduled ledger reconciliation (A-OBS-05).
//
// Thin wrapper over the run_reconciliation() RPC (migration
// 20261204040000): wallets vs accepted earnings, stored campaign spend
// vs computed accepted spend, paid balances vs paid payouts. The RPC
// writes reconciliation_runs and notifies all admins on any non-zero
// drift. This function records the run in job_runs and returns the
// RPC result.
//
// Called by the daily pg_cron job (x-scheduler-token) or manually by
// an admin.
//
// verify_jwt = false in config.toml: authentication is in code here
// (authenticateRequest + scheduler token, admin-only), like every
// other function.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, jsonResponse } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { isAdminAuth, isSchedulerToken, recordJobRun } from "../_shared/scheduler-auth.ts";

const log = createLogger("reconcile-ledger");

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  // Auth (B-12): the pg_cron scheduler token, or an admin /
  // platform_admin JWT.
  const viaScheduler = isSchedulerToken(req);
  let adminId: string | null = null;
  if (!viaScheduler) {
    const auth = await authenticateRequest(req);
    if (auth && !auth.banned && (await isAdminAuth(auth))) adminId = auth.user.id;
  }
  if (!viaScheduler && !adminId) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.rpc("run_reconciliation");
  if (error || !data) {
    log.error("run_reconciliation failed", { detail: error?.message ?? "no result" });
    await recordJobRun(supabase, "reconcile-ledger", {
      triggeredBy: viaScheduler ? "scheduler" : "manual",
      triggeredByUserId: adminId,
      status: "failed",
      errors: 1,
      details: { error: error?.message ?? "no result" },
    });
    return jsonResponse({ error: "Reconciliation failed" }, 500, corsHeaders);
  }

  const result = data as { status?: string; wallet_drift?: number; campaign_drift?: number; paid_drift?: number };
  await recordJobRun(supabase, "reconcile-ledger", {
    triggeredBy: viaScheduler ? "scheduler" : "manual",
    triggeredByUserId: adminId,
    status: result.status === "clean" ? "completed" : "failed",
    errors: result.status === "clean" ? 0 : 1,
    details: { status: result.status, wallet_drift: result.wallet_drift, campaign_drift: result.campaign_drift, paid_drift: result.paid_drift },
  });

  log.info("reconcile-ledger finished", { status: result.status });
  return jsonResponse({ success: true, reconciliation: result }, 200, corsHeaders);
});
