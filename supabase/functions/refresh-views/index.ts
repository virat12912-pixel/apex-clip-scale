// Audit H-11 — Admin single-submission view refresh, through the atomic
// accounting_clip("refresh") RPC.
//
// Replaces the old admin flow (AdminUserSubmissions handleRefreshViews),
// which wrote views/likes/comments directly and never recomputed earnings
// — and which refused YouTube outright even though a YouTube fetch function
// exists. Refreshing through the RPC recomputes pending-clip earnings,
// caps approved-clip deltas against remaining budget, and never leaves a
// pending row half-processed (views set but earnings untouched).
//
// Flow: authenticate (admin only) -> re-fetch fresh metrics from the
// sibling fetch-*-views function for the submission's platform (TikTok,
// Instagram, AND YouTube) -> call accounting_clip "refresh" with the
// fresh numbers. The sibling fetch functions are called over HTTP with
// the admin's own Authorization header; admins pass their ownership
// check, so no paid call is wasted on a foreign video.
//
// The daily cron (update-all-views) already calls accounting_clip
// "refresh" directly for every submission; this function is the manual,
// one-submission equivalent for admins.
//
// Body: { submission_id: uuid }
// Returns the RPC result ({ success, earnings, verified_views }) on success.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, hasRole, jsonResponse } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { z } from "npm:zod@3";
import { corsHeadersForRequest } from "../_shared/cors.ts";

const log = createLogger("refresh-views");

const bodySchema = z.object({ submission_id: z.string().uuid() });

