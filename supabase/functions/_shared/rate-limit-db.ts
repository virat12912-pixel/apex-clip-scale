// DB-backed per-user rate limiting (V-SEC-3 / V2 — replaces the in-memory
// bucket for enforcement). The old in-memory bucket in rate-limit.ts is
// per-function-instance: concurrent calls spread across instances never
// tripped the cap (35 concurrent fetch calls: 0x 429). This helper checks
// and increments a counter in Postgres (public.check_rate_limit, one
// atomic upsert per call), so the cap holds across instances and under
// concurrency — the row lock serializes simultaneous callers on one key.
//
// CAPS (the existing intent, unchanged):
//   fetch-*-views:  30/min per user per function
//   verify-*-bio:   10/min per user, 5/min per account
// The check runs BEFORE any paid scraper/provider call, so a denied call
// burns no quota. A denied call returns HTTP 429 with a Retry-After.
//
// RESILIENCE: if the DB check itself errors (DB unreachable, RPC missing),
// fall back to the in-memory bucket rather than failing every legitimate
// call — a degraded limiter is better than a dead function, and the
// fallback is logged loudly so it cannot pass unnoticed.
import { checkRateLimit as checkRateLimitMemory, type RateLimitResult } from "./rate-limit.ts";
import type { Client } from "./security.ts";

export type { RateLimitResult };

export async function checkRateLimitDb(
  serviceClient: Client,
  key: string,
  limit = 30,
  windowSeconds = 60,
): Promise<RateLimitResult> {
  try {
    const { data, error } = await serviceClient.rpc("check_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : null;
    if (!row || typeof row.allowed !== "boolean") {
      throw new Error("check_rate_limit returned no row");
    }
    return {
      allowed: row.allowed,
      retryAfterSeconds: Number(row.retry_after_seconds ?? 0) || 0,
    };
  } catch (error) {
    console.error("DB rate-limit check failed, falling back to in-memory bucket", {
      key,
      detail: error instanceof Error ? error.message : "unknown",
    });
    return checkRateLimitMemory(key, limit, windowSeconds * 1000);
  }
}
