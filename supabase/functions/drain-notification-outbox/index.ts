// Unicorn audit A-BG-02 — notification outbox drainer.
//
// process-submission no longer HTTP-invokes create-notification (a
// single-attempt call after the DB commit: lossy, no retry). It writes
// the intent into notification_outbox instead, and this worker delivers
// it: claim a bounded batch (FOR UPDATE SKIP LOCKED, so concurrent
// drainers never double-deliver), then insert the notification row
// directly with the row's stable idempotency_key.
//
// Delivery is a DIRECT INSERT, not an HTTP call to create-notification:
// verified live 2026-12-03, this project's gateway drops the connection
// (RemoteDisconnected, no HTTP status) for any request that presents
// the new-format service key (sb_secret_…) as a credential to the
// functions endpoint, so a service-bearer inter-function call can never
// deliver. The direct insert applies the same rules create-notification
// does: recipient preference filter + idempotency-key dedup (unique
// index on notifications.idempotency_key; a 23505 means "already
// delivered"). Retries: 5 attempts with backoff, then 'failed' —
// visible to admins in the outbox table.
//
// Triggered by: pg_cron every 15 minutes, the end of every
// update-all-views run, and the daily GitHub Actions backup cron.
// Auth: cron secret (x-update-views-token) or an admin JWT, same as
// update-all-views. Body: {} or { "limit": n } (default 20, max 100).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, hasRole, jsonResponse, timingSafeEqualString } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";

const log = createLogger("drain-notification-outbox");

interface OutboxRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  related_id: string | null;
  idempotency_key: string;
  attempts: number;
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  try {
    const auth = await authenticateRequest(req);
    const cronSecret = Deno.env.get("UPDATE_VIEWS_CRON_SECRET");
    const suppliedCronSecret = req.headers.get("x-update-views-token");
    const trustedCron = Boolean(cronSecret && suppliedCronSecret && timingSafeEqualString(suppliedCronSecret, cronSecret));
    if (!auth && !trustedCron) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    if (!trustedCron && auth?.banned) return jsonResponse({ error: "This account is banned" }, 403, corsHeaders);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    if (!trustedCron && auth && !await hasRole(supabase, auth.user.id, "admin") && !await hasRole(supabase, auth.user.id, "platform_admin")) {
      return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
    }

    let limit = 20;
    try {
      const body = await req.json() as { limit?: unknown };
      if (typeof body?.limit === "number" && Number.isFinite(body.limit)) {
        limit = Math.min(100, Math.max(1, Math.floor(body.limit)));
      }
    } catch { /* empty body is fine */ }

    const { data: claimed, error: claimError } = await supabase.rpc("claim_notification_outbox", { p_limit: limit });
    if (claimError) {
      log.error("claim_notification_outbox failed", { detail: claimError.message });
      return jsonResponse({ error: "Outbox drain failed" }, 500, corsHeaders);
    }
    const rows = (claimed ?? []) as OutboxRow[];
    let sent = 0;
    let failed = 0;
    const failures: Array<{ id: string; error: string }> = [];

    // Same preference mapping as create-notification (H-2): payout types
    // honour payout_notifications, submission types honour
    // submission_notifications, everything else email_notifications.
    const prefColumnFor = (type: string) =>
      type.includes("payout") ? "payout_notifications"
      : (type.includes("submission") || type.includes("final_submission"))
        ? "submission_notifications" : "email_notifications";

    for (const row of rows) {
      try {
        // Dedup first: a previous attempt may have inserted the row
        // before crashing. The unique index makes this race-safe.
        const { data: existing } = await supabase
          .from("notifications").select("id").eq("idempotency_key", row.idempotency_key).maybeSingle();
        if (existing) {
          await supabase.from("notification_outbox").update({
            status: "sent", sent_at: new Date().toISOString(), last_error: "deduped: already delivered",
          }).eq("id", row.id);
          sent++;
          continue;
        }
        const prefColumn = prefColumnFor(row.type);
        const { data: prefRow, error: prefError } = await supabase
          .from("profiles")
          .select("email_notifications, submission_notifications, payout_notifications")
          .eq("id", row.user_id)
          .maybeSingle();
        if (!prefError && prefRow && (prefRow as Record<string, unknown>)[prefColumn] === false) {
          await supabase.from("notification_outbox").update({
            status: "sent", sent_at: new Date().toISOString(),
            last_error: `skipped: recipient disabled ${prefColumn}`,
          }).eq("id", row.id);
          sent++;
          continue;
        }
        const { error: insertError } = await supabase.from("notifications").insert({
          user_id: row.user_id,
          type: row.type,
          title: row.title,
          message: row.message,
          related_id: row.related_id,
          read: false,
          idempotency_key: row.idempotency_key,
        });
        if (insertError) {
          // Lost a race with a concurrent drainer: the unique index
          // rejected the second insert — the notification exists once.
          if ((insertError as { code?: string }).code === "23505") {
            await supabase.from("notification_outbox").update({
              status: "sent", sent_at: new Date().toISOString(), last_error: "deduped: already delivered",
            }).eq("id", row.id);
            sent++;
            continue;
          }
          throw new Error(`notification insert failed: ${insertError.message}`);
        }
        const { error: markError } = await supabase.from("notification_outbox").update({
          status: "sent", sent_at: new Date().toISOString(),
        }).eq("id", row.id);
        if (markError) log.error("outbox mark-sent failed", { outbox_id: row.id, detail: markError.message });
        sent++;
      } catch (err) {
        const message = err instanceof Error ? err.message : "unknown";
        failed++;
        failures.push({ id: row.id, error: message });
        // attempts was already incremented by the claim (RETURNING gives
        // the post-claim row), so row.attempts IS the current attempt.
        // 5 attempts then 'failed' (dead — an admin can see it and
        // requeue by resetting status to 'pending'); otherwise back off
        // and requeue.
        const attempts = row.attempts;
        const giveUp = attempts >= 5;
        const backoffSeconds = Math.min(3600, 60 * 2 ** Math.max(0, attempts - 1));
        const { error: markError } = await supabase.from("notification_outbox").update({
          status: giveUp ? "failed" : "pending",
          last_error: message,
          next_attempt_at: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
        }).eq("id", row.id);
        if (markError) log.error("outbox mark-failed failed", { outbox_id: row.id, detail: markError.message });
        log.warn("outbox delivery failed", { outbox_id: row.id, attempts, give_up: giveUp, detail: message });
      }
    }

    log.info("outbox drain complete", { claimed: rows.length, sent, failed });
    return jsonResponse({ success: true, claimed: rows.length, sent, failed, failures }, 200, corsHeaders);
  } catch (error) {
    log.error("drain-notification-outbox failed", { detail: error instanceof Error ? error.message : "unknown" });
    return jsonResponse({ error: "Outbox drain failed" }, 500, corsHeaders);
  }
});
