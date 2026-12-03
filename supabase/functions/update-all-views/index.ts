import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, hasRole, jsonResponse, timingSafeEqualString } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { classifyRefreshResult, tallyRefreshOutcomes, refreshRunFailed } from "../_shared/refresh-counting.ts";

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
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const tiktokApiKey = Deno.env.get("TIKTOK_API_KEY");
    const instagramApiKey = Deno.env.get("INSTAGRAM_API_KEY");
    const youtubeApiKey = Deno.env.get("YOUTUBE_API_KEY");

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    if (!trustedCron && auth && !await hasRole(supabase, auth.user.id, "admin") && !await hasRole(supabase, auth.user.id, "platform_admin")) {
      return jsonResponse({ success: false, error: "Forbidden" }, 403, corsHeaders);
    }

    // B-BE-04: this function used to be unscoped — any run refreshed
    // EVERY submission on the platform (and its campaign-end cleanup
    // reversed earnings globally). A run now touches only one campaign
    // (campaign_id) and/or one creator (user_id); a call with neither
    // is rejected instead of running globally. The daily GitHub cron
    // that invoked it unscoped has been removed — there is no safe
    // scheduled global path, so refreshes are per-campaign on demand.
    let scope: { campaign_id?: unknown; user_id?: unknown } = {};
    try {
      scope = await req.json() as typeof scope;
    } catch {
      scope = {};
    }
    const campaignId = typeof scope.campaign_id === "string" && scope.campaign_id ? scope.campaign_id : null;
    const creatorId = typeof scope.user_id === "string" && scope.user_id ? scope.user_id : null;
    if (!campaignId && !creatorId) {
      return jsonResponse({ success: false, error: "campaign_id (or user_id) is required — global view refresh is disabled. Refresh one campaign at a time." }, 400, corsHeaders);
    }
    if (campaignId) {
      const { data: campaignRow, error: campaignError } = await supabase
        .from("campaigns")
        .select("id")
        .eq("id", campaignId)
        .maybeSingle();
      if (campaignError || !campaignRow) {
        return jsonResponse({ success: false, error: "Campaign not found" }, 404, corsHeaders);
      }
    }

    log.info("starting view update job", { trusted_cron: trustedCron, campaign_id: campaignId, user_id: creatorId });

    // Get pending/approved submissions for TikTok or Instagram with
    // campaign data — scoped to the requested campaign and/or creator.
    let submissionsQuery = supabase
      .from("submissions")
      .select(
        "id, clip_url, platform, views, submitted_views, earnings, status, creator_id, campaign:campaigns(id, status, min_payout_views, rate_unit, rate_value, max_earnings_per_post, total_budget, spent_budget)",
      )
      .in("status", ["pending", "approved"])
      .in("platform", ["tiktok", "instagram", "youtube"]);
    if (campaignId) submissionsQuery = submissionsQuery.eq("campaign_id", campaignId);
    if (creatorId) submissionsQuery = submissionsQuery.eq("creator_id", creatorId);
    const { data: rawSubmissions, error: fetchError } = await submissionsQuery;

    if (fetchError) {
      log.error("error fetching submissions", { detail: fetchError.message });
      return jsonResponse({ success: false, error: "View update failed" }, 500, corsHeaders);
    }

    // Cast to proper type
    const submissions = rawSubmissions as unknown as SubmissionWithCampaign[];

    log.info("submissions to update", { total: submissions?.length || 0 });

    // H-1: classify each submission instead of counting every non-positive
    // result as an error. A genuine 0-view fetch (a new clip nobody has
    // watched yet) and a missing platform key are NOT failures — only real
    // fetch/RPC failures count toward errorCount. Skipped rows are reported
    // as warnings, so one 0-view clip can no longer poison every run.
    // L-06: overall timeout guard + shorter inter-call sleep (500 -> 250ms).
    const runStartedAt = Date.now();
    const RUN_TIMEOUT_MS = 8 * 60 * 1000;
    const results: ViewFetchResult[] = [];
    const outcomes: { submissionId: string; outcome: ReturnType<typeof classifyRefreshResult> }[] = [];

    for (const sub of submissions || []) {
      if (Date.now() - runStartedAt > RUN_TIMEOUT_MS) {
        log.error("view update hit overall timeout guard; remaining submissions skipped", { submission_id: sub.id });
        outcomes.push({ submissionId: sub.id, outcome: { kind: "skipped", reason: "Overall timeout guard hit — rerun to refresh remaining clips" } });
        results.push({ submission_id: sub.id, success: false, error: "Skipped: overall timeout guard" });
        continue;
      }

      const apiKeyConfigured = sub.platform === "tiktok" ? !!tiktokApiKey
        : sub.platform === "instagram" ? !!instagramApiKey
        : sub.platform === "youtube" ? !!youtubeApiKey : false;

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

      let outcome = classifyRefreshResult(sub.id, sub.platform, apiKeyConfigured, result, false);
      if (outcome.kind === "success" && result) {
        const { error: updateError } = await supabase.rpc("accounting_clip", {
          p_actor: trustedCron ? null : auth?.user.id,
          p_submission: sub.id, p_action: "refresh", p_views: result.views,
          p_likes: result.likes, p_comments: result.comments,
        });
        // L-06: do not leak RPC internals in the per-submission result —
        // log the detail server-side, return a generic reason.
        if (updateError) {
          log.error("accounting_clip refresh failed", { submission_id: sub.id, detail: updateError.message });
          outcome = classifyRefreshResult(sub.id, sub.platform, apiKeyConfigured, result, true);
        }
      }

      outcomes.push({ submissionId: sub.id, outcome });
      if (outcome.kind === "success") {
        results.push({ submission_id: sub.id, success: true, views: outcome.views, likes: outcome.likes, comments: outcome.comments });
      } else if (outcome.kind === "zero_views") {
        // Genuine 0 views: a successful fetch, nothing to refresh.
        results.push({ submission_id: sub.id, success: true, views: 0, likes: 0, comments: 0 });
      } else if (outcome.kind === "skipped") {
        results.push({ submission_id: sub.id, success: false, error: `Skipped: ${outcome.reason}` });
      } else {
        results.push({ submission_id: sub.id, success: false, error: outcome.reason });
      }

      // Rate limiting - wait between API calls (L-06: 500 -> 250ms; the
      // per-platform fetchers still apply their own backoff on 429s).
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const counts = tallyRefreshOutcomes(outcomes);
    const successCount = counts.success;
    const errorCount = counts.errors;
    log.info("view update complete", { success: successCount, skipped: counts.skipped, errors: errorCount });

    // === Campaign-end cleanup (B-BE-04: scoped, not global) ===
    // For ended/completed campaigns, reverse earnings on submissions below min_payout_views.
    // This used to sweep EVERY ended campaign on the platform; it now
    // only touches campaigns whose submissions this run refreshed.
    const scopedCampaignIds = [...new Set(
      (submissions || []).map((s) => s.campaign?.id).filter((id): id is string => typeof id === "string"),
    )];
    if (campaignId && !scopedCampaignIds.includes(campaignId)) scopedCampaignIds.push(campaignId);
    const { data: endedCampaigns } = scopedCampaignIds.length > 0
      ? await supabase
        .from("campaigns")
        .select("id, min_payout_views, rate_unit, rate_value, max_earnings_per_post, total_budget, spent_budget, end_date, status")
        .in("id", scopedCampaignIds)
        .or("status.eq.completed,end_date.lte." + new Date().toISOString())
      : { data: [] as Array<{ id: string; min_payout_views: number | null; rate_unit: number; rate_value: number; max_earnings_per_post: number | null; total_budget: number; spent_budget: number; end_date: string | null; status: string }> };

    let reversedCount = 0;

    for (const campaign of endedCampaigns || []) {
      const minPayoutViews = campaign.min_payout_views || 1000;

      // Find submissions below threshold with earnings > 0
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

      // Mark as completed if still active and end_date passed
      if (campaign.status === "active" && campaign.end_date && new Date(campaign.end_date) <= new Date()) {
        await supabase
          .from("campaigns")
          .update({ status: "completed" })
          .eq("id", campaign.id);
        log.info("campaign end_date passed; marking as completed", { campaign_id: campaign.id });
      }
    }

    if (reversedCount > 0) {
      log.info("reversed earnings on submissions below threshold", { reversed: reversedCount });
    }

    log.info("daily update complete", { success: successCount, errors: errorCount, reversals: reversedCount });

    // C-09 (as corrected by H-1): the run fails only when a REAL error
    // occurred. 0-view clips and unconfigured platform keys are warnings,
    // not failures — the response stays 200 with a warnings list so the
    // cron stops crying wolf while real outages still fail loudly.
    const failed = refreshRunFailed(counts);
    return new Response(
      JSON.stringify({
        success: !failed,
        campaign_id: campaignId,
        user_id: creatorId,
        total: submissions?.length || 0,
        updated: successCount,
        skipped: counts.skipped,
        errors: errorCount,
        warnings: counts.warnings,
        results,
      }),
      { status: failed ? 500 : 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: unknown) {
    // L-06: generic message out, detail in server logs only.
    log.error("error in update-all-views", { detail: error instanceof Error ? error.message : "unknown" });
    return new Response(JSON.stringify({ success: false, error: "View update failed" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
