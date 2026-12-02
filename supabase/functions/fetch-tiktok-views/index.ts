import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, jsonResponse, signMetricsAssertion, type AuthContext } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { fetchVideoViaViewsScraper } from "../_shared/scraper-api.ts";

interface TikTokRequest {
  video_url: string;
  /** Optional: bind the minted assertion to this submission (audit H-04). */
  submission_id?: string;
}

// Author handle from a full TikTok URL (/@handle/video/<id>). Free — no
// API call — so the ownership check can run before any paid fetch.
function extractAuthorHandle(url: string): string | null {
  const match = url.match(/\/@([^/?#]+)\/video\//);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

// Extract video ID from TikTok URL
function extractVideoId(url: string): string | null {
  try {
    let cleanUrl = (url || "").trim();
    if (!cleanUrl) return null;
    if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
      cleanUrl = "https://" + cleanUrl;
    }
    const videoMatch = cleanUrl.match(/\/video\/(\d+)/);
    if (videoMatch && videoMatch[1]) return videoMatch[1];
    const urlWithoutQuery = cleanUrl.split("?")[0];
    const parts = urlWithoutQuery.split("/");
    const lastPart = parts[parts.length - 1];
    if (lastPart && /^\d{15,}$/.test(lastPart)) return lastPart;
    return null;
  } catch {
    return null;
  }
}

function isShortUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && ["vm.tiktok.com", "vt.tiktok.com"].includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function expandShortUrl(shortUrl: string): Promise<string> {
  let currentUrl = shortUrl;
  const headers = {
    "User-Agent": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  };
  try {
    for (let i = 0; i < 5; i++) {
      const response = await fetch(currentUrl, { method: "HEAD", headers, redirect: "manual" });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (location) {
          const nextUrl = new URL(location, currentUrl);
          if (nextUrl.protocol !== "https:" || !["vm.tiktok.com", "vt.tiktok.com", "tiktok.com", "www.tiktok.com"].includes(nextUrl.hostname.toLowerCase())) break;
          currentUrl = nextUrl.href;
          if (currentUrl.includes("/video/")) return currentUrl;
          continue;
        }
      }
      break;
    }
  } catch (error) {
    console.error("Expansion error:", error);
  }
  return currentUrl;
}

// Scrape Creators API
async function fetchViaScrapeCreators(videoUrl: string): Promise<{ views: number; likes: number; comments: number; author: string | null; description: string | null } | null> {
  try {
    const apiKey = Deno.env.get('SCRAPE_CREATORS_API_KEY');
    if (!apiKey) return null;
    console.log("Trying Scrape Creators API...");
    
    const apiUrl = `https://api.scrapecreators.com/v2/tiktok/video?url=${encodeURIComponent(videoUrl)}`;
    const response = await fetch(apiUrl, {
      method: "GET",
      headers: {
        "x-api-key": apiKey,
        "Accept": "application/json",
      },
    });

    if (!response.ok) {
      console.error("Scrape Creators API error:", response.status);
      const errorText = await response.text();
      console.error("Error response:", errorText);
      return null;
    }

    const data = await response.json();
    
    if (!data?.aweme_detail) {
      console.error("Scrape Creators returned no aweme_detail");
      return null;
    }

    const awemeDetail = data.aweme_detail;
    const statistics = awemeDetail.statistics || {};
    const author = awemeDetail.author || {};

    const result = {
      views: statistics.play_count || 0,
      likes: statistics.digg_count || 0,
      comments: statistics.comment_count || 0,
      author: author.unique_id || null,
      description: awemeDetail.desc || null,
    };

    console.log("Scrape Creators success - views:", result.views, "likes:", result.likes, "comments:", result.comments);
    return result;
  } catch (error) {
    console.error("Scrape Creators error:", error);
    return null;
  }
}


// ReefAPI (the site's own key) — TikTok video detail. Counts are
// rounded to 3 significant digits at large sizes, so a win here is
// marked approximate in the response. Third way of the ladder: after
// the exact routes (ScrapeCreators, scraper/Scrapling), before the
// direct fallbacks.
async function fetchViaReefAPI(videoId: string): Promise<{ views: number; likes: number; comments: number; author: string | null; description: string | null } | null> {
  try {
    const apiKey = Deno.env.get("REEF_API_KEY");
    if (!apiKey) return null;
    console.log("Trying ReefAPI video_detail...");
    const response = await fetch("https://api.reefapi.com/tiktok/v1/video_detail", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "Accept": "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ video_id: videoId }),
    });
    if (!response.ok) {
      console.error("ReefAPI error:", response.status);
      await response.text();
      return null;
    }
    const data = await response.json();
    const video = data?.data?.video;
    if (!video) {
      console.error("ReefAPI returned no video");
      return null;
    }
    // stats carries the rounded snake_case counts; statsV2 mirrors
    // them as strings. Never use stats.playCount — it overflows int32
    // above ~2.147B views (a 2.4B-view video reads back negative).
    const stats = video.stats ?? {};
    const statsV2 = video.statsV2 ?? {};
    const num = (value: unknown): number => {
      const n = typeof value === "string" ? Number.parseInt(value, 10) : Number(value);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const result = {
      views: num(stats.play_count ?? statsV2.playCount),
      likes: num(stats.like_count ?? statsV2.diggCount),
      comments: num(stats.comment_count ?? statsV2.commentCount),
      author: video.author?.uniqueId ?? video.author?.username ?? null,
      description: video.description ?? null,
    };
    console.log("ReefAPI success - views:", result.views, "author:", result.author);
    return result;
  } catch (error) {
    console.error("ReefAPI error:", error);
    return null;
  }
}


serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await authenticateRequest(req);
    if (!auth) return jsonResponse({ success: false, error: "Unauthorized" }, 401, corsHeaders);
    // M-27: banned callers cannot fetch metrics.
    if (auth.banned) return jsonResponse({ success: false, error: "This account is banned" }, 403, corsHeaders);
    // B-11: per-user rate limit BEFORE any paid scraper call, so one
    // account cannot burn the Scrape Creators quota in a burst.
    const rateLimit = checkRateLimit(`fetch-tiktok-views:${auth.user.id}`);
    if (!rateLimit.allowed) {
      return jsonResponse({ success: false, error: "Rate limit exceeded. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(rateLimit.retryAfterSeconds) });
    }
    const { video_url, submission_id } = (await req.json()) as TikTokRequest;

    if (!video_url) {
      return new Response(JSON.stringify({ error: "video_url is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let targetUrl = video_url.trim();
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = `https://${targetUrl}`;
    let parsedTarget: URL;
    try {
      parsedTarget = new URL(targetUrl);
    } catch {
      return jsonResponse({ success: false, error: "Invalid TikTok URL" }, 400, corsHeaders);
    }
    const approvedHosts = ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"];
    if (parsedTarget.protocol !== "https:" || !approvedHosts.includes(parsedTarget.hostname.toLowerCase())) {
      return jsonResponse({ success: false, error: "A valid TikTok video URL is required" }, 400, corsHeaders);
    }
    console.log(`Original URL: ${targetUrl}`);

    // Expand short URLs
    if (isShortUrl(targetUrl)) {
      targetUrl = await expandShortUrl(targetUrl);
      console.log(`Expanded URL: ${targetUrl}`);
    }

    if (!extractVideoId(targetUrl)) {
      return jsonResponse({ success: false, error: "Could not extract video ID from URL", error_code: "invalid_url" }, 400, corsHeaders);
    }

    // M-25: check ownership BEFORE the paid Scrape Creators call, using
    // the author handle already in the URL (free). Bare /video/<id> links
    // carry no handle, so for those the paid call still runs first and
    // ownership is checked on its returned author below — documented
    // fallback, unavoidable: TikTok exposes no free video->author lookup.
    const urlAuthor = extractAuthorHandle(targetUrl);
    if (urlAuthor && !await isAdminOrOwnVerifiedAccount(auth.serviceClient, auth.user.id, urlAuthor)) {
      return jsonResponse({ success: false, error: "The video must belong to one of your verified TikTok accounts" }, 403, corsHeaders);
    }

    if (!targetUrl.startsWith("http")) {
      targetUrl = "https://" + targetUrl;
    }

    // Try Scrape Creators API
    let result = await fetchViaScrapeCreators(targetUrl);

    // Our own views-scraper API (Scrapling first inside it — exact
    // TikTok fields, no provider key needed). Second way of the ladder.
    // Its `author` is the handle, which is what the ownership check
    // below compares against the user's verified accounts.
    if (!result || result.views <= 0) {
      const viaScraper = await fetchVideoViaViewsScraper(targetUrl);
      if (viaScraper && viaScraper.views > 0) {
        result = {
          views: viaScraper.views,
          likes: viaScraper.likes,
          comments: viaScraper.comments,
          author: viaScraper.author,
          description: viaScraper.description,
        };
      }
    }

    // ReefAPI — rounded counts, so a win here is marked approximate.
    // Third way of the ladder, after the exact routes.
    let approximate = false;
    if (!result || result.views <= 0) {
      const videoId = extractVideoId(targetUrl);
      if (videoId) {
        const viaReef = await fetchViaReefAPI(videoId);
        if (viaReef && viaReef.views > 0) {
          result = viaReef;
          approximate = true;
        }
      }
    }

    // If we got stats, return them
    if (result && result.views > 0) {
      if (!await isAdminOrOwnVerifiedAccount(auth.serviceClient, auth.user.id, result.author)) {
        return jsonResponse({ success: false, error: "The video must belong to one of your verified TikTok accounts" }, 403, corsHeaders);
      }
      const metricsAssertion = await signMetricsAssertion({
        userId: auth.user.id,
        videoUrl: video_url.trim(),
        views: result.views,
        likes: result.likes,
        comments: result.comments,
        // H-04: bind the assertion to the submission when the caller knows
        // it (insert-first flow); omitted for the legacy fetch-first flow.
        ...(typeof submission_id === "string" && submission_id ? { submissionId: submission_id } : {}),
      });
      const response = {
        success: true,
        video_id: extractVideoId(targetUrl),
        play_count: result.views,
        like_count: result.likes,
        comment_count: result.comments,
        author: result.author,
        description: result.description,
        metrics_assertion: metricsAssertion,
        // ReefAPI rounds counts to 3 significant digits — never
        // present those as exact.
        ...(approximate ? { approximate: true } : {}),
      };

      console.log("TikTok metrics lookup completed", { videoId: response.video_id });
      return new Response(JSON.stringify(response), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // If scraping failed, return error
    return new Response(
      JSON.stringify({
        success: false,
        error: "Could not fetch video data. Please check the URL and ensure the video is public.",
        error_code: "scrape_failed",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: unknown) {
    console.error("Error in fetch-tiktok-views:", error);
    return new Response(JSON.stringify({ error: "Could not fetch video data" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

async function isAdminOrOwnVerifiedAccount(serviceClient: AuthContext["serviceClient"], userId: string, author: string | null): Promise<boolean> {
  const { data: isAdmin } = await serviceClient.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (isAdmin) return true;
  if (!author) return false;
  const { data: accounts, error } = await serviceClient
    .from("social_accounts")
    .select("username")
    .eq("user_id", userId)
    .eq("platform", "tiktok")
    .eq("verified", true);
  if (error) return false;
  const normalize = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
  return (accounts ?? []).some((account: { username: string }) => normalize(account.username) === normalize(author));
}
