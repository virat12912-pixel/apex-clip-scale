import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  approveWithViews,
  isStaleRefreshResult,
  refreshedViewsFrom,
} from "../src/lib/approveWithViews";

// Auto-refresh on approve (Ramon, 2026-12-04): the refresh-then-approve
// ladder, tested with injected fakes so no live edge function is called.
// The invariant under test: calculate-earnings (the `approve` dep) is
// NEVER invoked with 0 views, and is never invoked at all when the
// refresh fails.

const SUBMISSION_ID = "11111111-1111-4111-8111-111111111111";

describe("isStaleRefreshResult (refresh-views 409)", () => {
  it("treats a 409 status as a stale refresh even without the message", () => {
    assert.equal(isStaleRefreshResult(409, "Something else"), true);
  });
  it("treats the newer-refresh message as stale even without the status", () => {
    assert.equal(
      isStaleRefreshResult(undefined, "A newer refresh already updated this clip. Please try again."),
      true,
    );
  });
  it("does not treat a 429 or a generic failure as stale", () => {
    assert.equal(isStaleRefreshResult(429, "Rate limit exceeded"), false);
    assert.equal(isStaleRefreshResult(502, "Could not fetch current views"), false);
  });
});

describe("refreshedViewsFrom", () => {
  it("reads verified_views from a refresh-views success body", () => {
    assert.equal(refreshedViewsFrom({ verified_views: 12345, earnings: 1.23 }), 12345);
  });
  it("returns null for 0 / missing views — never a 0-view approval", () => {
    assert.equal(refreshedViewsFrom({ verified_views: 0 }), null);
    assert.equal(refreshedViewsFrom({}), null);
    assert.equal(refreshedViewsFrom(null), null);
  });
});

describe("approveWithViews", () => {
  it("approves directly with known views and never refreshes", async () => {
    const stages: string[] = [];
    let refreshCalls = 0;
    const result = await approveWithViews(SUBMISSION_ID, 5000, {
      refreshViews: async () => {
        refreshCalls += 1;
        return { data: null, error: null };
      },
      approve: async (_id, views) => {
        assert.equal(views, 5000);
        return { data: { earnings: 2.5 }, error: null };
      },
      onStage: (stage) => stages.push(stage),
    });
    assert.deepEqual(result, { earnings: 2.5, verifiedViews: 5000, countedViews: 5000, refreshed: false });
    assert.equal(refreshCalls, 0);
    assert.deepEqual(stages, ["approving"]);
  });

  it("surfaces counted views when a dollar cap binds (partial accept)", async () => {
    // Ramon's example: 100k verified views, but the RPC capped the
    // dollars at $50 — only 50k views count.
    const result = await approveWithViews(SUBMISSION_ID, 100000, {
      approve: async (_id, views) => {
        assert.equal(views, 100000);
        return { data: { earnings: 50, counted_views: 50000 }, error: null };
      },
    });
    assert.deepEqual(result, { earnings: 50, verifiedViews: 100000, countedViews: 50000, refreshed: false });
  });

  it("refreshes first when views are 0, then approves with the fetched views", async () => {
    const stages: string[] = [];
    const result = await approveWithViews(SUBMISSION_ID, 0, {
      refreshViews: async () => ({
        data: { success: true, verified_views: 8000, earnings: 0 },
        error: null,
      }),
      approve: async (_id, views) => {
        assert.equal(views, 8000);
        return { data: { earnings: 4 }, error: null };
      },
      onStage: (stage) => stages.push(stage),
    });
    assert.deepEqual(result, { earnings: 4, verifiedViews: 8000, countedViews: 8000, refreshed: true });
    assert.deepEqual(stages, ["fetching_views", "approving"]);
  });

  it("never approves when the refresh fails — clear error, approve not called", async () => {
    let approveCalls = 0;
    await assert.rejects(
      approveWithViews(SUBMISSION_ID, 0, {
        refreshViews: async () => ({
          data: null,
          error: new Error("Edge Function returned a non-2xx status code"),
          status: 502,
        }),
        approve: async () => {
          approveCalls += 1;
          return { data: { earnings: 1 }, error: null };
        },
      }),
      /Could not fetch current views.*not approved/i,
    );
    assert.equal(approveCalls, 0);
  });

  it("never approves on a rate-limited refresh (429)", async () => {
    let approveCalls = 0;
    await assert.rejects(
      approveWithViews(SUBMISSION_ID, 0, {
        refreshViews: async () => ({
          data: null,
          error: new Error("Edge Function returned a non-2xx status code"),
          status: 429,
        }),
        approve: async () => {
          approveCalls += 1;
          return { data: { earnings: 1 }, error: null };
        },
      }),
      /rate limited.*not approved/i,
    );
    assert.equal(approveCalls, 0);
  });

  it("on a 409 stale refresh, approves with the stored views instead of failing", async () => {
    const result = await approveWithViews(SUBMISSION_ID, 0, {
      refreshViews: async () => ({
        data: null,
        error: new Error("Edge Function returned a non-2xx status code"),
        status: 409,
      }),
      readStoredViews: async () => 12000,
      approve: async (_id, views) => {
        assert.equal(views, 12000);
        return { data: { earnings: 6 }, error: null };
      },
    });
    assert.deepEqual(result, { earnings: 6, verifiedViews: 12000, countedViews: 12000, refreshed: true });
  });

  it("on a 409 with no stored views, fails without approving", async () => {
    let approveCalls = 0;
    await assert.rejects(
      approveWithViews(SUBMISSION_ID, 0, {
        refreshViews: async () => ({
          data: null,
          error: new Error("Edge Function returned a non-2xx status code"),
          status: 409,
        }),
        readStoredViews: async () => 0,
        approve: async () => {
          approveCalls += 1;
          return { data: { earnings: 1 }, error: null };
        },
      }),
      /not approved/i,
    );
    assert.equal(approveCalls, 0);
  });

  it("passes the approve error through when the money write itself fails", async () => {
    await assert.rejects(
      approveWithViews(SUBMISSION_ID, 3000, {
        approve: async () => ({
          data: null,
          error: new Error("Campaign budget is exhausted"),
        }),
      }),
      /Campaign budget is exhausted/,
    );
  });
});
