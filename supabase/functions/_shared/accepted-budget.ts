export type AcceptedSubmissionStatus = "approved" | "paid" | "pending" | "rejected";

export interface AcceptedBudgetChange {
  appliedDelta: number;
  spentBudget: number;
  campaignCompleted: boolean;
  /** True when the creator's campaign total reaches the earning cap after this change. */
  creatorCapped: boolean;
  /** The creator's campaign total after this change (approved|paid earnings). */
  creatorSpent: number;
}

/**
 * Applies budget changes only for accepted submissions and caps spend at
 * the campaign budget. Earning caps (Ramon, 2026-12-04) are dollar caps:
 * a creator's campaign total can never exceed `earningCap`, so a positive
 * delta is also capped at the creator's remaining headroom. Dollars are
 * capped first; the counted/paid views are derived from the capped
 * dollars afterwards (counted = capped earnings / RPM).
 */
export function calculateAcceptedBudgetChange(input: {
  status: AcceptedSubmissionStatus;
  totalBudget: number;
  spentBudget: number;
  requestedDelta: number;
  /** Per-creator per-campaign earning cap in dollars. Null = no cap. */
  earningCap?: number | null;
  /** The creator's approved|paid earnings in this campaign so far. */
  creatorSpent?: number;
}): AcceptedBudgetChange {
  const spentBudget = Math.max(0, Number.isFinite(input.spentBudget) ? input.spentBudget : 0);
  const totalBudget = Math.max(0, Number.isFinite(input.totalBudget) ? input.totalBudget : 0);
  const creatorSpent = Math.max(0, Number.isFinite(input.creatorSpent) ? input.creatorSpent : 0);
  const earningCap =
    input.earningCap === null || input.earningCap === undefined ||
    !Number.isFinite(input.earningCap)
      ? null
      : Math.max(0, input.earningCap);
  const creatorCapped = earningCap !== null && creatorSpent >= earningCap;

  if (input.status !== "approved" && input.status !== "paid") {
    return {
      appliedDelta: 0,
      spentBudget,
      campaignCompleted: spentBudget >= totalBudget,
      creatorCapped,
      creatorSpent,
    };
  }

  const requestedDelta = Number.isFinite(input.requestedDelta) ? input.requestedDelta : 0;
  let appliedDelta: number;
  if (requestedDelta >= 0) {
    appliedDelta = Math.min(requestedDelta, Math.max(0, totalBudget - spentBudget));
    // Earning cap: a positive delta cannot push the creator past the cap.
    if (earningCap !== null) {
      appliedDelta = Math.min(appliedDelta, Math.max(0, earningCap - creatorSpent));
    }
  } else {
    appliedDelta = Math.max(requestedDelta, -spentBudget);
  }
  const nextSpentBudget = spentBudget + appliedDelta;
  const nextCreatorSpent = creatorSpent + appliedDelta;

  return {
    appliedDelta,
    spentBudget: nextSpentBudget,
    campaignCompleted: nextSpentBudget >= totalBudget,
    creatorCapped: earningCap !== null && nextCreatorSpent >= earningCap,
    creatorSpent: nextCreatorSpent,
  };
}