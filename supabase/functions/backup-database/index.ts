// backup-database — scheduled logical backup (A-OBS-01).
//
// PITR is off and no platform backup is listed for this project
// (backups endpoint: pitr_enabled false, backups []). PITR is a
// $100/mo paid add-on that needs Ramon's billing decision, so until
// then this is the backup: a daily JSON export of every public table
// into the private `backups` storage bucket, with a database_backups
// run row (per-table counts, storage path, status).
//
// The export reads each table in ONE select (PostgREST caps at 1,000
// rows) and FAILS LOUDLY if any table exceeds that — a silently
// truncated backup is worse than no backup. Every live table is far
// below 1,000 rows today; when one crosses it, the export must page
// (see docs/BACKUP-RUNBOOK.md).
//
// Restore is proven by scripts/verify-backup-restore.py: it downloads
// the newest backup with the service key (in-process only, never
// printed), restores it into a scratch `backup_restore_test` schema,
// compares row counts per table against the live counts, then drops
// the schema. It never touches the live tables.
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

const log = createLogger("backup-database");

// Every public table that holds data worth restoring. Auth users live
// in GoTrue (recreated via the Admin API on a rebuild, per
// RECREATE-REPORT.md) and storage objects are NOT in this export —
// campaign images / avatars / screenshots are backed up separately
// (see docs/BACKUP-RUNBOOK.md).
const BACKUP_TABLES = [
  "profiles",
  "wallets",
  "user_roles",
  "campaigns",
  "social_accounts",
  "submissions",
  "final_submissions",
  "final_submission_reviews",
  "payouts",
  "notifications",
  "admin_logs",
  "campaign_assignments",
  "campaign_disqualifications",
  "brand_applications",
  "account_deletion_requests",
  "rate_limits",
  "job_runs",
  "notification_outbox",
  "dead_letters",
  "health_checks",
  "alerts",
  "scraper_health_probes",
  "reconciliation_runs",
  "frontend_errors",
  "database_backups",
] as const;

const MAX_ROWS_PER_TABLE = 1000;

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  // Auth (B-12): the pg_cron scheduler token, or an admin /
  // platform_admin JWT. A plain authenticated user cannot trigger a
  // backup (the export reads every table).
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

  const startedAt = new Date().toISOString();
  const { data: run, error: runError } = await supabase.from("database_backups")
    .insert({ started_at: startedAt, status: "running" })
    .select("id").single();
  if (runError || !run) {
    log.error("database_backups insert failed", { detail: runError?.message });
    return jsonResponse({ error: "Could not start backup" }, 500, corsHeaders);
  }
  const runId = (run as { id: string }).id;

  const fail = async (message: string) => {
    await supabase.from("database_backups").update({
      status: "failed", error: message, finished_at: new Date().toISOString(),
    }).eq("id", runId);
    await recordJobRun(supabase, "backup-database", {
      triggeredBy: viaScheduler ? "scheduler" : "manual",
      triggeredByUserId: adminId,
      status: "failed",
      errors: 1,
      details: { run_id: runId, error: message },
    });
    log.error("backup-database failed", { run_id: runId, detail: message });
    return jsonResponse({ error: message }, 500, corsHeaders);
  };

  try {
    const tables: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};
    let rowTotal = 0;
    for (const table of BACKUP_TABLES) {
      const { data, error, count } = await supabase.from(table)
        .select("*", { count: "exact" }).limit(MAX_ROWS_PER_TABLE);
      if (error) return await fail(`export of ${table} failed: ${error.message}`);
      // count:"exact" is authoritative: length == cap with count == cap
      // is a complete export; count over the cap means truncation.
      if ((count ?? 0) > MAX_ROWS_PER_TABLE) {
        return await fail(
          `table ${table} has ${count} rows (> ${MAX_ROWS_PER_TABLE} cap) — ` +
          "backup would truncate. Page the export before the next run.",
        );
      }
      tables[table] = (data ?? []) as unknown[];
      counts[table] = data?.length ?? 0;
      rowTotal += data?.length ?? 0;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const storagePath = `backup-${stamp}.json`;
    const payload = JSON.stringify({
      exported_at: startedAt,
      project_ref: "ycvgjzbfsatzymqxbdpr",
      tables,
    });
    const { error: uploadError } = await supabase.storage.from("backups").upload(
      storagePath,
      new Blob([payload], { type: "application/json" }),
      { contentType: "application/json", upsert: false },
    );
    if (uploadError) return await fail(`storage upload failed: ${uploadError.message}`);

    await supabase.from("database_backups").update({
      status: "ok", storage_path: storagePath, tables: counts,
      row_total: rowTotal, finished_at: new Date().toISOString(),
    }).eq("id", runId);
    await recordJobRun(supabase, "backup-database", {
      triggeredBy: viaScheduler ? "scheduler" : "manual",
      triggeredByUserId: adminId,
      status: "completed",
      details: { run_id: runId, storage_path: storagePath, row_total: rowTotal },
    });
    log.info("backup-database finished", { run_id: runId, storage_path: storagePath, row_total: rowTotal });
    return jsonResponse({ success: true, run_id: runId, storage_path: storagePath, row_total: rowTotal, tables: counts }, 200, corsHeaders);
  } catch (error) {
    return await fail(error instanceof Error ? error.message : "unknown backup error");
  }
});
