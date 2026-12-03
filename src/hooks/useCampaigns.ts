import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { dedupeById } from "@/lib/formatNumber";
import { useAuth } from "./useAuth";
import { Database } from "@/integrations/supabase/types";

export type CampaignStatus = Database["public"]["Enums"]["campaign_status"];
export type PlatformType = Database["public"]["Enums"]["platform_type"];

export interface Campaign {
  id: string;
  created_by: string;
  name: string;
  description: string | null;
  requirements: string | null;
  platforms: PlatformType[];
  niche: string | null;
  rate_value: number;
  rate_unit: number;
  min_views: number;
  min_payout_views: number | null;
  max_earnings_per_post: number | null;
  total_budget: number;
  spent_budget: number;
  status: CampaignStatus;
  health_status?: string | null;
  image_url: string | null;
  duration_days: number | null;
  end_date: string | null;
  required_hashtags: string[] | null;
  required_links: string[] | null;
  created_at: string;
  updated_at: string;
  creator_profile?: {
    full_name: string | null;
    avatar_url: string | null;
  };
}

// Budget used shown in the UI only counts accepted (approved/paid) clips.
// Pending clips stay private to the creator until approved.
export function sumApprovedSpend(
  submissions: { status: string; earnings: number | null }[],
): number {
  return (submissions || [])
    .filter((s) => s.status === "approved" || s.status === "paid")
    .reduce((sum, s) => sum + Number(s.earnings || 0), 0);
}

// F-18: the recompute error is surfaced, not swallowed. On failure the
// campaigns keep their DB spent_budget (never silently overwritten with
// $0, which used to overstate remaining budget) and the error is logged
// and exposed via getLastSpendError() so a page can show an error state.
// Divergence note (kept, documented): the UI shows the recomputed
// approved-only sum while the server's budget gates use the DB
// spent_budget column — the two can disagree after any server-side
// adjustment (e.g. a final review), and the recomputed figure is the one
// the UI displays. See also sumApprovedSpend / useStats (M-01).
let lastSpendError: Error | null = null;
export function getLastSpendError(): Error | null {
  return lastSpendError;
}

async function withApprovedSpend<T extends { id: string; spent_budget: number }>(campaigns: T[]): Promise<T[]> {
  if (!campaigns.length) return campaigns;
  // B-ADMIN-08: this recompute must mirror public.campaign_accepted_spend
  // (supabase/pending-migrations/20261108020000_atomic_accounting.sql),
  // the server's accepted-only rule — per creator, an approved/paid
  // final submission's final_earnings REPLACES that creator's approved
  // clip sum. The old code summed approved clips only, so for Hh (one
  // creator, approved final $2,620.73) the admin view showed the clip
  // sum instead of the corrected $2,620.73 figure and the Overspent
  // warning compared against the wrong number.
  const [clipRows, finalRows] = await Promise.all([
    supabase
      .from("submissions")
      .select("campaign_id, creator_id, earnings")
      .in("campaign_id", campaigns.map((c) => c.id))
      .in("status", ["approved", "paid"]),
    supabase
      .from("final_submissions")
      .select("campaign_id, user_id, final_earnings")
      .in("campaign_id", campaigns.map((c) => c.id))
      .in("status", ["approved", "paid"]),
  ]);
  const error = clipRows.error || finalRows.error;
  if (error) {
    // F-18: do NOT overwrite spent_budget with 0 on failure — return the
    // campaigns untouched (DB figure) and surface the error.
    lastSpendError = new Error(mapErrorToUserMessage(error));
    logError("useCampaigns:withApprovedSpend", error);
    return campaigns;
  }
  lastSpendError = null;
  const clipTotals = new Map<string, number>();
  (clipRows.data || []).forEach((s: { campaign_id: string; creator_id: string; earnings: number | null }) =>
    clipTotals.set(
      `${s.campaign_id}:${s.creator_id}`,
      (clipTotals.get(`${s.campaign_id}:${s.creator_id}`) || 0) + Number(s.earnings || 0),
    ),
  );
  const finalTotals = new Map<string, number>();
  (finalRows.data || []).forEach((f: { campaign_id: string; user_id: string; final_earnings: number | null }) =>
    finalTotals.set(`${f.campaign_id}:${f.user_id}`, Number(f.final_earnings || 0)),
  );
  const creatorKeys = new Set<string>([...clipTotals.keys(), ...finalTotals.keys()]);
  const totals = new Map<string, number>();
  creatorKeys.forEach((key) => {
    const [campaignId] = key.split(":");
    const accepted = finalTotals.has(key) ? (finalTotals.get(key) || 0) : (clipTotals.get(key) || 0);
    totals.set(campaignId, (totals.get(campaignId) || 0) + accepted);
  });
  return campaigns.map((c) => ({ ...c, spent_budget: totals.get(c.id) ?? 0 }));
}

