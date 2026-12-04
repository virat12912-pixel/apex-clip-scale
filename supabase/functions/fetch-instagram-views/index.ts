import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, jsonResponse, signMetricsAssertion, timingSafeEqualString, type AuthContext } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { checkRateLimitDb } from "../_shared/rate-limit-db.ts";
import { fetchVideoViaViewsScraper } from "../_shared/scraper-api.ts";
import { canonicalClipKey } from "../_shared/normalize-clip-url.ts";

interface InstagramRequest {
  video_url: string;
  /** Optional: bind the minted assertion to this submission (audit H-04). */
  submission_id?: string;
}

interface ScrapedResult {
  views: number;
  likes: number;
  comments: number;
  author: string | null;
  description: string | null;
}

// Extract reel ID/shortcode from Instagram URL
function extractReelId(url: string): string | null {
  const patterns = [
    /instagram\.com\/(?:p|reel|reels)\/([\w-]+)/i,
    // B2: profile-scoped form copied from a profile page, e.g.
    // instagram.com/<username>/reel/<id>/ — the username segment sits
    // between the domain and the reel path.
    /instagram\.com\/[\w.]+\/(?:p|reel|reels)\/([\w-]+)/i,
    /instagr\.am\/(?:p|reel)\/([\w-]+)/i,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) return match[1];
  }
  return null;
}

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-Fetch-Mode": "navigate",
};

const INSTAGRAM_PATHS = ["reel", "p"] as const;

interface RapidApiFetchResult {
  result: ScrapedResult | null;
  errorCode?: "rate_limited" | "quota_exceeded" | "api_error";
}

