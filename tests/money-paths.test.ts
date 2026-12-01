// M-3: money-path tests — earnings reconciliation (F-03), payout
// validation (F-16), approved-only spend (M-02/H-3) and the H-1
// view-refresh counting. These cover the pure helpers the fix work
// introduced; hook/page/edge-function integration coverage is still
// untested (see fix-workflow-summary.md).
import { describe, it, expect } from "vitest";
import {
  reconcileCampaignEarnings,
  totalEarnings,
  pendingEstimates,
  availableBalance,
  canRequestPayoutFor,
  approvedOnlyTotals,
} from "../src/lib/earnings";
import { validatePayoutDestination, isValidSolanaAddress, isValidPaypalEmail } from "../src/lib/payoutValidation";
import { sumApprovedSpend } from "../src/hooks/useCampaigns";
import {
  classifyRefreshResult,
  tallyRefreshOutcomes,
  refreshRunFailed,
} from "../supabase/functions/_shared/refresh-counting";

describe("reconcileCampaignEarnings (F-03)", () => {
  it("counts approved|paid clips only; pending clips are separate estimates", () => {
    const out = reconcileCampaignEarnings(
      [
        { campaign_id: "c1", status: "approved", views: 1000, earnings: 5 },
        { campaign_id: "c1", status: "paid", views: 500, earnings: 2.5 },
        { campaign_id: "c1", status: "pending", views: 9000, earnings: 45 },
        { campaign_id: "c1", status: "rejected", views: 100, earnings: 0.5 },
      ],
      [],
    );
    expect(out).toHaveLength(1);
    expect(out[0].total_earnings).toBe(7.5);
    expect(out[0].total_views).toBe(1500);
    expect(out[0].pending_earnings).toBe(45);
    expect(out[0].pending_views).toBe(9000);
  });

  it("replaces clip sums with server-credited final earnings once approved", () => {
    const out = reconcileCampaignEarnings(
      [{ campaign_id: "c1", status: "approved", views: 1000, earnings: 5 }],
      [{ campaign_id: "c1", status: "approved", tracked_views: 1000, verified_views: 800, final_earnings: 4 }],
    );
    expect(out[0].total_earnings).toBe(4);
    expect(out[0].total_views).toBe(800);
  });

  it("does not replace totals for a merely submitted final", () => {
    const out = reconcileCampaignEarnings(
      [{ campaign_id: "c1", status: "approved", views: 1000, earnings: 5 }],
      [{ campaign_id: "c1", status: "submitted", tracked_views: 1000, verified_views: 800, final_earnings: 4 }],
    );
    expect(out[0].total_earnings).toBe(5);
    expect(out[0].total_views).toBe(1000);
  });

  it("enforces the $10 + min-views eligibility rule", () => {
    const [eligible] = reconcileCampaignEarnings(
      [{ campaign_id: "c1", status: "approved", views: 20000, earnings: 12, min_payout_views: 10000 }],
      [],
    );
    expect(eligible.is_eligible).toBe(true);
    const [tooSmall] = reconcileCampaignEarnings(
      [{ campaign_id: "c1", status: "approved", views: 20000, earnings: 9.99, min_payout_views: 10000 }],
      [],
    );
    expect(tooSmall.is_eligible).toBe(false);
    const [tooFewViews] = reconcileCampaignEarnings(
      [{ campaign_id: "c1", status: "approved", views: 5000, earnings: 12, min_payout_views: 10000 }],
      [],
    );
    expect(tooFewViews.is_eligible).toBe(false);
  });

  it("totalEarnings sums the reconciled totals; pending stays separate", () => {
    const camps = reconcileCampaignEarnings(
      [
        { campaign_id: "c1", status: "approved", views: 1000, earnings: 5 },
        { campaign_id: "c2", status: "pending", views: 1000, earnings: 50 },
      ],
      [],
    );
    expect(totalEarnings(camps)).toBe(5);
    expect(pendingEstimates(camps)).toBe(50);
  });
});

