import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, hasRole, jsonResponse, timingSafeEqualString } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { classifyRefreshResult, tallyRefreshOutcomes } from "../_shared/refresh-counting.ts";
import { parseRefreshScope, computeRunStatus, isStaleFetch, shouldDeadLetter, triggeredByLabel } from "../_shared/job-run.ts";

const log = createLogger("update-all-views");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ViewFetchResult {
  submission_id: string;
  success: boolean;
  views?: number;
  likes?: number;
  comments?: number;
  error?: string;
}

interface Campaign {
  id: string;
  status: string;
  min_payout_views: number | null;
  rate_unit: number;
  rate_value: number;
  max_earnings_per_post: number | null;
  earning_cap: number | null;
  total_budget: number;
  spent_budget: number;
}

interface SubmissionWithCampaign {
  id: string;
  clip_url: string;
  platform: string;
  views: number;
  submitted_views: number;
  earnings: number;
  status: string;
  creator_id: string;
  created_at: string;
  metrics_fetched_at: string | null;
  fetch_failure_count: number;
  campaign: Campaign | null;
}

// Check if URL is a short link
function isShortUrl(url: string): boolean {
  return url.includes("vm.tiktok.com") || url.includes("vt.tiktok.com");
}

// Expand short URL by following redirects
async function expandShortUrl(url: string): Promise<string> {
  let current = new URL(url);
  const hosts = ["vm.tiktok.com", "vt.tiktok.com", "tiktok.com", "www.tiktok.com"];
  if (current.protocol !== "https:" || !hosts.includes(current.hostname.toLowerCase())) throw new Error("Invalid TikTok short link");
  for (let i = 0; i < 5; i++) {
    const response = await fetch(current, { method: "HEAD", redirect: "manual" });
    const location = response.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return current.href;
    const next = new URL(location, current);
    if (next.protocol !== "https:" || !hosts.includes(next.hostname.toLowerCase())) throw new Error("TikTok short link redirected to an unapproved host");
    current = next;
    if (current.pathname.includes("/video/")) return current.href;
  }
  return current.href;
}

// Extract video ID from TikTok URL
function extractTikTokVideoId(url: string): string | null {
  try {
    let cleanUrl = (url || "").trim();
    if (!cleanUrl) return null;

    if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
      cleanUrl = "https://" + cleanUrl;
    }

    // Match pattern: /@username/video/NUMERIC_ID or /video/NUMERIC_ID
    const videoMatch = cleanUrl.match(/\/video\/(\d+)/);
    if (videoMatch && videoMatch[1]) {
      return videoMatch[1];
    }

    // Fallback: check if URL ends with numeric ID (at least 15 digits for TikTok)
    const urlWithoutQuery = cleanUrl.split("?")[0];
    const parts = urlWithoutQuery.split("/");
    const lastPart = parts[parts.length - 1];

    if (lastPart && /^\d{15,}$/.test(lastPart)) {
      return lastPart;
    }

    return null;
  } catch {
    return null;
  }
}

