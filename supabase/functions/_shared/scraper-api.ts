// _shared/scraper-api.ts — client for Amplify's own views-scraper API.
//
// The website's fetch functions use the SAME four-way ladder the Discord
// bot uses: (1) provider APIs first (Apify / ScrapeCreators / YouTube
// Data API — exact numbers, needs their keys), (2) OUR views-scraper API
// (the service at SCRAPER_API_URL, keyed by SCRAPER_API_KEY — it runs
// yt-dlp + Scrapling + a headless-Chromium browser internally, so the
// "scraper" and "agent reach" ways both live behind this one call),
// (3) Agent Reach as a method inside the scraper service (its Instagram
// channel is login-gated, so for IG the scraper's own browser is the
// reach layer), (4) direct page fetch fallbacks already in each function.
// Scrapling is a method INSIDE the scraper service, not a website call.
//
// Secrets: SCRAPER_API_URL + SCRAPER_API_KEY are Supabase edge-function
// secrets (set in the dashboard, never in code). When either is missing
// every helper here returns null and the caller falls through to the
// next ladder step — a missing scraper config must never break a fetch
// that another method could serve.
//
// The API is single-threaded server-side (one scrape at a time), so
// Instagram jobs go through /scrape-async + polling: the sync /scrape
// reply is cut off at ~17s by the tunnel, and a browser read takes
// 15-90s. The poll deadline (150s) matches the long waits the Apify
// path already tolerates.

export interface ScraperRow {
  platform: string | null;
  url: string;
  title: string | null;
  author: string | null;
  author_username: string | null;
  author_channel_id: string | null;
  view_count: number | null;
  like_count: number | null;
  comment_count: number | null;
  share_count: number | null;
  duration_seconds: number | null;
  caption: string | null;
  author_bio: string | null;
  author_bio_link: string | null;
  error: string | null;
}

export interface ScraperVideo {
  views: number;
  likes: number;
  comments: number;
  /** Handle for IG/TikTok (author_username); channel title for YouTube. */
  author: string | null;
  authorUsername: string | null;
  /** YouTube channel id — the ownership check needs an id/handle, never a title. */
  authorChannelId: string | null;
  description: string | null;
  /** True when the views are rounded display values, not exact counts
      (Instagram reels-grid reads). Callers surface this as `approximate`. */
  approximate: boolean;
}

const POLL_INTERVAL_MS = 5000;
const POLL_DEADLINE_MS = 150_000;
const REQUEST_TIMEOUT_MS = 20_000;

interface ScraperConfig {
  baseUrl: string;
  apiKey: string;
}

function scraperConfig(): ScraperConfig | null {
  const baseUrl = (Deno.env.get("SCRAPER_API_URL") ?? "").replace(/\/+$/, "");
  const apiKey = Deno.env.get("SCRAPER_API_KEY") ?? "";
  if (!baseUrl || !apiKey) {
    console.log("Views-scraper API not configured (SCRAPER_API_URL / SCRAPER_API_KEY), skipping");
    return null;
  }
  return { baseUrl, apiKey };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function scrapeRows(urls: string[]): Promise<ScraperRow[] | null> {
  const config = scraperConfig();
  if (!config) return null;
  const headers = {
    "X-API-Key": config.apiKey,
    "Content-Type": "application/json",
  };
  try {
    const submit = await fetch(`${config.baseUrl}/scrape-async`, {
      method: "POST",
      headers,
      body: JSON.stringify({ urls }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!submit.ok) {
      console.error(`Views-scraper submit failed [${submit.status}]`);
      await submit.text().catch(() => "");
      return null;
    }
    const { job_id } = (await submit.json()) as { job_id?: string };
    if (!job_id) return null;
    const deadline = Date.now() + POLL_DEADLINE_MS;
    for (;;) {
      const res = await fetch(`${config.baseUrl}/scrape-result/${job_id}`, {
        headers: { "X-API-Key": config.apiKey },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.error(`Views-scraper result poll failed [${res.status}]`);
        return null;
      }
      const job = (await res.json()) as {
        status?: string;
        results?: ScraperRow[];
        error?: string;
      };
      if (job.status === "done") return job.results ?? null;
      if (job.status === "error") {
        console.error("Views-scraper job error:", job.error ?? "unknown");
        return null;
      }
      if (Date.now() >= deadline) {
        console.error("Views-scraper job timed out waiting for results");
        return null;
      }
      await sleep(POLL_INTERVAL_MS);
    }
  } catch (error) {
    console.error("Views-scraper request failed:", error);
    return null;
  }
}

/** Fetch one video's stats through our views-scraper API. */
export async function fetchVideoViaViewsScraper(videoUrl: string): Promise<ScraperVideo | null> {
  const rows = await scrapeRows([videoUrl]);
  const row = rows?.[0];
  if (!row || row.view_count === null || row.view_count === undefined) {
    if (row?.error) console.error("Views-scraper row error:", row.error);
    return null;
  }
  return {
    views: row.view_count,
    likes: row.like_count ?? 0,
    comments: row.comment_count ?? 0,
    author: row.author_username ?? row.author,
    authorUsername: row.author_username,
    authorChannelId: row.author_channel_id,
    description: row.caption,
    // Instagram grid values are rounded display numbers ("91.3M"), never exact.
    approximate: row.platform === "instagram",
  };
}

/** Fetch an Instagram profile's bio text + bio link through our scraper. */
export async function fetchProfileViaViewsScraper(
  username: string,
): Promise<{ bio: string | null; bioLink: string | null } | null> {
  const clean = username.trim().replace(/^@/, "");
  if (!clean) return null;
  const rows = await scrapeRows([`https://www.instagram.com/${clean}/`]);
  const row = rows?.[0];
  if (!row) return null;
  if (row.author_bio === null && row.author_bio_link === null) {
    if (row.error) console.error("Views-scraper profile error:", row.error);
    return null;
  }
  return { bio: row.author_bio, bioLink: row.author_bio_link };
}