const FETCH_FUNCTIONS: Record<string, string> = {
  tiktok: "fetch-tiktok-views",
  instagram: "fetch-instagram-views",
  youtube: "fetch-youtube-views",
};

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  try {
    const auth = await authenticateRequest(req);
    if (!auth) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    if (auth.banned) return jsonResponse({ error: "This account is banned" }, 403, corsHeaders);
    if (
      !await hasRole(auth.serviceClient, auth.user.id, "admin") &&
      !await hasRole(auth.serviceClient, auth.user.id, "platform_admin")
    ) {
      return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
    }

    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ error: "Invalid request fields" }, 400, corsHeaders);
    const { submission_id } = parsed.data;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: submission, error: subError } = await supabase
      .from("submissions")
      .select("id, clip_url, platform, views, earnings, status, metrics_fetched_at, campaign_id, creator_id")
      .eq("id", submission_id)
      .maybeSingle();
    if (subError || !submission) {
      log.error("refresh: submission lookup failed", { submission_id, detail: subError?.message });
      return jsonResponse({ error: "Submission not found" }, 404, corsHeaders);
    }

    // EARNING CAP: a capped creator's clips are excluded from ALL refresh
    // operations. Skip BEFORE fetching fresh metrics (no paid fetch is
    // wasted on a clip whose views and earnings are frozen). The
    // accounting RPC is the backstop — it returns a skipped no-op if this
    // check is ever bypassed.
    const { data: isCapped } = await supabase.rpc("creator_is_capped", {
      p_creator: submission.creator_id,
      p_campaign: submission.campaign_id,
    });
    if (isCapped) {
      log.info("refresh: creator capped, skipping (no-op)", { submission_id });
      return jsonResponse({
        success: true,
        submission_id,
        earnings: submission.earnings,
        verified_views: submission.views,
        skipped: true,
        reason: "Creator has reached the earning cap for this campaign",
      }, 200, corsHeaders);
    }

    const fetchFn = FETCH_FUNCTIONS[submission.platform];
    if (!fetchFn) {
      return jsonResponse({ error: `Refresh is not supported for platform "${submission.platform}"` }, 400, corsHeaders);
    }

    // FIN-03: the sibling fetch used to run with no timeout and no retry,
    // so under concurrency a slow/hung fetch (or a gateway 502 from the
    // sibling) surfaced as a raw 502 to the admin. Bound each attempt
    // (the sibling ladder is capped at ~20s, so 45s leaves ample headroom)
    // and retry ONCE on a transient failure. Non-transient sibling
    // statuses are passed through with their meaning instead of being
    // flattened to 502: 429 = the fetch cap tripped, 400/403 = the
    // sibling refused the call (bad URL / ownership).
    // metrics is the sibling's JSON body on success, or a short error
    // string (from an error body) / undefined on failure.
    interface SiblingMetrics {
      success?: boolean;
      play_count?: number;
      like_count?: number;
      comment_count?: number;
    }
    const fetchMetrics = async (): Promise<{ ok: boolean; status: number; metrics: SiblingMetrics | string | undefined; retryable: boolean }> => {
      try {
        const fetchResponse = await fetch(`${supabaseUrl}/functions/v1/${fetchFn}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: anonKey ?? "",
            Authorization: auth.authorization,
          },
          body: JSON.stringify({ video_url: submission.clip_url }),
          signal: AbortSignal.timeout(45_000),
        });
        if (!fetchResponse.ok) {
          const retryable = fetchResponse.status >= 500;
          let message: string | undefined;
          try {
            const errBody = await fetchResponse.json();
            if (typeof errBody?.error === "string") message = errBody.error;
          } catch {
            // ignore unparseable error bodies
          }
          return { ok: false, status: fetchResponse.status, metrics: message, retryable };
        }
        const metrics = await fetchResponse.json();
        if (!metrics?.success || !(Number(metrics.play_count) > 0)) {
          return { ok: false, status: 502, metrics: undefined, retryable: true };
        }
        return { ok: true, status: 200, metrics, retryable: false };
      } catch (error) {
        const timedOut = error instanceof Error && error.name === "TimeoutError";
        log.warn("refresh: metrics fetch attempt failed", { submission_id, timedOut });
        return { ok: false, status: timedOut ? 504 : 502, metrics: undefined, retryable: true };
      }
    };

    // A-BG-04 (monotonicity): capture the fetch start BEFORE the first
    // attempt. If a newer refresh lands while this fetch is in flight
    // (stored metrics_fetched_at > fetch start), this result is stale
    // and must not move views backwards.
    const fetchStartedAt = new Date();
    let attempt = await fetchMetrics();
    if (!attempt.ok && attempt.retryable) {
      // One retry after a short pause — transient 502s / timeouts under
      // concurrency usually clear on the second attempt.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      attempt = await fetchMetrics();
    }
    if (!attempt.ok) {
      if (attempt.status === 429) {
        return jsonResponse({ error: "View fetch is rate limited right now. Please try again shortly." }, 429, corsHeaders);
      }
      if (attempt.status === 400 || attempt.status === 403) {
        log.error("refresh: metrics fetch refused by sibling", { submission_id, platform: submission.platform, status: attempt.status });
        return jsonResponse({ error: attempt.metrics ?? "Could not fetch current views" }, attempt.status, corsHeaders);
      }
      log.error("refresh: metrics fetch request failed", { submission_id, platform: submission.platform, status: attempt.status });
      const timedOut = attempt.status === 504;
      return jsonResponse({
        error: timedOut
          ? "View refresh timed out while fetching current views. Please try again."
          : "Could not fetch current views. Please try again.",
        retryable: true,
      }, attempt.status, corsHeaders);
    }
    // Past the early return above, attempt.ok is true, so metrics is the
    // sibling's JSON body (not an error string).
    const metrics = attempt.metrics as SiblingMetrics;
    const fetchCompletedAt = new Date();
    const storedFetchedAt = (submission as unknown as { metrics_fetched_at?: string | null }).metrics_fetched_at;
    if (storedFetchedAt && !Number.isNaN(new Date(storedFetchedAt).getTime()) &&
        new Date(storedFetchedAt).getTime() > fetchStartedAt.getTime()) {
      log.warn("refresh: stale fetch refused", { submission_id, stored_fetched_at: storedFetchedAt });
      return jsonResponse({
        error: "A newer refresh already updated this clip. Please try again.",
        retryable: true,
      }, 409, corsHeaders);
    }

    // The accounting RPC recomputes earnings and caps against the budget.
    const { data, error } = await supabase.rpc("accounting_clip", {
      p_actor: auth.user.id,
      p_submission: submission_id,
      p_action: "refresh",
      p_views: Number(metrics.play_count),
      p_likes: Number(metrics.like_count ?? 0),
      p_comments: Number(metrics.comment_count ?? 0),
    });
    if (error) {
      log.error("refresh: accounting_clip failed", { submission_id, detail: error.message });
      return jsonResponse({ error: "View refresh failed" }, 409, corsHeaders);
    }
    // Stamp the freshness time (non-money column; the accounting guard
    // permits this direct service_role write) and reset the failure count.
    await supabase.from("submissions").update({
      metrics_fetched_at: fetchCompletedAt.toISOString(), fetch_failure_count: 0, last_fetch_error: null,
    }).eq("id", submission_id);

    log.info("submission refreshed", {
      submission_id,
      platform: submission.platform,
      views: Number(metrics.play_count),
      user_id: auth.user.id,
    });
    return jsonResponse(data, 200, corsHeaders);
  } catch (error) {
    log.error("refresh-views failed", { detail: error instanceof Error ? error.message : "unknown" });
    return jsonResponse({ error: "View refresh failed" }, 500, corsHeaders);
  }
});
