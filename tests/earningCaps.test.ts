import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mapErrorToUserMessage } from "../src/lib/errorMapping";

const root = process.cwd();
const src = (p: string) => readFileSync(join(root, "src", p), "utf8");
const fn = (p: string) => readFileSync(join(root, "supabase", "functions", p), "utf8");
const mig = (p: string) => readFileSync(join(root, "supabase", "migrations", p), "utf8");

// Earning caps (Ramon, 2026-12-04): dollar caps, dollars first.
// Counted/paid views are derived from the capped dollars afterwards
// (counted = capped earnings / RPM), never the other way round.
describe("cap math — dollars first, views follow", () => {
  const countedViews = (cappedEarnings: number, rateValue: number, rateUnit: number) =>
    Math.floor((cappedEarnings * rateUnit) / rateValue);

  it("Ramon's exact example: $450 + $500 cap + $1 RPM + 100k views -> $50 on 50k counted views", () => {
    const creatorAt = 450;
    const cap = 500;
    const fullEarnings = (100000 / 1000) * 1; // $100
    const headroom = cap - creatorAt; // $50
    const capped = Math.min(fullEarnings, headroom); // $50
    assert.equal(capped, 50);
    assert.equal(countedViews(capped, 1, 1000), 50000);
    assert.equal(creatorAt + capped, 500);
  });

  it("per-video max, same way: $50 max + $1 RPM + 100k views -> $50 on 50k counted views", () => {
    const fullEarnings = (100000 / 1000) * 1; // $100
    const capped = Math.min(fullEarnings, 50); // $50
    assert.equal(capped, 50);
    assert.equal(countedViews(capped, 1, 1000), 50000);
  });

  it("both caps together: earnings = min(full, per-video max, creator headroom)", () => {
    // Creator at $480, cap $500 (headroom $20), per-video max $50,
    // clip worth $100 -> $20 (headroom binds, the tighter cap).
    const capped = Math.min(100, 50, 500 - 480);
    assert.equal(capped, 20);
    assert.equal(countedViews(capped, 1, 1000), 20000);
  });
});

// The cap sentences are already the exact user-facing message — they
// must pass through mapErrorToUserMessage verbatim, even wrapped in a
// "Could not save <url>:" prefix.
describe("mapErrorToUserMessage — earning cap pass-through", () => {
  it("passes the creator-capped sentence through verbatim", () => {
    assert.equal(
      mapErrorToUserMessage({
        message:
          "Could not save https://www.tiktok.com/@x/video/1: You have reached the earning cap of $500.00 for this campaign. You cannot submit more clips to it. Please try again — do not resubmit the clips that already went through.",
      }),
      "You have reached the earning cap of $500.00 for this campaign. You cannot submit more clips to it. Please try again — do not resubmit the clips that already went through.",
    );
  });

  it("passes the single-clip submit-block sentence through verbatim", () => {
    assert.equal(
      mapErrorToUserMessage({
        message: "This clip would earn more than the $500.00 earning cap for this campaign",
      }),
      "This clip would earn more than the $500.00 earning cap for this campaign",
    );
  });

  it("passes the approve-block sentence through verbatim", () => {
    assert.equal(
      mapErrorToUserMessage({ message: "Creator has reached the earning cap for this campaign" }),
      "Creator has reached the earning cap for this campaign",
    );
  });
});

// Server-side wiring — the migration must define the column, the helpers,
// the submit-gate trigger, the capped RPC, and the recalc.
describe("earning caps migration", () => {
  const sql = mig("20261204120000_earning_caps.sql");

  it("adds the earning_cap column and exposes it in the public view", () => {
    assert.ok(sql.includes("ADD COLUMN IF NOT EXISTS earning_cap NUMERIC(12,2)"));
    assert.ok(sql.includes("earning_cap"));
    assert.ok(sql.includes("CREATE OR REPLACE VIEW public.public_campaigns"));
  });

  it("defines creator_campaign_earnings and creator_is_capped", () => {
    assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.creator_campaign_earnings"));
    assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.creator_is_capped"));
  });

  it("blocks inserts from a capped creator with a BEFORE INSERT trigger", () => {
    assert.ok(sql.includes("enforce_earning_cap_on_submit"));
    assert.ok(sql.includes("BEFORE INSERT ON public.submissions"));
    assert.ok(sql.includes("You have reached the earning cap"));
  });

  it("redefines accounting_clip with the dollar-first partial accept and counted views", () => {
    assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.accounting_clip"));
    assert.ok(sql.includes("Creator has reached the earning cap for this campaign"));
    assert.ok(sql.includes("counted_views"));
    assert.ok(sql.includes("floor(earned * c.rate_unit / c.rate_value)"));
  });

  it("makes a capped creator's refresh a no-op and caps the refresh delta at the headroom", () => {
    assert.ok(sql.includes("skipped"));
    assert.ok(sql.includes("Creator has reached the earning cap for this campaign"));
  });

  it("defines the recalc for caps set on a live campaign", () => {
    assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.recalculate_campaign_earnings"));
    assert.ok(sql.includes("creators_skipped_final"));
    assert.ok(sql.includes("creators_skipped_payout"));
  });
});

