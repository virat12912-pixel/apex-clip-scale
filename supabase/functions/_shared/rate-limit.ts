// Per-user rate limiting (audit B-11) for the paid-scraper fetch-views
// functions. Any authenticated user could previously burn paid Scrape
// Creators / Apify / RapidAPI quota at will; a 30-requests-per-minute
// cap per user per function bounds that to a level no single account can
// use to drain quota in a burst.
//
// LIMITS, stated plainly: this is an in-memory token bucket per function
// instance. It resets on cold start / redeploy and is NOT shared across
// instances, so a determined caller can exceed the nominal cap by
// spreading requests across instances or waiting out the window. That is
// acceptable as a first layer — the quota itself is the hard backstop —
// but strict cross-instance enforcement would need a DB-backed counter
// table (not added here). Do not present this as a hard quota guarantee.
// Pure TS (no Deno imports) so it is unit-testable under vitest.
export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the current window ends (0 when allowed). */
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  windowStart: number;
}

const buckets = new Map<string, Bucket>();

/** Test-only reset. */
export function resetRateLimits(): void {
  buckets.clear();
}

export function checkRateLimit(
  key: string,
  limit = 30,
  windowMs = 60_000,
  now = Date.now(),
): RateLimitResult {
  // Opportunistic cleanup so the map cannot grow without bound.
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) {
      if (now - b.windowStart >= windowMs) buckets.delete(k);
    }
  }
  const entry = buckets.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    buckets.set(key, { count: 1, windowStart: now });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.count < limit) {
    entry.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000)),
  };
}
