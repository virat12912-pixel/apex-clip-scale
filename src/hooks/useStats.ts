import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { hasAdminAccess } from "@/lib/roles";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { sumApprovedSpend } from "@/hooks/useCampaigns";

export function useCreatorStats() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["stats", "creator", user?.id],
    queryFn: async () => {
      if (!user) return null;

      // Get submissions
      const { data: submissions, error: submissionsError } = await supabase
        .from("submissions")
        .select("views, earnings, status")
        .eq("creator_id", user.id);

      if (submissionsError) {
        logError("useCreatorStats:submissions", submissionsError);
        throw new Error(mapErrorToUserMessage(submissionsError));
      }

      // Get wallet. H-5: locked_earnings is wired to the real column
      // (written only by the atomic-accounting migration); while the
      // migration is unapplied the column is absent, so select it
      // explicitly and fall back to 0 — the Processing card must show the
      // real locked figure once it lands, not a hardcoded 0.
      const { data: wallet, error: walletError } = await supabase
        .from("wallets")
        .select("pending_balance, paid_balance, locked_earnings")
        .eq("user_id", user.id)
        .maybeSingle();

      if (walletError) {
        logError("useCreatorStats:wallet", walletError);
        throw new Error(mapErrorToUserMessage(walletError));
      }

      // M-02: views and earnings count approved|paid submissions only —
      // pending estimates and rejected clips are excluded, matching the
      // leaderboard, campaign analytics and creator chart.
      const approved = submissions?.filter(s => s.status === "approved" || s.status === "paid") || [];
      const totalViews = approved.reduce((sum, s) => sum + (s.views || 0), 0);
      const totalEarnings = approved.reduce((sum, s) => sum + Number(s.earnings || 0), 0);
      const approvedClips = approved.length;
      const pendingClips = submissions?.filter(s => s.status === "pending").length || 0;

      return {
        totalViews,
        totalEarnings,
        approvedClips,
        pendingClips,
        totalClips: submissions?.length || 0,
        pendingBalance: wallet?.pending_balance || 0,
        paidBalance: wallet?.paid_balance || 0,
        lockedEarnings: (wallet as { locked_earnings?: number } | null)?.locked_earnings || 0,
      };
    },
    enabled: !!user,
  });
}

export function useBrandStats() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["stats", "brand", user?.id],
    queryFn: async () => {
      if (!user) return null;

      // Get campaigns
      const { data: campaigns, error: campaignsError } = await supabase
        .from("campaigns")
        .select("id, total_budget, status")
        .eq("created_by", user.id);

      if (campaignsError) {
        logError("useBrandStats:campaigns", campaignsError);
        throw new Error(mapErrorToUserMessage(campaignsError));
      }

      const campaignIds = campaigns?.map(c => c.id) || [];

      // Get submissions for these campaigns (skip if no campaigns)
      let submissions: { views: number; earnings: number | null; status: string }[] = [];
      if (campaignIds.length > 0) {
        const { data: submissionsData, error: submissionsError } = await supabase
          .from("submissions")
          .select("views, earnings, status")
          .in("campaign_id", campaignIds);

        if (submissionsError) {
          logError("useBrandStats:submissions", submissionsError);
          throw new Error(mapErrorToUserMessage(submissionsError));
        }
        submissions = submissionsData || [];
      }

      const activeCampaigns = campaigns?.filter(c => c.status === "active").length || 0;
      const totalBudget = campaigns?.reduce((sum, c) => sum + Number(c.total_budget || 0), 0) || 0;
      // M-01: spent is the approved-only recompute (same helper as the
      // campaign cards), not the raw spent_budget column — the two can
      // diverge, and the UI must not show two different "spent" figures.
      const spentBudget = sumApprovedSpend(submissions);
      // M-02: brand total views count approved|paid submissions only.
      const totalViews = submissions?.filter(s => s.status === "approved" || s.status === "paid").reduce((sum, s) => sum + (s.views || 0), 0) || 0;
      const totalSubmissions = submissions?.length || 0;

      return {
        totalCampaigns: campaigns?.length || 0,
        activeCampaigns,
        totalBudget,
        spentBudget,
        totalViews,
        totalSubmissions,
      };
    },
    enabled: !!user,
  });
}

export interface AdminDashboardStats {
  total_submissions: number;
  pending_submissions: number;
  approved_submissions: number;
  total_views_approved: number;
  total_earnings_approved: number;
  pending_payouts: number;
  pending_payout_amount: number;
  total_paid_out: number;
  total_owed_to_creators: number;
  pending_brand_apps: number;
  total_campaigns: number;
  healthy_campaigns: number;
  needs_attention_campaigns: number;
  underperforming_campaigns: number;
  recent_pending_submissions: {
    id: string;
    created_at: string;
    creator_name: string | null;
    campaign_name: string | null;
  }[];
  recent_pending_payouts: {
    id: string;
    amount: number;
    payout_method: string;
    created_at: string;
    creator_name: string | null;
  }[];
}