export function useCampaigns(filters?: { status?: CampaignStatus | "all"; niche?: string; search?: string; createdBy?: string }) {
  return useQuery({
    queryKey: ["campaigns", filters],
    queryFn: async () => {
      let query = supabase
        .from("campaigns")
        .select(`
          *,
          creator_profile:profiles!campaigns_created_by_fkey(full_name, avatar_url)
        `)
        .order("created_at", { ascending: false });

      if (filters?.status && filters.status !== "all") {
        query = query.eq("status", filters.status);
      }

      if (filters?.createdBy) {
        query = query.eq("created_by", filters.createdBy);
      }

      if (filters?.niche && filters.niche !== "all") {
        query = query.eq("niche", filters.niche);
      }

      if (filters?.search) {
        query = query.ilike("name", `%${filters.search}%`);
      }

      const { data, error } = await query;

      if (error) throw error;
      // B-ADMIN-06: guard against a genuinely duplicated row (same id
      // twice). Two campaigns sharing a name are still two campaigns.
      return withApprovedSpend(dedupeById(data as Campaign[]));
    },
  });
}

export function useCampaign(id: string) {
  return useQuery({
    queryKey: ["campaign", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("campaigns")
        .select(`
          *,
          creator_profile:profiles!campaigns_created_by_fkey(full_name, avatar_url)
        `)
        .eq("id", id)
        .single();

      if (error) throw error;
      const [c] = await withApprovedSpend([data as Campaign]);
      return c;
    },
    enabled: !!id,
  });
}

export function useCreateCampaign() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (campaign: {
      name: string;
      description?: string;
      requirements?: string;
      platforms: PlatformType[];
      niche?: string;
      rate_value: number;
      rate_unit: number;
      min_views?: number;
      min_payout_views?: number;
      max_earnings_per_post?: number;
      total_budget: number;
      duration_days?: number;
      required_hashtags?: string[];
      required_links?: string[];
      image_url?: string;
    }) => {
      if (!user) throw new Error("Not authenticated");

      // Campaign creation goes through the create-campaign Edge Function,
      // which validates the fields server-side. Admin-only: the function
      // rejects non-admin callers, and the setup page lives behind the
      // admin route guard. There is no funding gate — money is handled
      // off-site, and the function never touches any balance. No direct
      // `campaigns` insert from the browser.
      const { data, error } = await supabase.functions.invoke("create-campaign", {
        body: {
          name: campaign.name,
          description: campaign.description,
          requirements: campaign.requirements,
          platforms: campaign.platforms,
          niche: campaign.niche,
          rate_value: campaign.rate_value,
          rate_unit: campaign.rate_unit,
          min_views: campaign.min_views,
          min_payout_views: campaign.min_payout_views,
          max_earnings_per_post: campaign.max_earnings_per_post,
          total_budget: campaign.total_budget,
          duration_days: campaign.duration_days,
          required_hashtags: campaign.required_hashtags,
          required_links: campaign.required_links,
          image_url: campaign.image_url,
        },
      });
      if (error) throw new Error((data as { error?: string } | null)?.error || error.message);
      if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
      return (data as { campaign: unknown }).campaign;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });
}

// H-09 (amended B-ADMIN-01): money fields (rate_value, rate_unit,
// max_earnings_per_post, total_budget) are admin-only — they are
// server-managed for creators (create-campaign inserts them; the
// accounting RPCs move spent_budget), and the campaign-edit form lives
// behind the admin route guard. They are accepted here because the
// PostgREST update as admin is the API the edit form wires to (QA §5:
// campaign edit as admin works, creator blocked by RLS) — RLS, not this
// hook, is the enforcement. `status` stays: CampaignDetail's pause /
// resume / complete flow uses this hook for status only. `spent_budget`
// is NEVER client-writable.
export function useUpdateCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...updates }: {
      id: string;
      name?: string;
      description?: string;
      requirements?: string;
      platforms?: PlatformType[];
      niche?: string;
      rate_value?: number;
      rate_unit?: number;
      max_earnings_per_post?: number;
      total_budget?: number;
      min_views?: number;
      min_payout_views?: number;
      status?: CampaignStatus;
      duration_days?: number;
      end_date?: string;
      required_hashtags?: string[];
      required_links?: string[];
      image_url?: string;
    }) => {
      const { data, error } = await supabase
        .from("campaigns")
        .update(updates)
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["campaign", data.id] });
    },
  });
}
