// _shared/scraper-api.ts — client for Amplify's own views-scraper API.
//
// THE LADDER IS SCRAPER-FIRST EVERYWHERE. Our scraper is free (no
// provider credits, no quota), so every fetch/verify function tries it
// FIRST and only falls back to a provider API (Apify / SocialCrawl /
// ReefAPI / YouTube Data API) when the scraper cannot serve the read.
// No request goes to any other scraper provider.
//
// The scraper service (SCRAPER_API_URL, keyed by SCRAPER_API_KEY) runs
// yt-dlp + Scrapling + a headless-Chromium browser internally, so the
// "scraper" and "Scrapling" ways both live behind this one call.
// Scrapling is a method INSIDE the scraper service, not a website call.
//
// Secrets: SCRAPER_API_URL + SCRAPER_API_KEY are Supabase edge-function
// secrets (set in the dashboard, never in code). When either is missing
// every helper here returns null and the caller falls through to the
// next ladder step — a missing scraper config must never break a fetch
// that another method could serve.
//
// What the scraper can and cannot do (verified live):
// - Instagram profile bio: YES (browser reads the profile).
// - TikTok profile bio + followers: YES (Scrapling profile read).
// - YouTube channel description: NO — yt-dlp is bot-blocked for
//   YouTube on the scraper host and Scrapling does not serve channel
//   bios. The scraper fails FAST on channel URLs (clear error, no
//   retry loop) so the caller falls through to the YouTube Data API
//   without a slow wait.
// - Video stats (all three platforms): YES — TikTok exact via
//   Scrapling, YouTube Shorts via Scrapling, Instagram via the
//   browser reels grid (views there are ROUNDED display values).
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
  /** TikTok profile follower count (Scrapling profile read). */
  follower_count: number | null;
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

// E5: bounded-ladder helpers. The fetch ladders used to run steps
// sequentially with per-step timeouts that were only checked BETWEEN
// steps, so a slow step started late could push a call to 80–116s.
// Callers now cap each step AND race the whole ladder against a hard
// budget; these helpers are the shared pieces of that.
/** Resolve with the first non-null result, or null once every promise has settled null. */
export async function firstNonNull<T>(promises: Array<Promise<T | null>>): Promise<T | null> {
  return new Promise((resolve) => {
    let pending = promises.length;
    if (pending === 0) return resolve(null);
    let done = false;
    for (const p of promises) {
      Promise.resolve(p).then((value) => {
        if (done) return;
        if (value !== null && value !== undefined) {
          done = true;
          resolve(value);
        } else if (--pending === 0) {
          resolve(null);
        }
      }).catch(() => {
        if (!done && --pending === 0) resolve(null);
      });
    }
  });
}

/** Resolve with `promise`'s value, or `fallback` if it has not settled within `ms`. */
export function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    timeout,
  ]);
}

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

async function scrapeRows(urls: string[], deadlineMs: number = POLL_DEADLINE_MS): Promise<ScraperRow[] | null> {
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
    const deadline = Date.now() + deadlineMs;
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

/** Fetch one video's stats through our views-scraper API.
    `deadlineMs` bounds how long the caller waits for the async job —
    the Instagram reels grid can take 90s+ on a slow profile, which would
    eat the whole edge-function budget before any fallback runs. Callers
    that have a fast fallback (e.g. Apify for IG) pass a short deadline. */
export async function fetchVideoViaViewsScraper(videoUrl: string, deadlineMs: number = POLL_DEADLINE_MS): Promise<ScraperVideo | null> {
  const rows = await scrapeRows([videoUrl], deadlineMs);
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

/** Decode `\uXXXX` escape sequences in a string (e.g. `\u002F` -> `/`).
    B1: TikTok's page JSON escapes forward slashes as `\u002F`, and the
    scraper used to pass the bio link through with those sequences literal,
    so the link could never match a required link. The scraper now decodes
    them at the source, but this stays as a defensive boundary so any
    escaped value entering here is still normalized to a real URL. */
export function unescapeUnicodeSequences(value: string): string {
  if (!value.includes("\\u")) return value;
  try {
    return value.replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)));
  } catch {
    return value;
  }
}

/** Fetch a profile's bio text + bio link (+ TikTok followers) through
    our views-scraper API. Scraper-first: every verify function calls
    this BEFORE any provider API. Returns null when the scraper cannot
    serve the read (unconfigured, or a platform it cannot read, e.g. a
    YouTube channel description) so the caller falls through. */
export async function fetchProfileBioViaViewsScraper(
  platform: "instagram" | "tiktok" | "youtube",
  username: string,
  deadlineMs: number = POLL_DEADLINE_MS,
): Promise<{ bio: string | null; bioLink: string | null; followers: number | null } | null> {
  const clean = username.trim().replace(/^@/, "");
  if (!clean) return null;
  const profileUrl = platform === "instagram"
    ? `https://www.instagram.com/${clean}/`
    : platform === "tiktok"
      ? `https://www.tiktok.com/@${clean}`
      : `https://www.youtube.com/@${clean}`;
  const rows = await scrapeRows([profileUrl], deadlineMs);
  const row = rows?.[0];
  if (!row) return null;
  if (row.author_bio === null && row.author_bio_link === null && row.follower_count === null) {
    if (row.error) console.error("Views-scraper profile error:", row.error);
    return null;
  }
  return {
    bio: row.author_bio,
    // B1: unescape any \uXXXX sequences so the link is a real URL.
    bioLink: typeof row.author_bio_link === "string"
      ? unescapeUnicodeSequences(row.author_bio_link)
      : row.author_bio_link,
    followers: row.follower_count,
  };
}

/** Fetch an Instagram profile's bio text + bio link through our scraper. */
export async function fetchProfileViaViewsScraper(
  username: string,
): Promise<{ bio: string | null; bioLink: string | null } | null> {
  const viaScraper = await fetchProfileBioViaViewsScraper("instagram", username);
  if (!viaScraper) return null;
  return { bio: viaScraper.bio, bioLink: viaScraper.bioLink };
}