// Extract reel ID from Instagram URL
function extractInstagramReelId(url: string): string | null {
  const patterns = [/instagram\.com\/(?:p|reel|reels)\/([\w-]+)/i, /instagr\.am\/(?:p|reel)\/([\w-]+)/i];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

interface TikTokResult {
  views: number;
  likes: number;
  comments: number;
}

// TikWM free API for TikTok video stats (no key needed)
async function fetchViaTikWM(videoUrl: string): Promise<TikTokResult | null> {
  try {
    const response = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(videoUrl)}&count=12&cursor=0&web=1&hd=1`, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.code !== 0 || !data?.data) return null;
    const videoData = data.data;
    return {
      views: videoData.play_count || 0,
      likes: videoData.digg_count || 0,
      comments: videoData.comment_count || 0,
    };
  } catch {
    return null;
  }
}

async function fetchTikTokViews(videoUrl: string, apiKey: string): Promise<TikTokResult | null> {
  try {
    let targetUrl = videoUrl;

    if (isShortUrl(targetUrl)) {
      targetUrl = await expandShortUrl(targetUrl);
      console.log(`Expanded TikTok URL: ${videoUrl} -> ${targetUrl}`);
    }
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== "https:" || !["tiktok.com", "www.tiktok.com"].includes(parsed.hostname.toLowerCase())) return null;

    if (!targetUrl.startsWith("http")) {
      targetUrl = "https://" + targetUrl;
    }

    // Method 1: Try TikWM free API
    const tikwmResult = await fetchViaTikWM(targetUrl);
    if (tikwmResult && tikwmResult.views > 0) {
      return tikwmResult;
    }

    // Method 2: Fallback to RapidAPI
    if (apiKey) {
      const videoId = extractTikTokVideoId(targetUrl);
      if (!videoId) return null;

      const apiUrl = `https://tiktok-api-fast-reliable-data-scraper.p.rapidapi.com/video/${videoId}`;
      const response = await fetch(apiUrl, {
        method: "GET",
        headers: {
          "x-rapidapi-key": apiKey,
          "x-rapidapi-host": "tiktok-api-fast-reliable-data-scraper.p.rapidapi.com",
        },
      });

      if (!response.ok) {
        await response.text();
        return null;
      }

      const data = await response.json();
      const awemeDetail = data?.data?.aweme_detail;
      if (!awemeDetail) return null;
      const statistics = awemeDetail.statistics || {};
      return {
        views: statistics.play_count || 0,
        likes: statistics.digg_count || 0,
        comments: statistics.comment_count || 0,
      };
    }

    return null;
  } catch (error) {
    console.error("TikTok fetch error:", error);
    return null;
  }
}

async function fetchInstagramViews(clipUrl: string, apiKey: string, authorization: string, isCron = false): Promise<{ views: number; likes: number; comments: number } | null> {
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    if (supabaseUrl && supabaseAnonKey) {
      const response = await fetch(`${supabaseUrl}/functions/v1/fetch-instagram-views`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": supabaseAnonKey,
          ...(isCron ? { "x-internal-update-token": authorization } : { "Authorization": authorization }),
        },
        body: JSON.stringify({ video_url: clipUrl }),
      });
      if (response.ok) {
        const data = await response.json();
        if (data?.success && Number(data.play_count) > 0) {
          return { views: Number(data.play_count), likes: Number(data.like_count || 0), comments: Number(data.comment_count || 0) };
        }
      }
    }
    const reelId = extractInstagramReelId(clipUrl);
    if (!reelId) {
      console.error("Could not extract Instagram reel ID from:", clipUrl);
      return null;
    }

    const apiUrl = `https://instagram-scraper21.p.rapidapi.com/api/v1/post-info?code=${reelId}`;
    const response = await fetch(apiUrl, {
      method: "GET",
      headers: {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": "instagram-scraper21.p.rapidapi.com",
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Instagram API error:", response.status, errorText);
      return null;
    }

    const data = await response.json();
    const postData = data?.data?.post;
    if (!postData) return null;

    return {
      views: postData.video_view_count || 0,
      likes: postData.edge_media_preview_like?.count || 0,
      comments: postData.edge_media_preview_comment?.count || 0,
    };
  } catch (error) {
    console.error("Instagram fetch error:", error);
    return null;
  }
}

