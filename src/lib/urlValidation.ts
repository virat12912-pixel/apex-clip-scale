/**
 * URL validation for social media platforms
 */

export type SocialPlatform = "tiktok" | "instagram" | "youtube";

const PLATFORM_PATTERNS: Record<SocialPlatform, RegExp[]> = {
  tiktok: [
    /^https?:\/\/(www\.)?tiktok\.com\/@[\w.-]+\/video\/\d+/i,
    /^https?:\/\/(www\.)?tiktok\.com\/t\/[\w]+/i,
    /^https?:\/\/vm\.tiktok\.com\/[\w]+/i,
    /^https?:\/\/vt\.tiktok\.com\/[\w]+/i,
  ],
  instagram: [
    /^https?:\/\/(www\.)?instagram\.com\/(p|reel|reels)\/[\w-]+/i,
    /^https?:\/\/instagr\.am\/(p|reel)\/[\w-]+/i,
  ],
  youtube: [
    /^https?:\/\/(www\.)?youtube\.com\/watch\?v=[\w-]+/i,
    /^https?:\/\/(www\.)?youtube\.com\/shorts\/[\w-]+/i,
    /^https?:\/\/youtu\.be\/[\w-]+/i,
  ],
};

/**
 * Validate if a URL belongs to the specified platform
 */
export function isValidSocialUrl(url: string, platform: SocialPlatform): boolean {
  const patterns = PLATFORM_PATTERNS[platform];
  return patterns.some(pattern => pattern.test(url.trim()));
}

/**
 * Validate URL and return error message if invalid
 */
export function validateClipUrl(url: string, platform: SocialPlatform): string | null {
  if (!url.trim()) {
    return "URL is required";
  }

  // Basic URL check
  try {
    new URL(url.trim());
  } catch {
    return "Please enter a valid URL";
  }

  if (!isValidSocialUrl(url, platform)) {
    const platformExamples: Record<SocialPlatform, string> = {
      tiktok: "https://tiktok.com/@username/video/123... or https://vm.tiktok.com/...",
      instagram: "https://instagram.com/reel/... or https://instagram.com/p/...",
      youtube: "https://youtube.com/shorts/... or https://youtu.be/...",
    };
    return `Invalid ${platform} URL. Example: ${platformExamples[platform]}`;
  }

  return null;
}

/**
 * Extract video ID from TikTok URL (for API calls)
 */
export function extractTikTokVideoId(url: string): string | null {
  // Match full video URL format
  const fullMatch = url.match(/tiktok\.com\/@[\w.-]+\/video\/(\d+)/i);
  if (fullMatch) return fullMatch[1];

  // For short URLs, we can't extract the ID directly
  // The API will need to resolve the redirect
  return null;
}

/**
 * Canonical clip identity (FRAUD-1) — the frontend twin of
 * public.canonical_clip_key() (supabase/migrations/
 * 20261204010000_unicorn_fraud_money.sql) and of
 * supabase/functions/_shared/normalize-clip-url.ts.
 *
 * One video, one identity, globally: the platform video ID when the URL
 * carries one, otherwise the normalized URL. URL variants of the same
 * video (?lang=en, trailing /, http, WWW, @Handle case) all map to the
 * same key. Keep the three implementations in sync —
 * tests/canonicalClipKey.test.ts asserts the two TS copies agree.
 */
export function canonicalClipKey(
  clipUrl: string | null | undefined,
  platform: string | null | undefined,
): string | null {
  if (!clipUrl || !clipUrl.trim()) return null;
  const url = clipUrl.trim();
  const plat = (platform ?? "").toLowerCase();
  let m: RegExpMatchArray | null;
  if (plat === "tiktok") {
    // The "/video/" segment itself is matched case-insensitively (the
    // audit's WWW.TIKTOK.COM/@ZACHKING/VIDEO/… variant); the captured ID
    // keeps its own case (digits — no case to keep).
    m = url.match(/\/video\/(\d+)/i);
    if (m) return `tiktok:${m[1]}`;
  } else if (plat === "instagram") {
    // Same: segment matched case-insensitively, the shortcode keeps case.
    m = url.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/i);
    if (m) return `instagram:${m[1]}`;
  } else if (plat === "youtube") {
    m = url.match(/[?&]v=([A-Za-z0-9_-]+)/i);
    if (m) return `youtube:${m[1]}`;
    m = url.match(/\/shorts\/([A-Za-z0-9_-]+)/i);
    if (m) return `youtube:${m[1]}`;
    m = url.match(/youtu\.be\/([A-Za-z0-9_-]+)/i);
    if (m) return `youtube:${m[1]}`;
  }
  let v = url.replace(/^https?:\/\//i, "");
  v = v.split("?")[0].split("#")[0].replace(/\/+$/, "");
  const slash = v.indexOf("/");
  const host = v
    .slice(0, slash === -1 ? v.length : slash)
    .toLowerCase()
    .replace(/^www\./, "");
  const path = slash === -1 ? "" : v.slice(slash);
  return `${plat || "other"}:url:${host}${path}`;
}
