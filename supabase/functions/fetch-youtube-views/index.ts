import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, jsonResponse, signMetricsAssertion, timingSafeEqualString, type AuthContext } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { checkRateLimitDb } from "../_shared/rate-limit-db.ts";
import { fetchVideoViaViewsScraper, firstNonNull, withDeadline } from "../_shared/scraper-api.ts";
import { canonicalClipKey } from "../_shared/normalize-clip-url.ts";

interface YouTubeRequest {
  video_url: string;
  /** Optional: bind the minted assertion to this submission (audit H-04). */
  submission_id?: string;
}

// Extract video ID from various YouTube URL formats
function extractYouTubeVideoId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtube\.com\/embed\/|youtube\.com\/v\/|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/i,
    /^([a-zA-Z0-9_-]{11})$/,
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

// Fetch YouTube video stats via the free YouTube Data API (quota-based,
// not billed per call). Returns the channel ids needed for the ownership
// check, so this is the cheapest way to resolve the author.
// Returns "not_found" when the API answers authoritatively that the
// video does not exist (empty items) — the caller can fail fast on that
// instead of waiting out the scraper. Returns null on key-missing /
// network / API-error, which is NOT definitive.
async function fetchViaYouTubeApi(videoId: string): Promise<{ views: number; likes: number; comments: number; author: string | null; ownerIds: string[]; description: string | null } | "not_found" | null> {
  try {
    const apiKey = Deno.env.get("YOUTUBE_API_KEY");
    if (!apiKey) return null;
    const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id=${videoId}&key=${apiKey}`;
    // E5: bound — a hung provider call must not eat the ladder budget.
    const response = await fetch(apiUrl, { method: "GET", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data.items || data.items.length === 0) return "not_found";
    const video = data.items[0];
    const stats = video.statistics || {};
    const snippet = video.snippet || {};
    return {
      views: parseInt(stats.viewCount || "0", 10),
      likes: parseInt(stats.likeCount || "0", 10),
      comments: parseInt(stats.commentCount || "0", 10),
      author: snippet.channelTitle || null,
      ownerIds: [snippet.channelId, snippet.customUrl].filter((v): v is string => typeof v === "string"),
      description: snippet.title || null,
    };
  } catch (error) {
    console.error("YouTube Data API error:", error);
    return null;
  }
}

// FIX (2026-12-04): resolve a channel's @handle (customUrl) via the
// YouTube Data API. The scraper rung returns the channel TITLE as
// author, so ownerIds from the scraper path are [channelId, title] —
// the title never matches a verified handle ("Verdict Stories" vs
// "verdictstories-f1g"). The handle is what the ownership check
// compares against, so it must be resolved and added to ownerIds.
// Returns null when the key is missing, the channel has no custom
// URL, or the lookup fails — never throws.
async function fetchChannelHandle(channelId: string): Promise<string | null> {
  try {
    const apiKey = Deno.env.get("YOUTUBE_API_KEY");
    if (!apiKey) return null;
    const apiUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet&id=${channelId}&key=${apiKey}`;
    const response = await fetch(apiUrl, { method: "GET", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const data = await response.json();
    const snippet = data.items?.[0]?.snippet;
    const customUrl = typeof snippet?.customUrl === "string" ? snippet.customUrl : null;
    return customUrl && customUrl.startsWith("@") ? customUrl : null;
  } catch (error) {
    console.error("YouTube channel handle lookup error:", error);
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
    const cronSecret = Deno.env.get("UPDATE_VIEWS_CRON_SECRET");
    // FRAUD-7 / UNI-D-01: the scheduled refresh worker calls this path
    // with the cron secret — it is exempt from the per-user rate limit
    // (same pattern as fetch-instagram-views). Either header name is
    // accepted: x-internal-update-token (what update-all-views sends) or
    // x-update-views-token (what the external scheduler sends).
    const internalToken = req.headers.get("x-internal-update-token") ?? req.headers.get("x-update-views-token");
    // L-06: timing-safe comparison for the internal cron token (never `===`).
    const trustedInternal = Boolean(cronSecret && internalToken && timingSafeEqualString(internalToken, cronSecret));
    if (!auth && !trustedInternal) return jsonResponse({ success: false, error: "Unauthorized" }, 401, corsHeaders);
    // M-27: banned callers cannot fetch metrics. The trusted internal /
    // cron path has no user and is unaffected.
    if (!trustedInternal && auth?.banned) return jsonResponse({ success: false, error: "This account is banned" }, 403, corsHeaders);
    // B-11 / V-SEC-3: DB-backed per-user rate limit BEFORE any paid
    // scraper call (30/min per user, enforced in Postgres — holds across
    // instances and under concurrency, where the old in-memory bucket did not).
    // The trusted internal / cron path is exempt — the nightly refresh
    // legitimately fetches every submission in one run.
    if (!trustedInternal && auth) {
      const rateLimit = await checkRateLimitDb(auth.serviceClient, `fetch-youtube-views:${auth.user.id}`);
      if (!rateLimit.allowed) {
        return jsonResponse({ success: false, error: "Rate limit exceeded. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(rateLimit.retryAfterSeconds) });
      }
    }
    const { video_url, submission_id } = (await req.json()) as YouTubeRequest;

    if (!video_url) {
      return new Response(JSON.stringify({ error: "video_url is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let parsedUrl: URL;
    try { parsedUrl = new URL(video_url); } catch { return jsonResponse({ success: false, error: "Invalid YouTube URL" }, 400, corsHeaders); }
    if (parsedUrl.protocol !== "https:" || !["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"].includes(parsedUrl.hostname.toLowerCase())) {
      return jsonResponse({ success: false, error: "A valid YouTube video URL is required" }, 400, corsHeaders);
    }
    const videoId = extractYouTubeVideoId(video_url);

    if (!videoId) {
      // E6: one contract for unextractable video IDs — HTTP 400 like
      // TikTok, not 200 with success:false.
      return jsonResponse({
        success: false,
        error: "Could not extract video ID from URL",
        error_code: "invalid_url",
      }, 400, corsHeaders);
    }

    console.log("Fetching YouTube data for video ID:", videoId);

    // E5: LADDER IS SCRAPER-FIRST, but the two rungs now run in
    // parallel with tight deadlines instead of sequentially with the
    // scraper's 150s default poll deadline. The YouTube Data API is
    // authoritative for existence: when it answers "not_found" the
    // call fails fast immediately instead of waiting out the scraper
    // (the old 116s path). Either rung's success wins; a real video
    // returns as soon as the faster rung answers, inside a 20s hard
    // budget. Order is preserved by preference (scraper first), not
    // by waiting.
    type YouTubeStats = { views: number; likes: number; comments: number; author: string | null; ownerIds: string[]; description: string | null };
    const scraperP: Promise<YouTubeStats | null> = fetchVideoViaViewsScraper(video_url, 15_000)
      .then((viaScraper) => viaScraper && viaScraper.views > 0
        ? {
          views: viaScraper.views,
          likes: viaScraper.likes,
          comments: viaScraper.comments,
          author: viaScraper.author,
          ownerIds: [viaScraper.authorChannelId, viaScraper.author].filter((v): v is string => typeof v === "string"),
          description: viaScraper.description,
        }
        : null)
      .catch(() => null);
    const ytP: Promise<YouTubeStats | "not_found" | null> = fetchViaYouTubeApi(videoId).catch(() => null);
    // Resolves only when the Data API authoritatively says the video
    // does not exist; never resolves otherwise.
    const notFoundP: Promise<"not_found"> = ytP.then((r) =>
      r === "not_found" ? "not_found" as const : new Promise<never>(() => {})
    );
    const successP: Promise<YouTubeStats | null> = firstNonNull([
      scraperP,
      ytP.then((r) => (r === "not_found" ? null : r)),
    ]);
    const outcome = await withDeadline(
      Promise.race([successP, notFoundP]),
      20_000,
      null as YouTubeStats | "not_found" | null,
    );
    const result: YouTubeStats | null = outcome === "not_found" ? null : outcome;

    // FIX (2026-12-04): the scraper-first ladder returns the channel
    // TITLE as author, so ownerIds from the winning scraper rung are
    // [channelId, title] — the title never matches a verified handle
    // ("Verdict Stories" vs "verdictstories-f1g") and a clip from a
    // verified channel was rejected as "not owned". Enrich ownerIds
    // with the channel's @handle before the ownership check: prefer
    // the handle from the parallel Data API rung (already in flight),
    // else look it up with channels.list. Bounded (5s each) so a slow
    // lookup cannot stall the submit; skipped on the cron path, which
    // has no user to check ownership for.
    if (auth && !trustedInternal && result && result.views > 0 && !result.ownerIds.some((id) => id.startsWith("@"))) {
      const channelId = result.ownerIds.find((id) => /^UC[\w-]{22}$/.test(id)) ?? result.ownerIds[0];
      let handle: string | null | undefined;
      const viaApi = await withDeadline(ytP, 5_000, null);
      if (viaApi && viaApi !== "not_found") {
        handle = viaApi.ownerIds.find((id) => id.startsWith("@"));
      }
      if (!handle && channelId) handle = await fetchChannelHandle(channelId);
      if (handle) {
        result.ownerIds.push(handle);
        console.log("YouTube ownership: enriched ownerIds with channel handle", { videoId, handle });
      }
    }

    if (result && result.views > 0) {
      if (!trustedInternal && auth && !await isAdminOrOwnVerifiedChannel(auth.serviceClient, auth.user.id, result.ownerIds)) {
        // Ownership rejection carries the clip's author
        // (error_code "not_owned") so the submit flow can name the
        // account instead of showing "could not fetch views" — and can
        // reject the clip WITHOUT saving it. Prefer the @handle form of
        // the channel id when the provider returned one, else the
        // channel title.
        const displayAuthor = result.ownerIds.find((id) => id.startsWith("@")) ?? result.author;
        return jsonResponse({ success: false, error: "The video must belong to one of your verified YouTube accounts", error_code: "not_owned", author: displayAuthor }, 403, corsHeaders);
      }
      // No assertion on the cron path: there is no user to bind it to,
      // and the refresh worker reads play_count directly (same as
      // fetch-instagram-views).
      const metricsAssertion = auth ? await signMetricsAssertion({
        userId: auth.user.id,
        // FRAUD-1: bind the assertion to the CANONICAL video identity, so
        // an assertion minted for one URL spelling cannot verify a variant
        // spelling of the same video (process-submission verifies against
        // the same canonical key).
        videoUrl: canonicalClipKey(video_url, "youtube") ?? video_url.trim(),
        views: result.views,
        likes: result.likes,
        comments: result.comments,
        // H-04: bind the assertion to the submission when the caller knows
        // it (insert-first flow); omitted for the legacy fetch-first flow.
        ...(typeof submission_id === "string" && submission_id ? { submissionId: submission_id } : {}),
        // Rule enforcement: carry the signed caption so process-submission
        // can enforce required_hashtags server-side. Caption truncated to
        // 1000 chars to stay under the assertion's 4096-char limit.
        // (No authorUsername: the YouTube author here is a channel title,
        // not a handle, and the bio-link rule is exempt for YouTube.)
        ...(typeof result.description === "string" && result.description ? { caption: result.description.slice(0, 1000) } : {}),
      }) : undefined;
      const response = {
        success: true,
        video_id: videoId,
        play_count: result.views,
        like_count: result.likes,
        comment_count: result.comments,
        author: result.author,
        description: result.description,
        metrics_assertion: metricsAssertion,
      };

      console.log("YouTube metrics lookup completed", { videoId });
      return new Response(JSON.stringify(response), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: "Video not found or is private",
        error_code: "VIDEO_NOT_FOUND",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: unknown) {
    console.error("Error in fetch-youtube-views:", error);
    return new Response(JSON.stringify({ error: "Could not fetch video data" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

async function isAdminOrOwnVerifiedChannel(serviceClient: AuthContext["serviceClient"], userId: string, ownerIds: string[]): Promise<boolean> {
  const { data: isAdmin } = await serviceClient.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (isAdmin === true) return true;
  if (!ownerIds.length) return false;
  const { data: accounts, error } = await serviceClient
    .from("social_accounts")
    .select("username")
    .eq("user_id", userId)
    .eq("platform", "youtube")
    .eq("verified", true);
  if (error) return false;
  const normalize = (value: string) => value.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?youtube\.com\//i, "").replace(/^\//, "").toLowerCase();
  const candidates = new Set(ownerIds.map(normalize));
  return (accounts ?? []).some((account: { username: string }) => candidates.has(normalize(account.username)));
}
