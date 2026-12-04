import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase, supabaseConfigured } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { hasAdminAccess } from "@/lib/roles";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { dedupeById } from "@/lib/formatNumber";
import {
  pageRange,
  resolvePage,
  toPageResult,
  type PageParams,
  type PageResult,
} from "@/lib/pagination";

export interface Wallet {
  id: string;
  user_id: string;
  pending_balance: number;
  paid_balance: number;
  locked_earnings: number;
  created_at: string;
  updated_at: string;
}

export interface Payout {
  id: string;
  user_id: string;
  amount: number;
  payout_method: string;
  payout_email: string;
  status: "pending" | "approved" | "paid" | "rejected";
  admin_notes: string | null;
  processed_at: string | null;
  created_at: string;
  // A-ARCH-05: external payment reference (PayPal batch id / tx hash /
  // note) — required before a payout can be marked paid.
  payment_reference?: string | null;
  campaign_id?: string | null;
  user_profile?: {
    full_name: string | null;
    email: string;
    solana_wallet_address?: string | null;
  } | null;
}

export function useWallet() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["wallet", user?.id],
    queryFn: async () => {
      if (!user) return null;

      const { data, error } = await supabase
        .from("wallets")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      if (error) throw error;
      return data as Wallet | null;
    },
    enabled: !!user,
  });
}

export function usePayouts() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["payouts", user?.id],
    queryFn: async () => {
      if (!user) return [];

      // Explicitly exclude admin_notes for security
      const { data, error } = await supabase
        .from("payouts")
        .select("id, user_id, amount, payout_method, payout_email, status, processed_at, created_at, campaign_id")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as (Omit<Payout, 'admin_notes'> & { campaign_id?: string })[];
    },
    enabled: !!user,
  });
}

// Admin payouts list — paginated (I-DB-04). The old version fetched
// the whole table, which PostgREST silently caps at 1,000 rows.
// `statuses` / `userId` filter server-side; `missingReference` limits
// to paid payouts with no external payment reference (A-ARCH-05
// reconciliation list). The page shows "Showing X–Y of N" via
// PaginationControls.
export function useAllPayouts(params?: PageParams & {
  statuses?: string[];
  userId?: string;
  missingReference?: boolean;
}) {
  const { role } = useAuth();
  const { page, pageSize } = resolvePage(params);
  const statuses = params?.statuses;
  const userId = params?.userId || undefined;
  const missingReference = params?.missingReference ?? false;

  return useQuery<PageResult<Payout>>({
    queryKey: ["payouts", "all", page, pageSize, statuses?.join(",") ?? "all", userId ?? "all", missingReference],
    queryFn: async () => {
      // Client-side role check before API call
      if (!hasAdminAccess(role)) {
        throw new Error("Unauthorized");
      }

      const { from, to } = pageRange(page, pageSize);
      let query = supabase
        .from("payouts")
        .select(`
          *,
          user_profile:profiles!payouts_user_id_fkey(full_name, email, solana_wallet_address)
        `, { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to);
      if (statuses?.length) query = query.in("status", statuses as Payout["status"][]);
      if (userId) query = query.eq("user_id", userId);
      if (missingReference) {
        query = query.eq("status", "paid").or("payment_reference.is.null,payment_reference.eq.");
      }
      const { data, error, count } = await query;

      if (error) {
        logError("useAllPayouts", error);
        throw new Error(mapErrorToUserMessage(error));
      }
      // B-ADMIN-06: guard against a genuinely duplicated row (same id
      // twice) reaching the admin list.
      return toPageResult(dedupeById(data), count ?? 0, page, pageSize);
    },
    enabled: hasAdminAccess(role),
  });
}

export function useRequestPayout() {
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();

  return useMutation({
    mutationFn: async ({ amount, campaign_id, payout_email, discord_username }: { amount: number; campaign_id?: string; payout_email?: string; discord_username?: string }) => {
      if (!user || !profile) throw new Error("Not authenticated");

      // F-02/F-08: never raw-fetch `${VITE_SUPABASE_URL}/functions/v1/…`
      // — with env vars missing that URL is `undefined/functions/v1/…`,
      // and response.json() on a non-JSON error body throws, masking the
      // real error. functions.invoke handles auth + error mapping.
      if (!supabaseConfigured) {
        throw new Error("Payouts are not available right now — the site's database connection is not configured.");
      }
      const { data, error } = await supabase.functions.invoke("request-payout", {
        body: {
          user_id: user.id,
          amount,
          payout_method: profile.payout_method || "paypal",
          discord_username: discord_username?.trim() || undefined,
          payout_email: payout_email?.trim() || (profile.payout_method === "usdc_solana"
            ? profile.solana_wallet_address
            : (profile.payout_email || profile.email)),
          campaign_id,
        },
      });
      if (error) throw new Error((data as { error?: string } | null)?.error || error.message || "Failed to request payout");
      if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
      return (data as { payout?: unknown }).payout;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["payouts"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
  });
}
