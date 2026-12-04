import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { calculateAcceptedBudgetChange } from "../supabase/functions/_shared/accepted-budget";

describe("accepted campaign budget", () => {
  it("does not spend budget for a pending clip even when its estimate exceeds the remainder", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "pending",
      totalBudget: 100,
      spentBudget: 90,
      requestedDelta: 25,
    }), {
      appliedDelta: 0,
      spentBudget: 90,
      campaignCompleted: false,
      creatorCapped: false,
      creatorSpent: 0,
    });
  });

  it("caps accepted spend at the remaining budget and completes the campaign", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 100,
      spentBudget: 90,
      requestedDelta: 25,
    }), {
      appliedDelta: 10,
      spentBudget: 100,
      campaignCompleted: true,
      creatorCapped: false,
      creatorSpent: 10,
    });
  });

  it("does not complete a campaign when an accepted clip stays within the budget", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 100,
      spentBudget: 70,
      requestedDelta: 20,
    }), {
      appliedDelta: 20,
      spentBudget: 90,
      campaignCompleted: false,
      creatorCapped: false,
      creatorSpent: 20,
    });
  });

  // Earning cap (Ramon, 2026-12-04): dollar caps, dollars first.
  it("caps a positive delta at the creator's remaining headroom and flags the cap", () => {
    // Ramon's exact example: creator at $450, cap $500, clip worth $100
    // (100k views at $1 RPM) — only the $50 headroom applies.
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 100000,
      spentBudget: 450,
      requestedDelta: 100,
      earningCap: 500,
      creatorSpent: 450,
    }), {
      appliedDelta: 50,
      spentBudget: 500,
      campaignCompleted: false,
      creatorCapped: true,
      creatorSpent: 500,
    });
  });

  it("applies the full delta when the creator is under the cap", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 100000,
      spentBudget: 100,
      requestedDelta: 50,
      earningCap: 500,
      creatorSpent: 100,
    }), {
      appliedDelta: 50,
      spentBudget: 150,
      campaignCompleted: false,
      creatorCapped: false,
      creatorSpent: 150,
    });
  });

  it("applies zero when the creator is already at the cap", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 100000,
      spentBudget: 500,
      requestedDelta: 100,
      earningCap: 500,
      creatorSpent: 500,
    }), {
      appliedDelta: 0,
      spentBudget: 500,
      campaignCompleted: false,
      creatorCapped: true,
      creatorSpent: 500,
    });
  });

  it("the earning cap binds before the campaign budget when it is tighter", () => {
    // Budget has $1000 left but the creator only has $30 of headroom.
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 1000,
      spentBudget: 0,
      requestedDelta: 100,
      earningCap: 500,
      creatorSpent: 470,
    }), {
      appliedDelta: 30,
      spentBudget: 30,
      campaignCompleted: false,
      creatorCapped: true,
      creatorSpent: 500,
    });
  });

  it("a negative delta (reversal) is not capped by the earning cap", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 1000,
      spentBudget: 500,
      requestedDelta: -50,
      earningCap: 500,
      creatorSpent: 500,
    }), {
      appliedDelta: -50,
      spentBudget: 450,
      campaignCompleted: false,
      creatorCapped: false,
      creatorSpent: 450,
    });
  });

  it("no earning cap means no creator capping", () => {
    assert.deepEqual(calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: 100,
      spentBudget: 90,
      requestedDelta: 25,
      earningCap: null,
      creatorSpent: 999999,
    }), {
      appliedDelta: 10,
      spentBudget: 100,
      campaignCompleted: true,
      creatorCapped: false,
      creatorSpent: 1000009,
    });
  });
});