describe("availableBalance (F-03)", () => {
  const finals = [
    { campaign_id: "c1", campaign_status: "completed", status: "approved", final_earnings: 20 },
    { campaign_id: "c2", campaign_status: "active", status: "approved", final_earnings: 30 },
    { campaign_id: "c3", campaign_status: "completed", status: "approved", final_earnings: 40 },
    { campaign_id: "c4", campaign_status: "completed", status: "submitted", final_earnings: 99 },
  ];
  it("excludes live-campaign earnings and campaigns with a payout row", () => {
    // c1 withdrawable (20); c2 live (excluded); c3 has a pending payout
    // (excluded); c4 not approved (excluded).
    expect(
      availableBalance(finals, [{ campaign_id: "c3", status: "pending" }]),
    ).toBe(20);
  });

  it("payout gating requires approved final + eligibility + no payout", () => {
    const [entry] = reconcileCampaignEarnings(
      [{ campaign_id: "c1", status: "approved", views: 20000, earnings: 12, min_payout_views: 10000 }],
      [{ campaign_id: "c1", status: "approved", verified_views: 20000, final_earnings: 12 }],
    );
    expect(canRequestPayoutFor(entry, false)).toBe(true);
    expect(canRequestPayoutFor(entry, true)).toBe(false);
    expect(canRequestPayoutFor({ ...entry, is_eligible: false }, false)).toBe(false);
  });
});

describe("approvedOnlyTotals / sumApprovedSpend (H-3, M-02)", () => {
  it("excludes pending and rejected clips", () => {
    const rows = [
      { status: "approved", views: 100, earnings: 1 },
      { status: "paid", views: 200, earnings: 2 },
      { status: "pending", views: 9999, earnings: 99 },
      { status: "rejected", views: 500, earnings: 5 },
    ];
    expect(approvedOnlyTotals(rows)).toEqual({ totalViews: 300, totalEarnings: 3 });
    expect(sumApprovedSpend(rows)).toBe(3);
  });
});

describe("validatePayoutDestination (F-16)", () => {
  it("accepts a valid PayPal email, rejects junk", () => {
    expect(validatePayoutDestination("creator@example.com", "paypal")).toBeNull();
    expect(validatePayoutDestination("not-an-email", "paypal")).toMatch(/valid PayPal email/);
    expect(validatePayoutDestination("", "paypal")).toMatch(/Enter where/);
  });

  it("accepts a valid Solana address, rejects short/invalid ones", () => {
    expect(isValidSolanaAddress("DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK")).toBe(true);
    expect(isValidSolanaAddress("short")).toBe(false);
    expect(isValidSolanaAddress("0OIl-invalid-base58")).toBe(false);
    expect(validatePayoutDestination("DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK", "usdc_solana")).toBeNull();
    expect(validatePayoutDestination("nope", "usdc_solana")).toMatch(/valid Solana/);
  });

  it("accepts either validator shape used by Profile", () => {
    expect(isValidPaypalEmail("a@b.co")).toBe(true);
    expect(isValidPaypalEmail("a@b")).toBe(false);
  });
});

describe("view-refresh counting (H-1)", () => {
  it("treats a genuine 0-view fetch as success, not an error", () => {
    expect(classifyRefreshResult("s1", "tiktok", true, { views: 0, likes: 0, comments: 0 }, false).kind).toBe("zero_views");
  });

  it("treats a missing platform key as skipped, not an error", () => {
    expect(classifyRefreshResult("s1", "tiktok", false, null, false).kind).toBe("skipped");
  });

  it("counts a null fetch result and an RPC failure as real errors", () => {
    expect(classifyRefreshResult("s1", "tiktok", true, null, false).kind).toBe("error");
    expect(classifyRefreshResult("s1", "tiktok", true, { views: 10, likes: 0, comments: 0 }, true).kind).toBe("error");
  });

  it("counts a positive fetch + clean RPC as success", () => {
    expect(classifyRefreshResult("s1", "youtube", true, { views: 42, likes: 1, comments: 0 }, false).kind).toBe("success");
  });

  it("fails the run only when a real error occurred; warnings list the skips", () => {
    const counts = tallyRefreshOutcomes([
      { submissionId: "s1", outcome: { kind: "success", views: 10, likes: 0, comments: 0 } },
      { submissionId: "s2", outcome: { kind: "zero_views" } },
      { submissionId: "s3", outcome: { kind: "skipped", reason: "No API key configured for tiktok" } },
    ]);
    expect(counts).toMatchObject({ success: 2, skipped: 1, errors: 0 });
    expect(refreshRunFailed(counts)).toBe(false);
    expect(counts.warnings).toHaveLength(2);

    const bad = tallyRefreshOutcomes([
      { submissionId: "s1", outcome: { kind: "error", reason: "Could not fetch views" } },
    ]);
    expect(refreshRunFailed(bad)).toBe(true);
  });
});
