import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapErrorToUserMessage } from "@/lib/errorMapping";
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
  earning_cap: number | null;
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

// I-DB-04 / I-DB-02: spent_budget is read straight from the DB column
// now. The old withApprovedSpend recomputed it client-side with two
// extra queries per campaign list (and could disagree with the
// server's budget gates after a final review). The DB column is
// maintained by the atomic-accounting RPCs through
// campaign_accepted_spend() — the UNION of submission creators and
// final users, fixed in migration 20261204040000 — and resynced live,
// so the UI and the server gates now read the same figure.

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
      // spent_budget comes from the DB column (see above).
      return dedupeById(data as Campaign[]);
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
      return data as Campaign;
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
      earning_cap?: number;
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
          earning_cap: campaign.earning_cap,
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
// max_earnings_per_post, earning_cap, total_budget) are admin-only — they are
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
      earning_cap?: number | null;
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

// Earning caps (Ramon, 2026-12-04): when caps are set or changed on a
// live campaign, existing accepted clips are recomputed with the caps
// from the campaign's start (oldest clip first, per creator). Admin-only
// RPC; the server adjusts wallets (except creators with an approved
// final or an in-flight payout) and recomputes the campaign spend.
export function useRecalculateCampaignEarnings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      const { data, error } = await supabase.rpc("recalculate_campaign_earnings", {
        p_campaign: campaignId,
      });
      if (error) throw error;
      return data as unknown as {
        success: boolean;
        clips_updated: number;
        creators_updated: number;
        creators_skipped_final: number;
        creators_skipped_payout: number;
        total_wallet_delta: number;
      };
    },
    onSuccess: (_data, campaignId) => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["campaign", campaignId] });
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
    },
  });
}