function parseScrapedPayload(payload: string): ScrapedResult {
  let views = 0;
  let likes = 0;
  let comments = 0;
  let author: string | null = null;
  let description: string | null = null;

  const viewMatch = payload.match(/"video_view_count"\s*:\s*(\d+)/);
  if (viewMatch?.[1]) views = Number.parseInt(viewMatch[1], 10);

  const playMatch = payload.match(/"video_play_count"\s*:\s*(\d+)/);
  if (!views && playMatch?.[1]) views = Number.parseInt(playMatch[1], 10);

  const playCountMatch = payload.match(/"play_count"\s*:\s*(\d+)/);
  if (!views && playCountMatch?.[1]) views = Number.parseInt(playCountMatch[1], 10);

  const textViewMatch = payload.match(/([\d,]+)\s*views/i);
  if (!views && textViewMatch?.[1]) {
    views = Number.parseInt(textViewMatch[1].replace(/,/g, ""), 10);
  }

  const likeMatch = payload.match(/"edge_media_preview_like"\s*:\s*\{\s*"count"\s*:\s*(\d+)/);
  if (likeMatch?.[1]) likes = Number.parseInt(likeMatch[1], 10);

  const likeCountMatch = payload.match(/"like_count"\s*:\s*(\d+)/);
  if (!likes && likeCountMatch?.[1]) likes = Number.parseInt(likeCountMatch[1], 10);

  const commentMatch = payload.match(/"edge_media_preview_comment"\s*:\s*\{\s*"count"\s*:\s*(\d+)/);
  if (commentMatch?.[1]) comments = Number.parseInt(commentMatch[1], 10);

  const commentCountMatch = payload.match(/"comment_count"\s*:\s*(\d+)/);
  if (!comments && commentCountMatch?.[1]) comments = Number.parseInt(commentCountMatch[1], 10);

  const authorMatch = payload.match(/"username"\s*:\s*"([^"]+)"/);
  if (authorMatch?.[1]) author = authorMatch[1];

  const captionJsonMatch = payload.match(/"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (captionJsonMatch?.[1]) {
    try {
      description = JSON.parse(`"${captionJsonMatch[1]}"`);
    } catch {
      description = null;
    }
  }

  return { views, likes, comments, author, description };
}

// ─── Method 0: Apify Instagram scraper (primary) ─────────────────────────
// E5: bounded (25s client abort, 25s actor timeout) so a slow Apify
// run cannot eat the whole edge-function budget. Apify reads this reel in
// ~18s when warm; the old 45s abort let one slow step kill the call.
async function fetchViaApify(videoUrl: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  const token = Deno.env.get("APIFY_API_TOKEN");
  if (!token) {
    console.log("APIFY_API_TOKEN not configured, skipping Apify");
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    console.log("Trying Apify instagram-scraper for:", videoUrl);
    const response = await fetch(
      "https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?timeout=25",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          directUrls: [videoUrl],
          resultsType: "posts",
          resultsLimit: 1,
          addParentData: false,
        }),
        signal: overallSignal
          ? AbortSignal.any([overallSignal, controller.signal])
          : controller.signal,
      },
    );

    if (!response.ok) {
      const body = await response.text();
      console.error(`Apify error [${response.status}]: ${body.slice(0, 400)}`);
      return null;
    }

    const items = await response.json();
    const item = Array.isArray(items) ? items[0] : null;
    if (!item) {
      console.error("Apify returned no items for", videoUrl);
      return null;
    }
    if (item.error) {
      console.error("Apify item error:", item.error, item.errorDescription || "");
      return null;
    }

    const result: ScrapedResult = {
      views: item.videoPlayCount || item.videoViewCount || item.playCount || item.viewCount || 0,
      likes: item.likesCount && item.likesCount > 0 ? item.likesCount : 0,
      comments: item.commentsCount && item.commentsCount > 0 ? item.commentsCount : 0,
      author: item.ownerUsername || null,
      description: item.caption || null,
    };

    console.log("Apify success - views:", result.views, "author:", result.author);
    return result;
  } catch (error) {
    console.error("Apify request failed:", error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ─── SocialCrawl single-post API (after Apify, 1 credit per call) ───────
async function fetchViaSocialCrawl(videoUrl: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  const apiKey = Deno.env.get("SOCIALCRAWL_API_KEY");
  if (!apiKey) {
    console.log("SOCIALCRAWL_API_KEY not configured, skipping SocialCrawl");
    return null;
  }

  try {
    console.log("Trying SocialCrawl /v1/instagram/post for:", videoUrl);
    const response = await fetch(
      `https://www.socialcrawl.dev/v1/instagram/post?url=${encodeURIComponent(videoUrl)}`,
      {
        method: "GET",
        headers: {
          "x-api-key": apiKey,
          Accept: "application/json",
        },
        // E5: bound — this call previously had no timeout at all.
        signal: overallSignal
          ? AbortSignal.any([overallSignal, AbortSignal.timeout(10_000)])
          : AbortSignal.timeout(10_000),
      },
    );

    if (!response.ok) {
      console.error("SocialCrawl error:", response.status);
      await response.text();
      return null;
    }

    const data = await response.json();
    const post = data?.data?.post;
    if (!post) {
      console.error("SocialCrawl returned no post data");
      return null;
    }

    const engagement = post.engagement ?? {};
    const result: ScrapedResult = {
      views: engagement.views ?? post.ext?.video_view_count ?? post.ext?.instagram_views ?? 0,
      likes: engagement.likes ?? 0,
      comments: engagement.comments ?? 0,
      author: post.author?.username ?? null,
      description: post.content?.text ?? null,
    };

    console.log("SocialCrawl success - views:", result.views, "author:", result.author);
    return result;
  } catch (error) {
    console.error("SocialCrawl request failed:", error);
    return null;
  }
}

// ─── Method 2: Instagram Embed page ─────────────────────────────────────
async function fetchViaEmbed(shortcode: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  for (const path of INSTAGRAM_PATHS) {
    try {
      console.log(`Trying Instagram embed page via /${path}/...`);

      const embedUrl = `https://www.instagram.com/${path}/${shortcode}/embed/captioned/`;
      const response = await fetch(embedUrl, {
        method: "GET",
        headers: BROWSER_HEADERS,
        redirect: "follow",
        // E5: bound — free direct fetches previously had no timeout.
        signal: overallSignal
          ? AbortSignal.any([overallSignal, AbortSignal.timeout(6_000)])
          : AbortSignal.timeout(6_000),
      });

      if (!response.ok) {
        console.error(`Embed page error (${path}):`, response.status);
        await response.text();
        continue;
      }

      const html = await response.text();
      const parsed = parseScrapedPayload(html);

      if (parsed.views > 0 || parsed.author) {
        console.log(`Embed success (${path}) - views:`, parsed.views, "author:", parsed.author);
        return parsed;
      }
    } catch (error) {
      console.error(`Embed error (${path}):`, error);
    }
  }

  console.log("Embed page: no data extracted");
  return null;
}

// ─── Method 2: Instagram GraphQL API ────────────────────────────────────
async function fetchViaGraphQL(shortcode: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  const docIds = [
    "8845758582119845",
    "10015901848480474",
    "17891344298141564",
  ];

  for (const docId of docIds) {
    try {
      console.log(`Trying Instagram GraphQL with doc_id ${docId}...`);

      const variables = JSON.stringify({
        shortcode,
        child_comment_count: 0,
        fetch_comment_count: 0,
        parent_comment_count: 0,
        has_threaded_comments: false,
      });

      const response = await fetch("https://www.instagram.com/graphql/query", {
        method: "POST",
        headers: {
          ...BROWSER_HEADERS,
          "Content-Type": "application/x-www-form-urlencoded",
          "X-IG-App-ID": "936619743392459",
          "X-Requested-With": "XMLHttpRequest",
          "X-ASBD-ID": "129477",
          "X-IG-WWW-Claim": "0",
        },
        body: `av=0&__d=www&__user=0&__a=1&__req=1&__hs=0&dpr=1&__ccg=UNKNOWN&__rev=0&__s=0&__hsi=0&__comet_req=0&lsd=0&jazoest=0&__spin_r=0&__spin_b=trunk&__spin_t=0&__jssesw=0&fb_api_caller_class=RelayModern&fb_api_req_friendly_name=PolarisPostActionLoadPostQueryQuery&variables=${encodeURIComponent(variables)}&server_timestamps=true&doc_id=${docId}`,
        // E5: bound — free direct fetches previously had no timeout.
        signal: overallSignal
          ? AbortSignal.any([overallSignal, AbortSignal.timeout(6_000)])
          : AbortSignal.timeout(6_000),
      });

      if (!response.ok) {
        console.error(`GraphQL doc_id ${docId} error:`, response.status);
        await response.text();
        continue;
      }

      const data = await response.json();
      const media = data?.data?.xdt_shortcode_media;

      if (!media) {
        console.error(`No media data for doc_id ${docId}`);
        continue;
      }

      const captionEdges = media.edge_media_to_caption?.edges || [];
      const caption = captionEdges[0]?.node?.text || null;

      const result: ScrapedResult = {
        views: media.video_view_count || media.video_play_count || 0,
        likes: media.edge_media_preview_like?.count || 0,
        comments: media.edge_media_preview_comment?.count || media.edge_media_to_parent_comment?.count || 0,
        author: media.owner?.username || null,
        description: caption,
      };

      console.log("GraphQL success - views:", result.views, "author:", result.author);
      return result;
    } catch (error) {
      console.error(`GraphQL doc_id ${docId} error:`, error);
    }
  }

  return null;
}

// ─── Method 3: Instagram web API ────────────────────────────────────────
async function fetchViaMobileApi(shortcode: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  for (const path of INSTAGRAM_PATHS) {
    try {
      console.log(`Trying Instagram web info API via /${path}/...`);

      const response = await fetch(`https://www.instagram.com/${path}/${shortcode}/?__a=1&__d=dis`, {
        method: "GET",
        headers: {
          "User-Agent": "Instagram 275.0.0.27.98 Android (33/13; 420dpi; 1080x2400; samsung; SM-G991B; o1s; exynos2100; en_US; 458229258)",
          "Accept": "*/*",
          "X-IG-App-ID": "936619743392459",
        },
        // E5: bound — free direct fetches previously had no timeout.
        signal: overallSignal
          ? AbortSignal.any([overallSignal, AbortSignal.timeout(6_000)])
          : AbortSignal.timeout(6_000),
      });

      if (!response.ok) {
        console.error(`Mobile API error (${path}):`, response.status);
        await response.text();
        continue;
      }

      const data = await response.json();
      const item = data?.graphql?.shortcode_media || data?.items?.[0];

      if (!item) {
        console.log(`No data from mobile API (${path})`);
        continue;
      }

      const result: ScrapedResult = {
        views: item.video_view_count || item.video_play_count || item.play_count || 0,
        likes: item.edge_media_preview_like?.count || item.like_count || 0,
        comments: item.edge_media_preview_comment?.count || item.comment_count || 0,
        author: item.owner?.username || item.user?.username || null,
        description: item.edge_media_to_caption?.edges?.[0]?.node?.text || item.caption?.text || null,
      };

      if (result.views > 0 || result.author) {
        console.log(`Mobile API success (${path}) - views:`, result.views, "author:", result.author);
        return result;
      }
    } catch (error) {
      console.error(`Mobile API error (${path}):`, error);
    }
  }

  return null;
}

// ─── Method 4: HTML page scraping ───────────────────────────────────────
async function fetchViaHTMLScrape(shortcode: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  for (const path of INSTAGRAM_PATHS) {
    try {
      console.log(`Trying Instagram HTML scrape via /${path}/...`);

      const response = await fetch(`https://www.instagram.com/${path}/${shortcode}/`, {
        method: "GET",
        headers: BROWSER_HEADERS,
        redirect: "follow",
        // E5: bound — free direct fetches previously had no timeout.
        signal: overallSignal
          ? AbortSignal.any([overallSignal, AbortSignal.timeout(6_000)])
          : AbortSignal.timeout(6_000),
      });

      if (!response.ok) {
        console.error(`HTML scrape error (${path}):`, response.status);
        await response.text();
        continue;
      }

      const html = await response.text();
      const parsed = parseScrapedPayload(html);

      if (parsed.views > 0 || parsed.author) {
        console.log(`HTML scrape success (${path}) - views:`, parsed.views, "author:", parsed.author);
        return parsed;
      }
    } catch (error) {
      console.error(`HTML scrape error (${path}):`, error);
    }
  }

  return null;
}

// ─── Method 5: Jina AI proxy page scrape (free fallback) ────────────────
async function fetchViaJinaProxy(shortcode: string, overallSignal?: AbortSignal): Promise<ScrapedResult | null> {
  for (const path of INSTAGRAM_PATHS) {
    try {
      console.log(`Trying Jina proxy scrape via /${path}/...`);

      const response = await fetch(`https://r.jina.ai/http://www.instagram.com/${path}/${shortcode}/`, {
        method: "GET",
        headers: {
          "User-Agent": BROWSER_HEADERS["User-Agent"],
          Accept: "text/plain, text/markdown, */*",
        },
        // E5: bound — free direct fetches previously had no timeout.
        signal: overallSignal
          ? AbortSignal.any([overallSignal, AbortSignal.timeout(6_000)])
          : AbortSignal.timeout(6_000),
      });

      if (!response.ok) {
        console.error(`Jina proxy error (${path}):`, response.status);
        await response.text();
        continue;
      }

      const text = await response.text();
      const parsed = parseScrapedPayload(text);

      if (parsed.views > 0 || parsed.author) {
        console.log(`Jina proxy success (${path}) - views:`, parsed.views, "author:", parsed.author);
        return parsed;
      }
    } catch (error) {
      console.error(`Jina proxy error (${path}):`, error);
    }
  }

  return null;
}

// ─── Method 6: instagram120 API (primary paid provider) ──
async function fetchViaInstagram120(shortcode: string, apiKey: string, overallSignal?: AbortSignal): Promise<RapidApiFetchResult> {
  try {
    console.log("Trying instagram120 /api/instagram/links...");

    const reelUrl = `https://www.instagram.com/reel/${shortcode}/`;
    const response = await fetch("https://instagram120.p.rapidapi.com/api/instagram/links", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": "instagram120.p.rapidapi.com",
      },
      body: JSON.stringify({ url: reelUrl }),
      // E5: bound — this call previously had no timeout at all.
      signal: overallSignal
        ? AbortSignal.any([overallSignal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      const data = await response.json();
      console.log("instagram120 raw response keys:", Object.keys(data));

      // Navigate nested response structures
      const item = data?.data || data?.result || data?.media || data?.graphql?.shortcode_media || data?.items?.[0] || data;

      if (!item || (typeof item === 'object' && Object.keys(item).length === 0)) {
        console.error("Empty response from instagram120");
        return { result: null, errorCode: "api_error" };
      }

      const result: ScrapedResult = {
        views: item.video_view_count || item.video_play_count || item.play_count || item.view_count || 0,
        likes: item.like_count || item.edge_media_preview_like?.count || 0,
        comments: item.comment_count || item.edge_media_preview_comment?.count || 0,
        author: item.user?.username || item.owner?.username || null,
        description: item.caption?.text || item.edge_media_to_caption?.edges?.[0]?.node?.text || null,
      };

      if (result.views > 0 || result.author) {
        console.log("instagram120 success - views:", result.views, "author:", result.author);
        return { result };
      }

      // Try parsing the raw response with our general parser
      const rawText = JSON.stringify(data);
      const parsed = parseScrapedPayload(rawText);
      if (parsed.views > 0 || parsed.author) {
        console.log("instagram120 parsed success - views:", parsed.views, "author:", parsed.author);
        return { result: parsed };
      }

      return { result: null, errorCode: "api_error" };
    }

    const errorText = await response.text();
    console.error("instagram120 error:", response.status, errorText);

    if (/monthly quota|exceeded.*quota|upgrade your plan/i.test(errorText)) {
      return { result: null, errorCode: "quota_exceeded" };
    }
    if (response.status === 403 && /not subscribed/i.test(errorText)) {
      return { result: null, errorCode: "api_error" };
    }
    return { result: null, errorCode: response.status === 429 ? "rate_limited" : "api_error" };
  } catch (error) {
    console.error("instagram120 error:", error);
    return { result: null, errorCode: "api_error" };
  }
}

// ─── Method 7: RapidAPI instagram-scraper21 (paid fallback) ────────────
// E5: single attempt, bounded — the old 2-attempt loop with backoff
// sleeps could add seconds after the overall ladder budget was spent.
async function fetchViaRapidApi(shortcode: string, apiKey: string, overallSignal?: AbortSignal): Promise<RapidApiFetchResult> {
  try {
    console.log("Trying RapidAPI instagram-scraper21...");

    const apiUrl = `https://instagram-scraper21.p.rapidapi.com/api/v1/post-info?code=${shortcode}`;
    const response = await fetch(apiUrl, {
      method: "GET",
      headers: {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": "instagram-scraper21.p.rapidapi.com",
      },
      signal: overallSignal
        ? AbortSignal.any([overallSignal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      const data = await response.json();
      const postData = data?.data?.post;

      if (!postData) {
        console.error("No post data in RapidAPI response");
        return { result: null, errorCode: "api_error" };
      }

      const captionEdges = postData.edge_media_to_caption?.edges || [];
      const caption = captionEdges[0]?.node?.text || null;
      const likeCount = postData.edge_media_preview_like?.count || 0;

      const result: ScrapedResult = {
        views: postData.video_view_count || 0,
        likes: likeCount,
        comments: postData.edge_media_preview_comment?.count || 0,
        author: postData.owner?.username || null,
        description: caption,
      };

      console.log("RapidAPI scraper21 success - views:", result.views, "author:", result.author);
      return { result };
    }

    const errorText = await response.text();
    console.error("RapidAPI scraper21 error:", response.status, errorText);

    const quotaExceeded = /monthly quota|exceeded.*quota|credits|upgrade your plan/i.test(errorText);
    if (response.status === 429 && quotaExceeded) {
      return { result: null, errorCode: "quota_exceeded" };
    }

    if ([400, 401, 403, 404].includes(response.status)) {
      return { result: null, errorCode: "api_error" };
    }

    return { result: null, errorCode: response.status === 429 ? "rate_limited" : "api_error" };
  } catch (error) {
    console.error("RapidAPI scraper21 error:", error);
    return { result: null, errorCode: "api_error" };
  }
}

// ─── oEmbed for author info fallback ─────────────────────────────────────
async function fetchOEmbed(url: string): Promise<{ author: string | null; description: string | null } | null> {
  try {
    console.log("Trying Instagram oEmbed...");
    const oembedUrl = `https://api.instagram.com/oembed/?url=${encodeURIComponent(url)}`;
    const response = await fetch(oembedUrl, {
      headers: { "User-Agent": BROWSER_HEADERS["User-Agent"] },
      // E5: bound — this call previously had no timeout at all, and it
      // runs twice per fetch (ownership pre-check + failure path).
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      await response.text();
      return null;
    }

    const data = await response.json();
    return {
      author: data.author_name || null,
      description: data.title || null,
    };
  } catch {
    return null;
  }
}

// ─── Main handler ────────────────────────────────────────────────────────
serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await authenticateRequest(req);
    const cronSecret = Deno.env.get("UPDATE_VIEWS_CRON_SECRET");
    // FRAUD-7 / UNI-D-01: either cron header name is accepted so the
    // scheduled refresh worker is exempt whichever it sends (matches
    // fetch-tiktok-views / fetch-youtube-views).
    const internalToken = req.headers.get("x-internal-update-token") ?? req.headers.get("x-update-views-token");
    // L-06: timing-safe comparison for the internal cron token (never `===`).
    const trustedInternal = Boolean(cronSecret && internalToken && timingSafeEqualString(internalToken, cronSecret));
    if (!auth && !trustedInternal) return jsonResponse({ success: false, error: "Unauthorized" }, 401, corsHeaders);
    // M-27: banned callers cannot fetch metrics (the trusted internal /
    // cron path has no user and is unaffected).
    if (!trustedInternal && auth?.banned) return jsonResponse({ success: false, error: "This account is banned" }, 403, corsHeaders);
    // B-11 / V-SEC-3: DB-backed per-user rate limit BEFORE any paid
    // scraper call (30/min per user, enforced in Postgres). The trusted
    // internal / cron path is exempt — the daily refresh legitimately
    // fetches every submission in one run.
    if (!trustedInternal && auth) {
      const rateLimit = await checkRateLimitDb(auth.serviceClient, `fetch-instagram-views:${auth.user.id}`);
      if (!rateLimit.allowed) {
        return jsonResponse({ success: false, error: "Rate limit exceeded. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(rateLimit.retryAfterSeconds) });
      }
    }
    const { video_url, submission_id } = (await req.json()) as InstagramRequest;

    if (!video_url) {
      return new Response(
        JSON.stringify({ error: "video_url is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    let parsedVideoUrl: URL;
    try { parsedVideoUrl = new URL(video_url); } catch { return jsonResponse({ success: false, error: "Invalid Instagram URL" }, 400, corsHeaders); }
    if (parsedVideoUrl.protocol !== "https:" || !["instagram.com", "www.instagram.com", "instagr.am", "www.instagr.am"].includes(parsedVideoUrl.hostname.toLowerCase())) {
      return jsonResponse({ success: false, error: "A valid Instagram video URL is required" }, 400, corsHeaders);
    }
    const reelId = extractReelId(video_url);
    if (!reelId) {
      // E6: one contract for unextractable video IDs — HTTP 400 like
      // TikTok, not 200 with success:false.
      return jsonResponse({
        success: false,
        error: "Could not extract reel ID from URL",
        error_code: "invalid_url",
      }, 400, corsHeaders);
    }

    console.log(`Fetching Instagram data for shortcode: ${reelId}`);

    // E5: overall ladder budget — the edge function must answer inside
    // 40s. The old 55s budget was only checked BETWEEN steps, and the
    // steps themselves had no (or 45s) timeouts, so a nonexistent reel
    // took 83.7s. Now every step carries its own abort AND an overall
    // AbortSignal fires at the budget, so no step can push the call
    // past it (which surfaces as a 500, F15).
    const ladderStartedAt = Date.now();
    const LADDER_BUDGET_MS = 40_000;
    const ladderExpired = () => Date.now() - ladderStartedAt >= LADDER_BUDGET_MS;
    const ladderController = new AbortController();
    const ladderTimer = setTimeout(() => ladderController.abort(), LADDER_BUDGET_MS);
    const overallSignal = ladderController.signal;
    // The timer must not keep the function alive after the response.
    if (typeof (ladderTimer as unknown as { unref?: () => void }).unref === "function") {
      (ladderTimer as unknown as { unref: () => void }).unref();
    }

    // M-25: resolve the author for free via oEmbed (no key, no quota) and
    // check ownership BEFORE any paid call (Apify / SocialCrawl /
    // RapidAPI). Instagram reel URLs carry no author, so oEmbed is the
    // only free author lookup. If oEmbed cannot resolve the author, the
    // paid methods run and ownership is checked on their author afterwards
    // (documented fallback: oEmbed is not guaranteed to answer).
    if (!trustedInternal && auth) {
      const oembedAuthor = await fetchOEmbed(video_url);
      if (oembedAuthor?.author && !await isAdminOrOwnVerifiedAccount(auth.serviceClient, auth.user.id, oembedAuthor.author)) {
        clearTimeout(ladderTimer);
        // Ownership rejection carries the clip's real author handle
        // (error_code "not_owned") so the submit flow can name the
        // account instead of showing "could not fetch views" — and can
        // reject the clip WITHOUT saving it.
        return jsonResponse({ success: false, error: "The video must belong to one of your verified Instagram accounts", error_code: "not_owned", author: oembedAuthor.author }, 403, corsHeaders);
      }
    }

    // E5: LADDER IS SCRAPER-FIRST, but the first three rungs now run in
    // parallel with tight deadlines instead of sequentially. Order is
    // preserved by preference, not by waiting: a scraper win is used
    // whenever it returns one, then Apify, then SocialCrawl. In
    // practice the scraper's 20s deadline already expired before Apify
    // ran on most real reels, so starting the paid rungs together costs
    // no extra provider calls versus the old sequence — it just stops
    // the call waiting out each rung in turn. A nonexistent reel now
    // fails in ~25s (the Apify cap) instead of 83.7s, and a real reel
    // returns in ~20s instead of ~39s.
    // F15: the reels grid can take 90s+ on a slow profile, so the scraper
    // step keeps its 20s deadline — if it cannot answer fast, Apify (which
    // reads this reel in ~18s) answers instead of the call dying on a timeout.
    let scraperApproximate = false;
    let result: ScrapedResult | null = null;
    const toScraped = (viaScraper: Awaited<ReturnType<typeof fetchVideoViaViewsScraper>>): ScrapedResult | null =>
      viaScraper && viaScraper.views > 0
        ? { views: viaScraper.views, likes: viaScraper.likes, comments: viaScraper.comments, author: viaScraper.author, description: viaScraper.description }
        : null;
    const [scraperRaw, apifyRes, socialRes] = await Promise.all([
      fetchVideoViaViewsScraper(video_url, 20_000).catch(() => null),
      fetchViaApify(video_url, overallSignal).catch(() => null),
      fetchViaSocialCrawl(video_url, overallSignal).then((r) => r && (r.views > 0 || r.author) ? r : null).catch(() => null),
    ]);
    const scraperRes = toScraped(scraperRaw);
    // E5 note: batch 1 runs in parallel, so the wall time is the
    // slowest rung (~25s Apify cap), not the sum. The first batch-1
    // win is used in preference order scraper > Apify > SocialCrawl;
    // any of them is a usable exact-or-rounded count (the scraper win
    // is marked approximate below).
    if (scraperRes) {
      result = scraperRes;
      // Instagram grid values from our own scraper are rounded display
      // values, never exact counts.
      scraperApproximate = scraperRaw?.approximate === true;
    } else if (apifyRes && apifyRes.views > 0) {
      result = apifyRes;
    } else if (socialRes) {
      result = socialRes;
    }

    // Method 2: If the providers failed, try embed page
    if ((!result || result.views <= 0) && !ladderExpired()) {
      result = await fetchViaEmbed(reelId, overallSignal);
    }

    if ((!result || result.views <= 0) && !ladderExpired()) {
      const graphResult = await fetchViaGraphQL(reelId, overallSignal);
      if (graphResult && (graphResult.views > 0 || graphResult.author)) {
        result = graphResult;
      }
    }

    if ((!result || result.views <= 0) && !ladderExpired()) {
      const mobileResult = await fetchViaMobileApi(reelId, overallSignal);
      if (mobileResult && (mobileResult.views > 0 || mobileResult.author)) {
        result = mobileResult;
      }
    }

    if ((!result || result.views <= 0) && !ladderExpired()) {
      const htmlResult = await fetchViaHTMLScrape(reelId, overallSignal);
      if (htmlResult && (htmlResult.views > 0 || htmlResult.author)) {
        result = htmlResult;
      }
    }

    if ((!result || result.views <= 0) && !ladderExpired()) {
      const jinaResult = await fetchViaJinaProxy(reelId, overallSignal);
      if (jinaResult && (jinaResult.views > 0 || jinaResult.author)) {
        result = jinaResult;
      }
    }

    let rapidApiErrorCode: RapidApiFetchResult["errorCode"];
    const apiKey = Deno.env.get("INSTAGRAM_API_KEY");

    // Method 6: Try instagram120 API (primary paid provider)
    if ((!result || result.views <= 0) && apiKey && !ladderExpired()) {
      const ig120Result = await fetchViaInstagram120(reelId, apiKey, overallSignal);
      rapidApiErrorCode = ig120Result.errorCode;

      if (ig120Result.result && (ig120Result.result.views > 0 || ig120Result.result.author)) {
        result = ig120Result.result;
      }
    }

    // Method 7: Try original RapidAPI scraper21 as final fallback
    if ((!result || result.views <= 0) && apiKey && !ladderExpired()) {
      const rapidApiResult = await fetchViaRapidApi(reelId, apiKey, overallSignal);
      rapidApiErrorCode = rapidApiResult.errorCode;

      if (rapidApiResult.result && (rapidApiResult.result.views > 0 || rapidApiResult.result.author)) {
        result = rapidApiResult.result;
      }
    }

    clearTimeout(ladderTimer);

    if (result && result.views > 0) {
      if (!trustedInternal && auth && !await isAdminOrOwnVerifiedAccount(auth.serviceClient, auth.user.id, result.author)) {
        // Ownership rejection carries the clip's real author handle
        // (error_code "not_owned") — see the oEmbed pre-check above.
        return jsonResponse({ success: false, error: "The video must belong to one of your verified Instagram accounts", error_code: "not_owned", author: result.author }, 403, corsHeaders);
      }
      const metricsAssertion = auth ? await signMetricsAssertion({
        userId: auth.user.id,
        // FRAUD-1: bind the assertion to the CANONICAL video identity, so
        // an assertion minted for one URL spelling cannot verify a variant
        // spelling of the same video (process-submission verifies against
        // the same canonical key).
        videoUrl: canonicalClipKey(video_url, "instagram") ?? video_url.trim(),
        views: result.views,
        likes: result.likes,
        comments: result.comments,
        // H-04: bind the assertion to the submission when the caller knows
        // it (insert-first flow); omitted for the legacy fetch-first flow.
        ...(typeof submission_id === "string" && submission_id ? { submissionId: submission_id } : {}),
        // Rule enforcement: carry the signed caption + author handle so
        // process-submission can enforce required_hashtags / required_links
        // server-side. Caption truncated to 1000 chars to stay under the
        // assertion's 4096-char limit.
        ...(typeof result.description === "string" && result.description ? { caption: result.description.slice(0, 1000) } : {}),
        ...(typeof result.author === "string" && result.author ? { authorUsername: result.author.replace(/^@/, "").toLowerCase() } : {}),
      }) : undefined;
      return new Response(
        JSON.stringify({
          success: true,
          shortcode: reelId,
          play_count: result.views,
          like_count: result.likes,
          comment_count: result.comments,
          author: result.author,
          description: result.description,
          // Rounded grid values from our own scraper, never exact counts.
          ...(scraperApproximate ? { approximate: true } : {}),
          metrics_assertion: metricsAssertion,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (result?.author || result?.description) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Stats are temporarily unavailable for this Instagram post, but author metadata was found.",
          error_code: rapidApiErrorCode ?? "stats_unavailable",
          author: result.author,
          description: result.description,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const oembedData = await fetchOEmbed(video_url);
    if (oembedData) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Could not fetch video stats. The video may be private or temporarily unavailable.",
          error_code: rapidApiErrorCode ?? "scrape_failed",
          author: oembedData.author,
          description: oembedData.description,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: "Could not fetch video data. Please check the URL and ensure the video is public.",
        error_code: rapidApiErrorCode ?? "scrape_failed",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: unknown) {
    console.error("Error in fetch-instagram-views:", error);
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
    .eq("platform", "instagram")
    .eq("verified", true);
  if (error) return false;
  const normalize = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
  return (accounts ?? []).some((account: { username: string }) => normalize(account.username) === normalize(author));
}
