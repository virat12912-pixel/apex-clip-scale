// scraper-health-probe — hourly synthetic scraper check (A-OBS-07).
//
// The views-scraper is the most-failed dependency (7 prior outages,
// learned from the operator, never from monitoring). This probe does
// two things every hour and stores both results in
// scraper_health_probes:
//   1. /health — is the service up at all (fast).
//   2. Synthetic video read — fetch a known video's views through the
//      scraper ladder (fetchVideoViaViewsScraper) and record success +
//      latency + the view count. A health-OK / video-fail result is
//      "degraded": the tunnel is up but reads are failing.
// A failing video probe raises a deduped alert + admin notification
// (one open alert per 6h). A job_runs row records the run.
//
// Known video: the @instagram reel used by the B2 verification
// (instagram.com/instagram/reel/DgLBIFYxY4O/, 107,953,271 views on
// 2026-12-03). It is a stable, public, high-view reel; the probe only
// needs it to keep returning a view count, not an exact number.
//
// Called by the hourly pg_cron job (x-scheduler-token) or manually by
// any authenticated user. Body { force_fail?: "video" | "health" }
// makes one probe fail on purpose (admin JWT only) for live
// verification.
//
// verify_jwt = false in config.toml: authentication is in code here
// (authenticateRequest + scheduler token), like every other function.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, jsonResponse } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { fetchVideoViaViewsScraper } from "../_shared/scraper-api.ts";
import { isAdminAuth, isSchedulerToken, recordJobRun } from "../_shared/scheduler-auth.ts";

const log = createLogger("scraper-health-probe");

// Known-good public video for the synthetic read. See header.
const KNOWN_VIDEO_URL = "https://www.instagram.com/instagram/reel/DgLBIFYxY4O/";
const VIDEO_DEADLINE_MS = 120_000;
const HEALTH_TIMEOUT_MS = 10_000;
const ALERT_DEDUPE_HOURS = 6;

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
    // Empty body is fine.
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

  // 1. /health.
  const healthStarted = Date.now();
  let healthStatus: "ok" | "down" = "down";
  let healthDetail = "SCRAPER_API_URL not configured";
  if (forceFail === "health") {
    healthDetail = "forced failure (test)";
  } else if (scraperUrl) {
    try {
      const res = await fetch(`${scraperUrl}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
      healthStatus = res.ok ? "ok" : "down";
      healthDetail = `scraper /health HTTP ${res.status}`;
    } catch {
      healthDetail = "scraper /health unreachable";
    }
  }
  const healthLatency = Date.now() - healthStarted;
  await supabase.from("scraper_health_probes").insert({
    probe_kind: "health", status: healthStatus, latency_ms: healthLatency,
    details: { detail: healthDetail, forced: forceFail === "health" },
  });

  // 2. Synthetic video read (skipped only if the service is down —
  // a down /health already tells us reads cannot work).
  let videoStatus: "ok" | "degraded" | "down" = "down";
  let videoViews: number | null = null;
  let videoDetail = "skipped: scraper /health is down";
  let videoLatency = 0;
  if (healthStatus === "ok") {
    const videoStarted = Date.now();
    if (forceFail === "video") {
      videoStatus = "degraded";
      videoDetail = "forced failure (test)";
    } else {
      const video = await fetchVideoViaViewsScraper(KNOWN_VIDEO_URL, VIDEO_DEADLINE_MS);
      videoLatency = Date.now() - videoStarted;
      if (video) {
        videoStatus = "ok";
        videoViews = video.views;
        videoDetail = `synthetic read ok: ${video.views.toLocaleString()} views, author ${video.author ?? "unknown"}`;
      } else {
        videoStatus = "degraded";
        videoDetail = "synthetic read failed: scraper could not return views for the known video";
      }
    }
    videoLatency = videoLatency || Date.now() - videoStarted;
    await supabase.from("scraper_health_probes").insert({
      probe_kind: "video", status: videoStatus, latency_ms: videoLatency,
      video_url: KNOWN_VIDEO_URL, views: videoViews,
      details: { detail: videoDetail, forced: forceFail === "video" },
    });
  }

  const overall = healthStatus === "down"
    ? "down"
    : videoStatus === "ok"
      ? "ok"
      : "degraded";

  // Alert on a failing video read (deduped: one open alert per 6h).
  let alertRaised = false;
  if (videoStatus !== "ok" && healthStatus === "ok") {
    const dedupeBefore = new Date(Date.now() - ALERT_DEDUPE_HOURS * 60 * 60 * 1000).toISOString();
    const { data: existing } = await supabase.from("alerts").select("id")
      .eq("alert_key", "scraper_video_down").eq("status", "open")
      .gte("created_at", dedupeBefore).limit(1);
    if (!existing || existing.length === 0) {
      const { error } = await supabase.from("alerts").insert({
        alert_key: "scraper_video_down",
        severity: "critical",
        title: "Scraper video reads failing",
        message: videoDetail,
        context: { video_url: KNOWN_VIDEO_URL, forced: forceFail === "video" },
      });
      if (!error) {
        alertRaised = true;
        const { error: notifyError } = await supabase.rpc("notify_admins", {
          p_title: "Scraper video reads failing",
          p_message: videoDetail,
          p_type: "system_alert",
        });
        if (notifyError) log.error("notify_admins failed", { detail: notifyError.message });
      } else {
        log.error("alerts insert failed", { detail: error.message });
      }
    }
  }

  await recordJobRun(supabase, "scraper-probe", {
    triggeredBy: viaScheduler ? "scheduler" : "manual",
    triggeredByUserId: callerId,
    status: overall === "ok" ? "completed" : "failed",
    errors: overall === "ok" ? 0 : 1,
    details: { overall, health: healthStatus, video: videoStatus, views: videoViews, alert_raised: alertRaised },
  });

  log.info("scraper-health-probe finished", { overall, health: healthStatus, video: videoStatus, views: videoViews });
  return jsonResponse({
    success: true, overall,
    health: { status: healthStatus, latency_ms: healthLatency, detail: healthDetail },
    video: { status: videoStatus, latency_ms: videoLatency, views: videoViews, detail: videoDetail },
    alert_raised: alertRaised,
  }, 200, corsHeaders);
});
