// Unicorn audit F-NEW-07: the update-all-views caller contract had no
// test — the AdminDashboard button called it with no body and 400d on
// every click. These tests pin the contract in the shared helper
// (supabase/functions/_shared/job-run.ts) that the function itself uses.
import { describe, expect, it } from "vitest";
import {
  parseRefreshScope,
  computeRunStatus,
  isStaleFetch,
  shouldDeadLetter,
  triggeredByLabel,
  buildIdempotencyKey,
} from "../supabase/functions/_shared/job-run";

const CAMPAIGN = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";

describe("parseRefreshScope (update-all-views caller contract)", () => {
  it("rejects an empty body: a run needs a scope", () => {
    const r = parseRefreshScope({}, false);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(400);
      expect(r.error).toMatch(/campaign_id/);
    }
  });

  it("accepts a campaign scope (the AdminDashboard button's call)", () => {
    const r = parseRefreshScope({ campaign_id: CAMPAIGN }, false);
    expect(r).toMatchObject({ ok: true, campaignId: CAMPAIGN, scope: "campaign", limit: 100 });
  });

  it("accepts a user scope", () => {
    const r = parseRefreshScope({ user_id: USER }, false);
    expect(r).toMatchObject({ ok: true, userId: USER, scope: "user" });
  });

  it("rejects scope 'all' for an admin JWT — cron only", () => {
    const r = parseRefreshScope({ scope: "all" }, false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("accepts scope 'all' for the trusted cron caller", () => {
    const r = parseRefreshScope({ scope: "all" }, true);
    expect(r).toMatchObject({ ok: true, scope: "all", campaignId: null, userId: null });
  });

  it("rejects a non-UUID campaign_id", () => {
    const r = parseRefreshScope({ campaign_id: "not-a-uuid" }, false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("passes a resume_run_id through for partial-run continuation", () => {
    const r = parseRefreshScope({ campaign_id: CAMPAIGN, resume_run_id: RUN, limit: 5 }, false);
    expect(r).toMatchObject({ ok: true, resumeRunId: RUN, limit: 5 });
  });

  it("clamps limit to 1..200", () => {
    expect(parseRefreshScope({ campaign_id: CAMPAIGN, limit: 0 }, false))
      .toMatchObject({ ok: true, limit: 1 });
    expect(parseRefreshScope({ campaign_id: CAMPAIGN, limit: 9999 }, false))
      .toMatchObject({ ok: true, limit: 200 });
  });
});

describe("computeRunStatus (A-BG-01 honest reporting)", () => {
  it("completed only when every row processed with no errors", () => {
    expect(computeRunStatus({ total: 10, processed: 10, errors: 0, timedOut: false }))
      .toBe("completed");
  });

  it("partial when the tail was cut off by the timeout guard", () => {
    expect(computeRunStatus({ total: 10, processed: 6, errors: 0, timedOut: true }))
      .toBe("partial");
  });

  it("partial when all rows were processed but some errored", () => {
    expect(computeRunStatus({ total: 10, processed: 10, errors: 2, timedOut: false }))
      .toBe("partial");
  });

  it("failed on crash", () => {
    expect(computeRunStatus({ total: 10, processed: 6, errors: 0, timedOut: false, crashed: true }))
      .toBe("failed");
  });
});

describe("isStaleFetch (A-BG-04 monotonicity)", () => {
  it("a fetch that started before the stored stamp is stale", () => {
    expect(isStaleFetch("2026-12-04T02:00:00.000Z", new Date("2026-12-04T01:59:00.000Z"))).toBe(true);
  });

  it("a fetch that started after the stored stamp is fresh", () => {
    expect(isStaleFetch("2026-12-04T02:00:00.000Z", new Date("2026-12-04T02:01:00.000Z"))).toBe(false);
  });

  it("no stored stamp is never stale", () => {
    expect(isStaleFetch(null, new Date())).toBe(false);
  });
});

describe("shouldDeadLetter (A-BG-05)", () => {
  it("dead-letters at 3 consecutive failures, not before", () => {
    expect(shouldDeadLetter(2)).toBe(false);
    expect(shouldDeadLetter(3)).toBe(true);
    expect(shouldDeadLetter(5)).toBe(true);
  });
});

describe("provenance + idempotency (A-BG-06, A-BG-02)", () => {
  it("labels cron vs admin triggers distinctly", () => {
    expect(triggeredByLabel(true, null)).toBe("cron");
    expect(triggeredByLabel(false, USER)).toBe(`admin:${USER}`);
  });

  it("builds a stable idempotency key per logical notification", () => {
    const k = buildIdempotencyKey("process-submission", USER, "submission_pending", RUN);
    expect(k).toBe(`process-submission:${USER}:submission_pending:${RUN}`);
    expect(buildIdempotencyKey("process-submission", USER, "submission_pending", RUN)).toBe(k);
  });
});
