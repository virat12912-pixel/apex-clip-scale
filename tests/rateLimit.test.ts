import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { checkRateLimit, resetRateLimits } from "../supabase/functions/_shared/rate-limit";

describe("fetch-views rate limit (B-11)", () => {
  it("allows up to the per-minute limit, then blocks with a retry delay", () => {
    resetRateLimits();
    const now = 1_000_000;
    for (let i = 0; i < 30; i++) {
      assert.equal(checkRateLimit("user-1", 30, 60_000, now).allowed, true);
    }
    const blocked = checkRateLimit("user-1", 30, 60_000, now);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 60);
  });

  it("opens a fresh window once the old one expires", () => {
    resetRateLimits();
    const now = 1_000_000;
    for (let i = 0; i < 30; i++) checkRateLimit("user-1", 30, 60_000, now);
    assert.equal(checkRateLimit("user-1", 30, 60_000, now).allowed, false);
    assert.equal(checkRateLimit("user-1", 30, 60_000, now + 60_001).allowed, true);
  });

  it("tracks users independently", () => {
    resetRateLimits();
    const now = 1_000_000;
    for (let i = 0; i < 30; i++) checkRateLimit("user-a", 30, 60_000, now);
    assert.equal(checkRateLimit("user-a", 30, 60_000, now).allowed, false);
    assert.equal(checkRateLimit("user-b", 30, 60_000, now).allowed, true);
  });
});