async function fetchYouTubeViews(videoUrl: string, apiKey: string): Promise<{ views: number; likes: number; comments: number } | null> {
  try {
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtube\.com\/embed\/|youtube\.com\/v\/|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/i,
      /^([a-zA-Z0-9_-]{11})$/,
    ];

    let videoId: string | null = null;
    for (const pattern of patterns) {
      const match = videoUrl.match(pattern);
      if (match && match[1]) {
        videoId = match[1];
        break;
      }
    }

    if (!videoId) {
      console.error("Could not extract YouTube video ID from:", videoUrl);
      return null;
    }

    const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${videoId}&key=${apiKey}`;
    const response = await fetch(apiUrl, { method: "GET" });

    if (!response.ok) {
      console.error("YouTube API error:", response.status);
      return null;
    }

    const data = await response.json();
    if (!data.items || data.items.length === 0) {
      console.error("No video found in YouTube response");
      return null;
    }

    const stats = data.items[0].statistics || {};
    return {
      views: parseInt(stats.viewCount || "0", 10),
      likes: parseInt(stats.likeCount || "0", 10),
      comments: parseInt(stats.commentCount || "0", 10),
    };
  } catch (error) {
    console.error("YouTube fetch error:", error);
    return null;
  }
}


serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // A-BG-01: the run record. Created up-front (claim) so even a crashed
  // run leaves a 'running' row behind; finalized on every exit path.
  let runId: string | null = null;
  let runRow: Record<string, unknown> | null = null;
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  async function finalizeRun(patch: Record<string, unknown>) {
    if (!runId) return;
    const { error } = await supabase.from("job_runs").update({
      ...patch,
      finished_at: new Date().toISOString(),
    }).eq("id", runId);
    if (error) log.error("job_runs finalize failed", { run_id: runId, detail: error.message });
  }

  try {
    const auth = await authenticateRequest(req);
    const cronSecret = Deno.env.get("UPDATE_VIEWS_CRON_SECRET");
    const suppliedCronSecret = req.headers.get("x-update-views-token");
    // L-06: timing-safe comparison for the cron secret (never `===`).
    const trustedCron = Boolean(cronSecret && suppliedCronSecret && timingSafeEqualString(suppliedCronSecret, cronSecret));
    if (!auth && !trustedCron) return jsonResponse({ success: false, error: "Unauthorized" }, 401, corsHeaders);
    // M-27: a banned admin cannot trigger a manual refresh (the cron path
    // has no user and is unaffected).
    if (!trustedCron && auth?.banned) return jsonResponse({ success: false, error: "This account is banned" }, 403, corsHeaders);
    const tiktokApiKey = Deno.env.get("TIKTOK_API_KEY");
    const instagramApiKey = Deno.env.get("INSTAGRAM_API_KEY");
    const youtubeApiKey = Deno.env.get("YOUTUBE_API_KEY");

    if (!trustedCron && auth && !await hasRole(supabase, auth.user.id, "admin") && !await hasRole(supabase, auth.user.id, "platform_admin")) {
      return jsonResponse({ success: false, error: "Forbidden" }, 403, corsHeaders);
    }
    const adminUserId = trustedCron ? null : auth?.user.id ?? null;

    // F-NEW-01/07: caller contract — scope is required; scope:"all" is
    // cron-only (the daily scheduler); an admin refreshes one campaign.
    let body: unknown = {};
    try { body = await req.json(); } catch { body = {}; }
    const parsedScope = parseRefreshScope(body, trustedCron);
    if (!parsedScope.ok) return jsonResponse({ success: false, error: parsedScope.error }, parsedScope.status, corsHeaders);
    const { campaignId, userId, scope, resumeRunId, limit: rowLimit } = parsedScope;

    if (campaignId) {
      const { data: campaignRow, error: campaignError } = await supabase
        .from("campaigns").select("id").eq("id", campaignId).maybeSingle();
      if (campaignError || !campaignRow) {
        return jsonResponse({ success: false, error: "Campaign not found" }, 404, corsHeaders);
      }
    }

    // A-BG-03: run lock — one update-all-views run at a time, however it
    // was triggered. A second concurrent run gets a clean 409 with the
    // running run's id instead of double-fetching every row.
    const triggeredBy = triggeredByLabel(trustedCron, adminUserId);
    if (resumeRunId) {
      const { data: resumed, error: resumeError } = await supabase
        .from("job_runs")
        .update({ status: "running", finished_at: null })
        .eq("id", resumeRunId).eq("kind", "update-all-views").eq("status", "partial")
        .select().maybeSingle();
      if (resumeError || !resumed) {
        return jsonResponse({ success: false, error: "resume_run_id does not match a partial run" }, 400, corsHeaders);
      }
      runRow = resumed as unknown as Record<string, unknown>;
      runId = resumed.id as string;
      // The resumed run keeps its original scope/campaign; the caller's
      // scope must match it exactly (a resume is a continuation, not a new run).
      if ((resumed as Record<string, unknown>).scope !== scope ||
          (resumed as Record<string, unknown>).campaign_id !== campaignId) {
        await finalizeRun({ status: "partial" });
        return jsonResponse({ success: false, error: "resume_run_id belongs to a different scope" }, 400, corsHeaders);
      }
    } else {
      const { data: claimed, error: claimError } = await supabase.rpc("claim_refresh_run", {
        p_kind: "update-all-views",
        p_scope: scope,
        p_campaign_id: campaignId,
        p_user_id: userId,
        p_triggered_by: triggeredBy,
        p_triggered_by_user_id: adminUserId,
      });
      if (claimError) {
        log.error("claim_refresh_run failed", { detail: claimError.message });
        return jsonResponse({ success: false, error: "View update failed" }, 500, corsHeaders);
      }
      // PostgREST serializes a NULL single-row RPC result as an object
      // with every field null (or `[]`) — both truthy — so "no row"
      // must be detected by the missing id, not by falsiness.
      const claimedRow = Array.isArray(claimed) ? (claimed[0] ?? null) : claimed;
      if (!claimedRow || !(claimedRow as Record<string, unknown>).id) {
        const { data: running } = await supabase.from("job_runs")
          .select("id, started_at, triggered_by").eq("kind", "update-all-views").eq("status", "running")
          .order("started_at", { ascending: false }).limit(1).maybeSingle();
        return jsonResponse({
          success: false,
          error: "A view refresh is already running",
          run_id: (running as Record<string, unknown> | null)?.id ?? null,
          started_at: (running as Record<string, unknown> | null)?.started_at ?? null,
        }, 409, corsHeaders);
      }
      runRow = claimedRow as unknown as Record<string, unknown>;
      runId = (claimedRow as unknown as Record<string, unknown>).id as string;
    }

    log.info("starting view update job", {
      run_id: runId, triggered_by: triggeredBy, campaign_id: campaignId, user_id: userId, scope,
    });

    // Scope "all" (cron): every campaign with refreshable submissions.
    // Scoped runs touch one campaign (and/or one creator) only.
    let campaignIds: string[] = [];
    if (scope === "all") {
      const { data: camps } = await supabase.from("campaigns").select("id").in("status", ["active", "completed"]);
      campaignIds = (camps ?? []).map((c: { id: string }) => c.id);
    } else if (campaignId) {
      campaignIds = [campaignId];
    }

    // Resume cursor (A-BG-01 / I-DB-05): keyset position in
    // (created_at, id) order. A partial run continues from here.
    const resumeCursorCreatedAt = (runRow.cursor_created_at as string | null) ?? null;
    const resumeCursorId = (runRow.cursor_id as string | null) ?? null;
    const baseCounts = {
      total: Number(runRow.total ?? 0),
      processed: Number(runRow.processed ?? 0),
      updated: Number(runRow.updated ?? 0),
      skipped: Number(runRow.skipped ?? 0),
      errors: Number(runRow.errors ?? 0),
    };
    const priorDetails = (runRow.details as Record<string, unknown>) ?? {};
    const skippedList: Array<Record<string, unknown>> = Array.isArray(priorDetails.skipped)
      ? [...(priorDetails.skipped as Array<Record<string, unknown>>)] : [];
    const errorList: Array<Record<string, unknown>> = Array.isArray(priorDetails.errors)
      ? [...(priorDetails.errors as Array<Record<string, unknown>>)] : [];

    // Load the in-scope submissions, keyset-paged from the cursor.
    // One query per campaign keeps the page small; the run's row budget
    // (rowLimit) bounds a single invocation so large campaigns complete
    // across runs instead of hitting the 8-minute guard mid-list.
    let submissions: SubmissionWithCampaign[] = [];
    for (const cid of campaignIds.length > 0 ? campaignIds : [null]) {
      let q = supabase
        .from("submissions")
        .select(
          "id, clip_url, platform, views, submitted_views, earnings, status, creator_id, created_at, metrics_fetched_at, fetch_failure_count, campaign:campaigns(id, status, min_payout_views, rate_unit, rate_value, max_earnings_per_post, earning_cap, total_budget, spent_budget)",
        )
        .in("status", ["pending", "approved"])
        .in("platform", ["tiktok", "instagram", "youtube"])
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (cid) q = q.eq("campaign_id", cid);
      if (userId) q = q.eq("creator_id", userId);
      const { data, error: fetchError } = await q;
      if (fetchError) {
        log.error("error fetching submissions", { detail: fetchError.message });
        await finalizeRun({ status: "failed", total: baseCounts.total, processed: baseCounts.processed });
        return jsonResponse({ success: false, error: "View update failed", run_id: runId }, 500, corsHeaders);
      }
      submissions = submissions.concat((data ?? []) as unknown as SubmissionWithCampaign[]);
    }
    // Resume cursor (A-BG-01 / I-DB-05): rows at or before the persisted
    // keyset position were already processed by the partial run; skip
    // them in memory so the run continues instead of re-fetching the top.
    if (resumeCursorCreatedAt && resumeCursorId) {
      submissions = submissions.filter((s) => {
        const c = (s as unknown as { created_at: string }).created_at;
        return c > resumeCursorCreatedAt || (c === resumeCursorCreatedAt && s.id > resumeCursorId);
      });
    }
    // For a fresh (non-resumed) run the total is the in-scope count; for
    // a resumed run it is the original total (rows already processed stay
    // counted). New rows created mid-run are picked up by the next run.
    const total = resumeRunId ? baseCounts.total : submissions.length;
    if (!resumeRunId) {
      await supabase.from("job_runs").update({ total }).eq("id", runId);
    }

    // Dead-lettered submissions (A-BG-05) are excluded up-front so a
    // permanently failing clip stops burning fetch quota every run.
    const { data: dlRows } = await supabase.from("dead_letters")
      .select("submission_id").eq("status", "open");
    const deadLettered = new Set((dlRows ?? []).map((r: { submission_id: string }) => r.submission_id));

    const runStartedAt = Date.now();
    const RUN_TIMEOUT_MS = 8 * 60 * 1000;
    const results: ViewFetchResult[] = [];
    const outcomes: { submissionId: string; outcome: ReturnType<typeof classifyRefreshResult> }[] = [];
    let processed = baseCounts.processed;
    let updated = baseCounts.updated;
    let skipped = baseCounts.skipped;
    let errorCount = baseCounts.errors;
    let timedOut = false;
    let lastCreatedAt: string | null = resumeCursorCreatedAt;
    let lastId: string | null = resumeCursorId;
    let hitRowLimit = false;
    // EARNING CAP: capped (creator, campaign) pairs, cached per run so a
    // campaign with many clips costs one RPC per creator, not one per row.
    const cappedCache = new Map<string, boolean>();

    for (const sub of submissions) {
      if (processed - baseCounts.processed >= rowLimit) { hitRowLimit = true; break; }
      if (Date.now() - runStartedAt > RUN_TIMEOUT_MS) { timedOut = true; break; }

      lastCreatedAt = (sub as unknown as { created_at: string }).created_at ?? lastCreatedAt;
      lastId = sub.id;
      processed++;

      if (deadLettered.has(sub.id)) {
        skipped++;
        skippedList.push({ submission_id: sub.id, reason: "dead-lettered: permanently failing clip, see dead_letters" });
        results.push({ submission_id: sub.id, success: false, error: "Skipped: dead-lettered (permanently failing clip)" });
        continue;
      }

      // EARNING CAP: a capped creator's clips are excluded from ALL
      // refresh operations. Skip BEFORE fetching fresh metrics (no paid
      // fetch is wasted on a clip whose views and earnings are frozen).
      // The accounting RPC is the backstop — it returns a skipped no-op
      // if this check is ever bypassed.
      if (sub.campaign?.earning_cap != null) {
        const capKey = `${sub.creator_id}:${sub.campaign.id}`;
        let capped = cappedCache.get(capKey);
        if (capped === undefined) {
          const { data: capResult } = await supabase.rpc("creator_is_capped", {
            p_creator: sub.creator_id,
            p_campaign: sub.campaign.id,
          });
          capped = capResult === true;
          cappedCache.set(capKey, capped);
        }
        if (capped) {
          skipped++;
          skippedList.push({ submission_id: sub.id, reason: "creator reached the earning cap for this campaign; refresh skipped (no-op)" });
          results.push({ submission_id: sub.id, success: false, error: "Skipped: creator reached the earning cap for this campaign" });
          continue;
        }
      }

      const apiKeyConfigured = sub.platform === "tiktok" ? !!tiktokApiKey
        : sub.platform === "instagram" ? !!instagramApiKey
        : sub.platform === "youtube" ? !!youtubeApiKey : false;

      // A-BG-04: monotonicity — the fetch start time is the freshness
      // stamp. A fetch that started before the stored metrics_fetched_at
      // is stale and must not move views backwards.
      const fetchStartedAt = new Date();
      let result: { views: number; likes: number; comments: number } | null = null;
      try {
        if (sub.platform === "tiktok" && tiktokApiKey) {
          result = await fetchTikTokViews(sub.clip_url, tiktokApiKey);
        } else if (sub.platform === "instagram" && instagramApiKey) {
          result = await fetchInstagramViews(sub.clip_url, instagramApiKey, trustedCron ? (cronSecret ?? "") : (auth?.authorization ?? ""), trustedCron);
        } else if (sub.platform === "youtube" && youtubeApiKey) {
          result = await fetchYouTubeViews(sub.clip_url, youtubeApiKey);
        }
      } catch (fetchErr) {
        log.error("view fetch threw", { submission_id: sub.id, detail: fetchErr instanceof Error ? fetchErr.message : "unknown" });
        result = null;
      }
      const fetchedAt = new Date();

      if (isStaleFetch((sub as unknown as { metrics_fetched_at?: string | null }).metrics_fetched_at, fetchStartedAt)) {
        skipped++;
        skippedList.push({ submission_id: sub.id, reason: "stale fetch: a newer refresh already landed" });
        results.push({ submission_id: sub.id, success: false, error: "Skipped: stale fetch" });
        continue;
      }

      let outcome = classifyRefreshResult(sub.id, sub.platform, apiKeyConfigured, result, false);
      if (outcome.kind === "success" && result) {
        const { error: updateError } = await supabase.rpc("accounting_clip", {
          p_actor: trustedCron ? null : auth?.user.id,
          p_submission: sub.id, p_action: "refresh", p_views: result.views,
          p_likes: result.likes, p_comments: result.comments,
        });
        if (updateError) {
          log.error("accounting_clip refresh failed", { submission_id: sub.id, detail: updateError.message });
          outcome = classifyRefreshResult(sub.id, sub.platform, apiKeyConfigured, result, true);
        } else {
          // Freshness stamp + failure-count reset (non-money columns, so
          // the accounting guard permits this direct service_role write).
          await supabase.from("submissions").update({
            metrics_fetched_at: fetchedAt.toISOString(), fetch_failure_count: 0, last_fetch_error: null,
          }).eq("id", sub.id);
        }
      }

      outcomes.push({ submissionId: sub.id, outcome });
      if (outcome.kind === "success") {
        updated++;
        results.push({ submission_id: sub.id, success: true, views: outcome.views, likes: outcome.likes, comments: outcome.comments });
      } else if (outcome.kind === "zero_views") {
        updated++;
        results.push({ submission_id: sub.id, success: true, views: 0, likes: 0, comments: 0 });
      } else if (outcome.kind === "skipped") {
        skipped++;
        skippedList.push({ submission_id: sub.id, reason: outcome.reason });
        results.push({ submission_id: sub.id, success: false, error: `Skipped: ${outcome.reason}` });
      } else {
        // A-BG-05: count consecutive failures; at the threshold the clip
        // goes to the dead-letter table and is skipped on future runs.
        errorCount++;
        errorList.push({ submission_id: sub.id, error: outcome.reason });
        const failures = Number((sub as unknown as { fetch_failure_count?: number }).fetch_failure_count ?? 0) + 1;
        await supabase.from("submissions").update({
          fetch_failure_count: failures, last_fetch_error: outcome.reason,
        }).eq("id", sub.id);
        if (shouldDeadLetter(failures)) {
          const { error: dlError } = await supabase.from("dead_letters").upsert({
            submission_id: sub.id,
            campaign_id: (sub.campaign?.id ?? campaignId ?? null) as string | null,
            creator_id: sub.creator_id,
            clip_url: sub.clip_url,
            platform: sub.platform,
            failure_count: failures,
            last_error: outcome.reason,
            status: "open",
          }, { onConflict: "submission_id,status" });
          if (dlError) log.error("dead_letters upsert failed", { submission_id: sub.id, detail: dlError.message });
          else log.info("submission dead-lettered", { submission_id: sub.id, failures });
        }
        results.push({ submission_id: sub.id, success: false, error: outcome.reason });
      }

      // Persist the cursor + counts after every row, so a crash or the
      // timeout guard resumes from here instead of re-fetching the top.
      await supabase.from("job_runs").update({
        processed, updated, skipped, errors: errorCount,
        cursor_created_at: lastCreatedAt, cursor_id: lastId,
        details: { skipped: skippedList.slice(-200), errors: errorList.slice(-200) },
      }).eq("id", runId);

      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const counts = tallyRefreshOutcomes(outcomes);
    const runStatus = computeRunStatus({
      total, processed, errors: errorCount, timedOut: timedOut || hitRowLimit,
    });
    log.info("view update complete", {
      run_id: runId, status: runStatus, processed, updated, skipped, errors: errorCount,
    });

    // I-DB-05: ONE spend recompute per campaign at end of run, not one
    // per row (the per-row trigger recompute is suppressed while a run
    // is in progress — see the migration).
    const scopedCampaignIds = [...new Set(
      submissions.map((s) => s.campaign?.id).filter((id): id is string => typeof id === "string"),
    )];
    if (campaignId && !scopedCampaignIds.includes(campaignId)) scopedCampaignIds.push(campaignId);
    if (scope === "all") scopedCampaignIds.push(...campaignIds.filter((id) => !scopedCampaignIds.includes(id)));
    for (const cid of scopedCampaignIds) {
      const { error: recompError } = await supabase.rpc("recompute_campaign_spent", { p_campaign_id: cid });
      if (recompError) log.error("recompute_campaign_spent failed", { campaign_id: cid, detail: recompError.message });
    }

    // === Campaign-end cleanup (B-BE-02 second path; scoped, not global) ===
    // For ended/completed campaigns, reverse earnings on submissions below min_payout_views.
    let reversedCount = 0;
    const completedCampaignIds: string[] = [];
    if (runStatus === "completed") {
      const { data: endedCampaigns } = scopedCampaignIds.length > 0
        ? await supabase
          .from("campaigns")
          .select("id, min_payout_views, rate_unit, rate_value, max_earnings_per_post, total_budget, spent_budget, end_date, status")
          .in("id", scopedCampaignIds)
          .or("status.eq.completed,end_date.lte." + new Date().toISOString())
        : { data: [] as Array<{ id: string; min_payout_views: number | null; rate_unit: number; rate_value: number; max_earnings_per_post: number | null; total_budget: number; spent_budget: number; end_date: string | null; status: string }> };

      for (const campaign of endedCampaigns || []) {
        const minPayoutViews = campaign.min_payout_views || 1000;
        const { data: belowThresholdSubs } = await supabase
          .from("submissions")
          .select("id, views, earnings, creator_id")
          .eq("campaign_id", campaign.id)
          .eq("status", "approved")
          .gt("earnings", 0);
        for (const sub of belowThresholdSubs || []) {
          if (Number(sub.views) < minPayoutViews && Number(sub.earnings) > 0) {
            const { error } = await supabase.rpc("accounting_clip", {
              p_actor: trustedCron ? null : auth?.user.id,
              p_submission: sub.id, p_action: "threshold",
            });
            if (error) { log.error("threshold reversal failed", { submission_id: sub.id, detail: error.message }); continue; }
            reversedCount++;
          }
        }
        if (campaign.status === "active" && campaign.end_date && new Date(campaign.end_date) <= new Date()) {
          await supabase.from("campaigns").update({ status: "completed" }).eq("id", campaign.id);
          log.info("campaign end_date passed; marking as completed", { campaign_id: campaign.id });
          completedCampaignIds.push(campaign.id);
        }
      }
      // B-BE-02: the scheduled completion RPC is the first path; this
      // end-of-run sweep is the second. The RPC also auto-rejects pending
      // clips on completed campaigns (trigger trg_auto_reject_pending_on_campaign_complete).
      const { data: completion, error: completionError } = await supabase.rpc("complete_expired_campaigns");
      if (completionError) {
        log.error("complete_expired_campaigns failed", { detail: completionError.message });
      } else if (completion) {
        const ids = (completion as Record<string, unknown>).campaign_ids as string[] | undefined;
        if (Array.isArray(ids)) {
          for (const id of ids) if (!completedCampaignIds.includes(id)) completedCampaignIds.push(id);
        }
      }
      if (reversedCount > 0) log.info("reversed earnings on submissions below threshold", { reversed: reversedCount });
    }

    // A-BG-02: drain the notification outbox at end of run (best effort;
    // the drainer also runs on its own 15-minute pg_cron schedule).
    try {
      const drainHeaders: Record<string, string> = { "Content-Type": "application/json" };
      if (trustedCron && cronSecret) drainHeaders["x-update-views-token"] = cronSecret;
      else if (auth?.authorization) drainHeaders["Authorization"] = auth.authorization;
      const drainRes = await fetch(`${supabaseUrl}/functions/v1/drain-notification-outbox`, {
        method: "POST", headers: drainHeaders, body: JSON.stringify({}),
      });
      if (!drainRes.ok) log.warn("outbox drain at end of run failed", { status: drainRes.status });
    } catch (drainErr) {
      log.warn("outbox drain at end of run threw", { detail: drainErr instanceof Error ? drainErr.message : "unknown" });
    }

    // A-BG-06: provenance — the run record already carries triggered_by;
    // mirror it into admin_logs so the audit trail attributes cron runs
    // to 'cron' and manual runs to the admin who clicked, consistently.
    await supabase.from("admin_logs").insert({
      admin_id: adminUserId,
      action: "refresh_views",
      target_type: "campaign",
      target_id: campaignId,
      details: {
        run_id: runId, triggered_by: triggeredBy, scope,
        total, processed, updated, skipped, errors: errorCount,
        status: runStatus, reversed: reversedCount,
        completed_campaigns: completedCampaignIds,
      },
    });

    await finalizeRun({
      status: runStatus, total, processed, updated, skipped, errors: errorCount,
      cursor_created_at: lastCreatedAt, cursor_id: lastId,
      details: {
        skipped: skippedList.slice(-200), errors: errorList.slice(-200),
        reversed: reversedCount, completed_campaigns: completedCampaignIds,
        timed_out: timedOut, hit_row_limit: hitRowLimit,
      },
    });

    log.info("daily update complete", { run_id: runId, status: runStatus, errors: errorCount, reversals: reversedCount });

    // A-BG-01: success ONLY when every in-scope row was processed with
    // no errors. Partial runs return success:false + resume_run_id so
    // the caller (cron loop / admin button) can resume from the cursor.
    const failed = runStatus !== "completed";
    return new Response(
      JSON.stringify({
        success: !failed,
        status: runStatus,
        run_id: runId,
        resume_run_id: runStatus === "partial" ? runId : null,
        campaign_id: campaignId,
        user_id: userId,
        total,
        processed,
        updated,
        skipped,
        errors: errorCount,
        warnings: counts.warnings,
        reversed: reversedCount,
        completed_campaigns: completedCampaignIds,
        results: results.slice(0, 500),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: unknown) {
    // L-06: generic message out, detail in server logs only. A crash
    // still finalizes the run as failed (never left 'running' silently
    // — the next claim treats >30m 'running' rows as abandoned anyway).
    log.error("error in update-all-views", { detail: error instanceof Error ? error.message : "unknown" });
    await finalizeRun({ status: "failed", details: { note: "unhandled exception; resume by re-running the same scope" } });
    return new Response(JSON.stringify({ success: false, error: "View update failed", run_id: runId }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
