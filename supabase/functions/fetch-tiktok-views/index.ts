import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, jsonResponse, signMetricsAssertion, timingSafeEqualString, type AuthContext } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { checkRateLimitDb } from "../_shared/rate-limit-db.ts";
import { fetchVideoViaViewsScraper, firstNonNull, withDeadline } from "../_shared/scraper-api.ts";
import { canonicalClipKey } from "../_shared/normalize-clip-url.ts";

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

// ReefAPI (the site's own key) — TikTok video detail. Counts are
// rounded to 3 significant digits at large sizes, so a win here is
// marked approximate in the response. Second way of the ladder: after
// our own scraper, before the direct fallbacks.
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
      // E5: bound — a hung provider call must not eat the ladder budget.
      signal: AbortSignal.timeout(12_000),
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
    // scraper call, so one account cannot burn the provider quota in a
    // burst. 30/min per user; enforced in Postgres, so it holds across
    // instances and under concurrency (the old in-memory bucket did not).
    // The trusted internal / cron path is exempt — the nightly refresh
    // legitimately fetches every submission in one run.
    if (!trustedInternal && auth) {
      const rateLimit = await checkRateLimitDb(auth.serviceClient, `fetch-tiktok-views:${auth.user.id}`);
      if (!rateLimit.allowed) {
        return jsonResponse({ success: false, error: "Rate limit exceeded. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(rateLimit.retryAfterSeconds) });
      }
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

    // M-25: check ownership BEFORE the paid ReefAPI call, using
    // the author handle already in the URL (free). Bare /video/<id> links
    // carry no handle, so for those the paid call still runs first and
    // ownership is checked on its returned author below — documented
    // fallback, unavoidable: TikTok exposes no free video->author lookup.
    const urlAuthor = extractAuthorHandle(targetUrl);
    if (!trustedInternal && auth && urlAuthor && !await isAdminOrOwnVerifiedAccount(auth.serviceClient, auth.user.id, urlAuthor)) {
      // Ownership rejection carries the clip's real author handle
      // (error_code "not_owned") so the submit flow can name the
      // account instead of showing "could not fetch views" — and can
      // reject the clip WITHOUT saving it.
      return jsonResponse({ success: false, error: "The video must belong to one of your verified TikTok accounts", error_code: "not_owned", author: urlAuthor }, 403, corsHeaders);
    }

    if (!targetUrl.startsWith("http")) {
      targetUrl = "https://" + targetUrl;
    }

    // E5: LADDER IS SCRAPER-FIRST, but the two rungs now race in
    // parallel with tight deadlines instead of sequentially with the
    // scraper's 150s default poll deadline. The first success wins
    // (see the note below); the scraper is faster for real videos, so
    // it usually wins, and ReefAPI only supplies the result when the
    // scraper is slow or cannot serve the read. A nonexistent video
    // fails in ~15–20s instead of ~38s (and 151s when the old ladder
    // blew the worker limit), inside a 20s hard budget.
    const videoId = extractVideoId(targetUrl);
    type TikTokStats = { views: number; likes: number; comments: number; author: string | null; description: string | null; source?: "scraper" | "reef" };
    // E5 note: the two rungs race and the FIRST success wins
    // (firstNonNull), instead of Promise.all waiting for both — the
    // parallel Promise.all made real fetches slower than the old
    // sequential ~11s, because ReefAPI takes ~19s and the call waited
    // for it even after the scraper had answered. The scraper is
    // faster for real videos (~11s exact), so it usually wins; Reef
    // (rounded counts, marked approximate) only wins when the scraper
    // is slow. A nonexistent video still fails fast (~15–20s: both
    // rungs must settle null).
    const scraperP: Promise<TikTokStats | null> = fetchVideoViaViewsScraper(targetUrl, 10_000)
      .then((viaScraper) => viaScraper && viaScraper.views > 0
        ? { views: viaScraper.views, likes: viaScraper.likes, comments: viaScraper.comments, author: viaScraper.author, description: viaScraper.description, source: "scraper" as const }
        : null)
      .catch(() => null);
    const reefP: Promise<TikTokStats | null> = (async () => {
      if (!videoId) return null;
      const viaReef = await fetchViaReefAPI(videoId);
      return viaReef && viaReef.views > 0 ? { ...viaReef, source: "reef" as const } : null;
    })().catch(() => null);
    const won = await withDeadline(firstNonNull([scraperP, reefP]), 20_000, null);
    // ReefAPI rounds counts to 3 significant digits — never present
    // those as exact.
    const approximate = won?.source === "reef";
    const result: TikTokStats | null = won ?? null;
    if (result) delete result.source;

    // If we got stats, return them
    if (result && result.views > 0) {
      if (!trustedInternal && auth && !await isAdminOrOwnVerifiedAccount(auth.serviceClient, auth.user.id, result.author)) {
        // Ownership rejection carries the clip's real author handle
        // (error_code "not_owned") — see the URL pre-check above.
        return jsonResponse({ success: false, error: "The video must belong to one of your verified TikTok accounts", error_code: "not_owned", author: result.author }, 403, corsHeaders);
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
        videoUrl: canonicalClipKey(video_url, "tiktok") ?? video_url.trim(),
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
