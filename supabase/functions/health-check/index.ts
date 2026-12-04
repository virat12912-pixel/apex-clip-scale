// health-check — lightweight scheduled alerting (A-OBS-02).
//
// Probes the four incident classes the business cares about most:
//   auth    — GoTrue /auth/v1/health answers 200
//   scraper — the views-scraper /health answers 200
//   db      — a trivial profiles query succeeds
//   payouts — rejected-payout spike (24h) / stale pending payouts (72h)
//   freshness — pending/approved submissions updated within 48h
//     (the "nightly refresh stopped running" detector: if nothing was
//     refreshed in 48h, earnings silently freeze)
//
// Every probe writes a health_checks row. Any non-ok probe writes an
// alerts row (deduped: one open alert per key per 6h) and notifies all
// admins via notify_admins(). A job_runs row records the run.
//
// Called by the hourly pg_cron job (x-scheduler-token) or manually by
// any authenticated user. Body { force_fail?: "auth" | "scraper" | "db" |
// "payouts" | "freshness" } makes one probe report down on purpose
// (admin JWT only) — that is how alerting is verified live without
// breaking a real dependency.
//
// verify_jwt = false in config.toml: authentication is in code here
// (authenticateRequest + scheduler token), like every other function.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, jsonResponse } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { isAdminAuth, isSchedulerToken, recordJobRun } from "../_shared/scheduler-auth.ts";

const log = createLogger("health-check");

const FETCH_TIMEOUT_MS = 10_000;
const REJECTED_SPIKE_THRESHOLD = 5;
const STALE_PENDING_HOURS = 72;
const FRESHNESS_HOURS = 48;
const ALERT_DEDUPE_HOURS = 6;

type ProbeStatus = "ok" | "degraded" | "down";

interface ProbeResult {
  name: string;
  status: ProbeStatus;
  latency_ms: number;
  detail: string;
}

async function timedFetch(
  url: string,
  timeoutMs: number,
  headers?: Record<string, string>,
): Promise<{ ok: boolean; status: number; latencyMs: number }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers });
    return { ok: res.ok, status: res.status, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, status: 0, latencyMs: Date.now() - started };
  }
}

