/**
 * Bounties — the minimal model for the new campaigns page.
 *
 * A bounty is one paid slot inside a campaign. We derive the live
 * bounty count from fields the campaign already has, so no new money
 * logic is introduced here:
 *   remaining budget / max earnings per post = slots still open.
 * When a campaign has no per-post cap, the whole remaining budget is
 * one open pool. When the budget is spent, the bounty is cap-reached.
 *
 * The real `bounties` table lives in
 * supabase/pending-migrations/20261201000000_bounties.sql and is NOT
 * applied yet. Until it lands, this derived view is the only source
 * the UI reads, and it is labelled as derived wherever it appears.
 */
import type { Campaign } from "@/hooks/useCampaigns";

export type BountyStatus = "live" | "cap_reached";

export interface Bounty {
  id: string;
  campaignId: string;
  name: string;
  poolAmount: number;
  minViews: number;
  status: BountyStatus;
  slotsOpen: number;
  endsAt: string | null;
}

export function deriveBounties(campaign: Campaign): Bounty[] {
  const remaining = Math.max(0, Number(campaign.total_budget) - Number(campaign.spent_budget));
  const capReached = remaining <= 0 || campaign.status === "completed";
  const perPost = Number(campaign.max_earnings_per_post || 0);
  const slotsOpen = capReached ? 0 : perPost > 0 ? Math.max(1, Math.floor(remaining / perPost)) : 1;

  return [
    {
      id: `${campaign.id}-pool`,
      campaignId: campaign.id,
      name: `${campaign.name} pool`,
      poolAmount: remaining,
      minViews: Number(campaign.min_views || 0),
      status: capReached ? "cap_reached" : "live",
      slotsOpen,
      endsAt: campaign.end_date ?? null,
    },
  ];
}

export function liveBountyCount(campaign: Campaign): number {
  return deriveBounties(campaign).reduce((sum, b) => sum + (b.status === "live" ? b.slotsOpen : 0), 0);
}

export function isCapReached(campaign: Campaign): boolean {
  return Number(campaign.spent_budget) >= Number(campaign.total_budget) || campaign.status === "completed";
}