// I-DB-04: the admin dashboard used to fetch the whole submissions,
// payouts, wallets and campaigns tables client-side and aggregate in
// the browser — every list silently capped at 1,000 PostgREST rows.
// The admin_dashboard_stats() RPC (migration 20261204040000) returns
// the same aggregates + the recent 5 pending submissions/payouts from
// the server, admin-only. The per-campaign list for the refresh picker
// still comes from useCampaigns (107 rows, bounded by the picker).
export function useAdminDashboardStats() {
  const { role } = useAuth();

  return useQuery({
    queryKey: ["stats", "admin-dashboard"],
    queryFn: async () => {
      if (!hasAdminAccess(role)) {
        throw new Error("Unauthorized");
      }
      const { data, error } = await supabase.rpc("admin_dashboard_stats");
      if (error) {
        logError("useAdminDashboardStats", error);
        throw new Error(mapErrorToUserMessage(error));
      }
      return data as unknown as AdminDashboardStats;
    },
    enabled: hasAdminAccess(role),
  });
}

export interface AdminSubmissionCount {
  campaign_id: string;
  total: number;
  pending: number;
  approved: number;
}

// I-DB-04: the admin submissions page needs per-campaign counts, not
// rows. The admin_submission_counts() RPC (migration 20261204040000)
// returns them server-side; the old code fetched every submission
// row and counted in the browser.
export function useAdminSubmissionCounts() {
  const { role } = useAuth();

  return useQuery({
    queryKey: ["stats", "admin-submission-counts"],
    queryFn: async () => {
      if (!hasAdminAccess(role)) {
        throw new Error("Unauthorized");
      }
      const { data, error } = await supabase.rpc("admin_submission_counts");
      if (error) {
        logError("useAdminSubmissionCounts", error);
        throw new Error(mapErrorToUserMessage(error));
      }
      return data as unknown as AdminSubmissionCount[];
    },
    enabled: hasAdminAccess(role),
  });
}

export function useAdminStats() {
  const { role } = useAuth();
  
  return useQuery({
    queryKey: ["stats", "admin"],
    queryFn: async () => {
      // Server-side role check is done via RLS, but we also check client-side
      // to provide better UX and avoid unnecessary API calls
      if (!hasAdminAccess(role)) {
        throw new Error("Unauthorized");
      }

      // Get all campaigns
      const { data: campaigns, error: campaignsError } = await supabase
        .from("campaigns")
        .select("total_budget, status");

      if (campaignsError) {
        logError("useAdminStats:campaigns", campaignsError);
        throw new Error(mapErrorToUserMessage(campaignsError));
      }

      // Get all submissions
      const { data: submissions, error: submissionsError } = await supabase
        .from("submissions")
        .select("views, earnings, status");

      if (submissionsError) {
        logError("useAdminStats:submissions", submissionsError);
        throw new Error(mapErrorToUserMessage(submissionsError));
      }

      // Get pending payouts
      const { data: payouts, error: payoutsError } = await supabase
        .from("payouts")
        .select("amount, status")
        .eq("status", "pending");

      if (payoutsError) {
        logError("useAdminStats:payouts", payoutsError);
        throw new Error(mapErrorToUserMessage(payoutsError));
      }

      const activeCampaigns = campaigns?.filter(c => c.status === "active").length || 0;
      // M-01: platform spend is the approved-only recompute, not the raw
      // spent_budget column (see useBrandStats).
      const totalPlatformSpend = sumApprovedSpend(submissions);
      // M-02: admin total views/earnings count approved|paid submissions
      // only — pending estimates and rejected clips are excluded.
      const approvedSubmissions = submissions?.filter(s => s.status === "approved" || s.status === "paid") || [];
      const totalViews = approvedSubmissions.reduce((sum, s) => sum + (s.views || 0), 0);
      const pendingPayouts = payouts?.reduce((sum, p) => sum + Number(p.amount || 0), 0) || 0;
      const pendingSubmissions = submissions?.filter(s => s.status === "pending").length || 0;

      return {
        totalCampaigns: campaigns?.length || 0,
        activeCampaigns,
        totalPlatformSpend,
        totalViews,
        pendingPayouts,
        pendingPayoutsCount: payouts?.length || 0,
        pendingSubmissions,
        totalSubmissions: submissions?.length || 0,
      };
    },
    enabled: hasAdminAccess(role),
  });
}