// QA/audit test payouts (campaigns named QA-*/ENT-*/UNICORN-*/W2QA-*,
// or @example.com test users) are rejected constantly during audits
// and must not trip the spike alert. Real payouts are everything else.
const TEST_CAMPAIGN_PREFIXES = ["QA-", "ENT-", "UNICORN-", "W2QA-", "OBS-TEST-"];
function isTestPayout(row: { campaign?: { name?: string } | null; user_profile?: { email?: string } | null }): boolean {
  const name = row.campaign?.name ?? "";
  if (TEST_CAMPAIGN_PREFIXES.some((p) => name.startsWith(p))) return true;
  return (row.user_profile?.email ?? "").endsWith("@example.com");
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  // Auth (B-12): the pg_cron scheduler token, or any authenticated
  // non-banned user JWT. force_fail stays admin-only (below).
  const viaScheduler = isSchedulerToken(req);
  let callerId: string | null = null;
  let isAdmin = false;
  if (!viaScheduler) {
    const auth = await authenticateRequest(req);
    if (auth && !auth.banned) {
      callerId = auth.user.id;
      isAdmin = await isAdminAuth(auth);
    }
  }
  if (!viaScheduler && !callerId) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);

  let forceFail: string | null = null;
  try {
    const body = (await req.json()) as { force_fail?: unknown };
    if (typeof body?.force_fail === "string") forceFail = body.force_fail;
  } catch {
    // Empty body is fine (scheduled calls send none).
  }
  if (forceFail && !isAdmin) {
    return jsonResponse({ error: "force_fail requires an admin caller" }, 403, corsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const scraperUrl = (Deno.env.get("SCRAPER_API_URL") ?? "").replace(/\/+$/, "");

  const checks: ProbeResult[] = [];

  // 1. Auth (GoTrue health).
  {
    if (forceFail === "auth") {
      checks.push({ name: "auth", status: "down", latency_ms: 0, detail: "forced failure (test)" });
    } else {
      // GoTrue /health answers 401 without the apikey header.
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
      const r = await timedFetch(`${supabaseUrl}/auth/v1/health`, FETCH_TIMEOUT_MS, { apikey: anonKey });
      checks.push({
        name: "auth",
        status: r.ok ? "ok" : "down",
        latency_ms: r.latencyMs,
        detail: r.ok ? `GoTrue health HTTP ${r.status}` : `GoTrue health HTTP ${r.status || "unreachable"}`,
      });
    }
  }

  // 2. Scraper /health.
  {
    if (forceFail === "scraper") {
      checks.push({ name: "scraper", status: "down", latency_ms: 0, detail: "forced failure (test)" });
    } else if (!scraperUrl) {
      checks.push({ name: "scraper", status: "down", latency_ms: 0, detail: "SCRAPER_API_URL not configured" });
    } else {
      const r = await timedFetch(`${scraperUrl}/health`, FETCH_TIMEOUT_MS);
      checks.push({
        name: "scraper",
        status: r.ok ? "ok" : "down",
        latency_ms: r.latencyMs,
        detail: r.ok ? `scraper /health HTTP ${r.status}` : `scraper /health HTTP ${r.status || "unreachable"}`,
      });
    }
  }

  // 3. DB trivial query.
  {
    const started = Date.now();
    if (forceFail === "db") {
      checks.push({ name: "db", status: "down", latency_ms: 0, detail: "forced failure (test)" });
    } else {
      const { error } = await supabase.from("profiles").select("id", { count: "exact", head: true }).limit(1);
      checks.push({
        name: "db",
        status: error ? "down" : "ok",
        latency_ms: Date.now() - started,
        detail: error ? `profiles query failed: ${error.message}` : "profiles query ok",
      });
    }
  }

  // 4. Payout failures: rejected spike (24h) + stale pending (72h).
  {
    const started = Date.now();
    if (forceFail === "payouts") {
      checks.push({ name: "payouts", status: "down", latency_ms: 0, detail: "forced failure (test)" });
    } else {
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const staleBefore = new Date(Date.now() - STALE_PENDING_HOURS * 60 * 60 * 1000).toISOString();
      const [rejected, stale] = await Promise.all([
        supabase.from("payouts")
          .select("id, campaign:campaigns(name), user_profile:profiles!payouts_user_id_fkey(email)")
          .eq("status", "rejected").gte("created_at", since24h).limit(200),
        supabase.from("payouts")
          .select("id, campaign:campaigns(name), user_profile:profiles!payouts_user_id_fkey(email)")
          .eq("status", "pending").lt("created_at", staleBefore).limit(200),
      ]);
      const rejectedCount = (rejected.data ?? []).filter((row) => !isTestPayout(row as never)).length;
      const staleCount = (stale.data ?? []).filter((row) => !isTestPayout(row as never)).length;
      const err = rejected.error || stale.error;
      let status: ProbeStatus = "ok";
      let detail = `${rejectedCount} real rejected in 24h (test payouts excluded), ${staleCount} real pending over ${STALE_PENDING_HOURS}h`;
      if (err) {
        status = "down";
        detail = `payout query failed: ${err.message}`;
      } else if (rejectedCount > REJECTED_SPIKE_THRESHOLD) {
        status = "down";
        detail = `${detail} — rejected-payout spike over threshold ${REJECTED_SPIKE_THRESHOLD}`;
      } else if (staleCount > 0) {
        status = "degraded";
        detail = `${detail} — payouts awaiting action over ${STALE_PENDING_HOURS}h`;
      }
      checks.push({ name: "payouts", status, latency_ms: Date.now() - started, detail });
    }
  }

  // 5. Refresh freshness: newest update on any live submission.
  {
    const started = Date.now();
    if (forceFail === "freshness") {
      checks.push({ name: "freshness", status: "down", latency_ms: 0, detail: "forced failure (test)" });
    } else {
      const { data, error } = await supabase.from("submissions")
        .select("updated_at").in("status", ["pending", "approved"])
        .order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (error) {
        checks.push({ name: "freshness", status: "down", latency_ms: Date.now() - started, detail: `freshness query failed: ${error.message}` });
      } else if (!data) {
        checks.push({ name: "freshness", status: "ok", latency_ms: Date.now() - started, detail: "no live submissions to refresh" });
      } else {
        const ageH = (Date.now() - new Date(data.updated_at as string).getTime()) / 3_600_000;
        checks.push({
          name: "freshness",
          status: ageH > FRESHNESS_HOURS ? "down" : "ok",
          latency_ms: Date.now() - started,
          detail: ageH > FRESHNESS_HOURS
            ? `newest live submission update ${ageH.toFixed(1)}h ago (over ${FRESHNESS_HOURS}h) — refresh may have stopped`
            : `newest live submission update ${ageH.toFixed(1)}h ago`,
        });
      }
    }
  }

  const overall: ProbeStatus = checks.some((c) => c.status === "down")
    ? "down"
    : checks.some((c) => c.status === "degraded")
      ? "degraded"
      : "ok";

  // Persist every probe result.
  for (const c of checks) {
    const { error } = await supabase.from("health_checks").insert({
      check_name: c.name, status: c.status, latency_ms: c.latency_ms,
      details: { detail: c.detail, forced: forceFail === c.name },
    });
    if (error) log.error("health_checks insert failed", { check: c.name, detail: error.message });
  }

  // Alert + notify admins for each failing probe (deduped: one open
  // alert per key per 6h, so an hourly schedule does not spam).
  let alertsRaised = 0;
  const dedupeBefore = new Date(Date.now() - ALERT_DEDUPE_HOURS * 60 * 60 * 1000).toISOString();
  for (const c of checks) {
    if (c.status === "ok") continue;
    const alertKey = `health:${c.name}`;
    const { data: existing } = await supabase.from("alerts").select("id")
      .eq("alert_key", alertKey).eq("status", "open").gte("created_at", dedupeBefore).limit(1);
    if (existing && existing.length > 0) continue;
    const { error } = await supabase.from("alerts").insert({
      alert_key: alertKey,
      severity: c.status === "down" ? "critical" : "warning",
      title: `Health check ${c.status}: ${c.name}`,
      message: c.detail,
      context: { check: c.name, status: c.status, forced: forceFail === c.name },
    });
    if (error) {
      log.error("alerts insert failed", { check: c.name, detail: error.message });
      continue;
    }
    alertsRaised++;
    const { error: notifyError } = await supabase.rpc("notify_admins", {
      p_title: `Health check ${c.status}: ${c.name}`,
      p_message: c.detail,
      p_type: "system_alert",
    });
    if (notifyError) log.error("notify_admins failed", { check: c.name, detail: notifyError.message });
  }

  await recordJobRun(supabase, "health-check", {
    triggeredBy: viaScheduler ? "scheduler" : "manual",
    triggeredByUserId: callerId,
    status: overall === "ok" ? "completed" : "failed",
    errors: checks.filter((c) => c.status !== "ok").length,
    details: { overall, alerts_raised: alertsRaised, checks: checks.map((c) => ({ name: c.name, status: c.status })) },
  });

  log.info("health-check finished", { overall, alerts_raised: alertsRaised });
  return jsonResponse({ success: true, overall, alerts_raised: alertsRaised, checks }, 200, corsHeaders);
});
