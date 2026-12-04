/**
 * Earnings reconciliation (F-03 / H-5) — ONE definition of the money numbers
 * shared by Earnings.tsx, useCreatorStats and the admin dashboard, so the
 * three cards can no longer disagree.
 *
 * Sources of truth:
 * - Clip earnings: approved|paid submissions only (pending clips are
 *   estimates, never money).
 * - Final earnings: when a campaign's final submission is approved|paid,
 *   the server-credited `final_earnings` / `verified_views` REPLACE the
 *   clip sums for that campaign (verified views can differ from tracked).
 * - Available: only approved final submissions on campaigns that are NOT
 *   still live, with no payout row yet. Live-campaign earnings are NOT
 *   withdrawable, even though they count toward lifetime Total.
 * - Processing: wallet.locked_earnings (funds locked by a payout in flight;
 *   written only by the atomic-accounting migration — 0 until it lands).
 * - Paid: wallet.paid_balance.
 *
 * Pure functions, unit-tested in tests/earnings.test.ts.
 */

export type ClipStatus = "approved" | "paid" | "pending" | "rejected" | string;

export interface ClipRow {
  campaign_id: string;
  campaign_name?: string | null;
  campaign_status?: string | null;
  min_payout_views?: number | null;
  status: ClipStatus;
  views?: number | null;
  earnings?: number | null;
}

export interface FinalRow {
  campaign_id: string;
  campaign_name?: string | null;
  campaign_status?: string | null;
  min_payout_views?: number | null;
  status: string;
  tracked_views?: number | null;
  verified_views?: number | null;
  final_earnings?: number | null;
}

export interface PayoutRow {
  campaign_id?: string | null;
  status: string;
}

export interface CampaignEarnings {
  campaign_id: string;
  campaign_name: string;
  campaign_status: string;
  approved_count: number;
  rejected_count: number;
  pending_count: number;
  /** Approved|paid clip views, or verified views after final approval. */
  total_views: number;
  /** Approved|paid clip earnings, or final_earnings after final approval. */
  total_earnings: number;
  pending_views: number;
  pending_earnings: number;
  min_payout_views: number;
  /** $10 minimum + min-views rule + an approved clip or approved final. */
  is_eligible: boolean;
  /** True once a final submission exists (approved/paid/submitted). */
  has_final: boolean;
  final_status?: string;
  /** Final-earnings figure, when a final submission exists. */
  final_earnings?: number;
}

export const MIN_PAYOUT_AMOUNT = 10;

export function reconcileCampaignEarnings(
  submissions: ClipRow[],
  finals: FinalRow[],
): CampaignEarnings[] {
  const grouped = new Map<string, CampaignEarnings>();
  const ensure = (id: string, name: string, status: string, minViews: number): CampaignEarnings => {
    if (!grouped.has(id)) {
      grouped.set(id, {
        campaign_id: id,
        campaign_name: name,
        campaign_status: status,
        approved_count: 0,
        rejected_count: 0,
        pending_count: 0,
        total_views: 0,
        total_earnings: 0,
        pending_views: 0,
        pending_earnings: 0,
        min_payout_views: minViews,
        is_eligible: false,
        has_final: false,
      });
    }
    return grouped.get(id)!;
  };

  for (const sub of submissions || []) {
    const entry = ensure(
      sub.campaign_id,
      sub.campaign_name || "Unknown Campaign",
      sub.campaign_status || "active",
      Number(sub.min_payout_views ?? 1000),
    );
    if (sub.status === "approved" || sub.status === "paid") {
      entry.approved_count += 1;
      entry.total_views += Number(sub.views || 0);
      entry.total_earnings += Number(sub.earnings || 0);
    } else if (sub.status === "rejected") {
      entry.rejected_count += 1;
    } else if (sub.status === "pending") {
      entry.pending_count += 1;
      entry.pending_views += Number(sub.views || 0);
      entry.pending_earnings += Number(sub.earnings || 0);
    }
  }

  const approvedFinalCampaigns = new Set<string>();

  for (const fs of finals || []) {
    const entry = ensure(
      fs.campaign_id,
      fs.campaign_name || "Unknown Campaign",
      fs.campaign_status || "completed",
      Number(fs.min_payout_views ?? 1000),
    );
    entry.has_final = true;
    entry.final_status = fs.status;
    entry.final_earnings = Number(fs.final_earnings || 0);
    // Server-credited figures replace the clip sums once approved/paid.
    if ((fs.status === "approved" || fs.status === "paid") && fs.verified_views != null) {
      entry.total_views = Number(fs.verified_views);
      entry.total_earnings = Number(fs.final_earnings || 0);
    }
    if (fs.status === "approved" || fs.status === "paid") {
      approvedFinalCampaigns.add(fs.campaign_id);
    }
  }

  // Eligibility is computed for EVERY campaign, not just ones with a
  // final submission — the old code only set it inside the finals loop,
  // which left clip-only campaigns permanently ineligible.
  for (const entry of grouped.values()) {
    entry.is_eligible =
      entry.total_earnings >= MIN_PAYOUT_AMOUNT &&
      entry.total_views >= entry.min_payout_views &&
      (entry.approved_count > 0 || approvedFinalCampaigns.has(entry.campaign_id));
  }

  return Array.from(grouped.values()).sort((a, b) => b.total_earnings - a.total_earnings);
}

/** Lifetime total (approved clip earnings, or final earnings where approved). */
export function totalEarnings(campaigns: CampaignEarnings[]): number {
  return campaigns.reduce((sum, c) => sum + c.total_earnings, 0);
}

/** Pending-clip estimates — shown separately, never mixed into totals. */
export function pendingEstimates(campaigns: CampaignEarnings[]): number {
  return campaigns.reduce((sum, c) => sum + c.pending_earnings, 0);
}

const LIVE_STATUSES = new Set(["active", "paused", "private"]);

/**
 * Withdrawable now: approved final submissions on campaigns that are NOT
 * still live, with no payout row in pending/approved/paid. Live-campaign
 * earnings are excluded even though they count toward Total.
 */
export function availableBalance(finals: FinalRow[], payouts: PayoutRow[]): number {
  if (!finals || !payouts) return 0;
  return finals
    .filter((fs) => {
      if (fs.status !== "approved") return false;
      if (LIVE_STATUSES.has((fs.campaign_status || "").toLowerCase())) return false;
      return !payouts.some(
        (p) => p.campaign_id === fs.campaign_id && ["pending", "approved", "paid"].includes(p.status),
      );
    })
    .reduce((sum, fs) => sum + Number(fs.final_earnings || 0), 0);
}

/** Payout gating (F-03): the computed $10 / min-views rule, not just "final approved". */
export function canRequestPayoutFor(
  entry: CampaignEarnings,
  hasPendingOrPaidPayout: boolean,
): boolean {
  return entry.final_status === "approved" && entry.is_eligible && !hasPendingOrPaidPayout;
}

/** Approved|paid-only sums (H-3 / M-02) — shared by AdminDashboard + useStats. */
export function approvedOnlyTotals(
  submissions: { status: string; views?: number | null; earnings?: number | null }[],
): { totalViews: number; totalEarnings: number } {
  const approved = (submissions || []).filter((s) => s.status === "approved" || s.status === "paid");
  return {
    totalViews: approved.reduce((sum, s) => sum + (s.views || 0), 0),
    totalEarnings: approved.reduce((sum, s) => sum + Number(s.earnings || 0), 0),
  };
}
