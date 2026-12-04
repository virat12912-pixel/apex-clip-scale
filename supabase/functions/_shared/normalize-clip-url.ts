// Canonical clip identity (FRAUD-1) — the TS twin of
// public.canonical_clip_key() in
// supabase/migrations/20261204010000_unicorn_fraud_money.sql.
//
// One video, one identity, globally: the platform video ID when the URL
// carries one (tiktok:/instagram:/youtube:), otherwise the normalized URL
// (scheme/www stripped, host lowercased, query + fragment dropped,
// trailing slash stripped, path case kept). URL variants of the same video
// (?lang=en, trailing /, HTTP, WWW, @Handle case) all map to the same key,
// so a video cannot be paid twice through a differently-spelled link.
//
// Keep the two implementations in sync — tests/canonicalClipKey.test.ts
// asserts identical output on a shared vector (it imports this file and
// src/lib/urlValidation.ts and compares them, and the SQL twin is checked
// live by the fraud verification run).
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
  // Fallback: no extractable video ID (e.g. vm.tiktok.com short links,
  // which only resolve to an ID after a redirect). Normalize the URL
  // itself so at least exact-URL variants of it still collide.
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