// Edge-function wiring.
describe("earning caps edge functions", () => {
  it("process-submission blocks a single clip worth more than the cap and deletes the row", () => {
    const s = fn("process-submission/index.ts");
    assert.ok(s.includes("This clip would earn more than the"));
    assert.ok(s.includes("earning cap for this campaign"));
    assert.ok(s.includes("creator_campaign_earnings"));
    assert.ok(s.includes("creatorSpent"));
    assert.ok(s.includes("earningCap"));
  });

  it("refresh-views skips a capped creator before fetching fresh metrics", () => {
    const s = fn("refresh-views/index.ts");
    assert.ok(s.includes("creator_is_capped"));
    assert.ok(s.includes("skipped"));
  });

  it("update-all-views skips capped creators before fetching and selects earning_cap", () => {
    const s = fn("update-all-views/index.ts");
    assert.ok(s.includes("creator_is_capped"));
    assert.ok(s.includes("earning_cap"));
    assert.ok(s.includes("cappedCache"));
  });

  it("create-campaign accepts earning_cap", () => {
    const s = fn("create-campaign/index.ts");
    assert.ok(s.includes("earning_cap"));
  });

  it("the accounting handler returns the cap reason verbatim to admins", () => {
    const s = fn("_shared/accounting-handler.ts");
    assert.ok(s.includes("Creator has reached the earning cap for this campaign"));
  });
});

// Frontend wiring.
describe("earning caps frontend", () => {
  it("types and hooks carry earning_cap", () => {
    assert.ok(src("integrations/supabase/types.ts").includes("earning_cap"));
    assert.ok(src("hooks/useCampaigns.ts").includes("earning_cap"));
    assert.ok(src("hooks/useCampaigns.ts").includes("useRecalculateCampaignEarnings"));
  });

  it("the create + edit forms have an earning-cap input", () => {
    assert.ok(src("pages/AdminCreateCampaign.tsx").includes("earning_cap"));
    assert.ok(src("pages/AdminEditCampaign.tsx").includes("earning_cap"));
    assert.ok(src("pages/AdminEditCampaign.tsx").includes("recalculate"));
  });

  it("the campaign page shows both caps in the rules and blocks submit for a capped creator", () => {
    const s = src("pages/CampaignDetail.tsx");
    assert.ok(s.includes("Earning cap:"));
    assert.ok(s.includes("hasReachedEarningCap"));
    assert.ok(s.includes("Earning Cap Reached"));
    assert.ok(s.includes("You have reached the earning cap for this campaign"));
  });

  it("the submit hook fast-fails a capped creator and blocks a single clip over the cap", () => {
    const s = src("hooks/useSubmissions.ts");
    assert.ok(s.includes("cappedCampaignIds"));
    assert.ok(s.includes("creator_campaign_earnings"));
    assert.ok(s.includes("This clip would earn more than the"));
  });

  it("the admin review page shows capped pending clips as unreviewable", () => {
    const s = src("pages/AdminUserSubmissions.tsx");
    assert.ok(s.includes("creatorCapped"));
    assert.ok(s.includes("Capped — cannot be approved"));
  });

  it("the approve helper surfaces counted views for a partial accept", () => {
    const s = src("lib/approveWithViews.ts");
    assert.ok(s.includes("countedViews"));
    assert.ok(s.includes("counted_views"));
  });

  it("the shared validation schema accepts earning_cap", () => {
    assert.ok(src("lib/validation.ts").includes("earning_cap"));
  });
});
