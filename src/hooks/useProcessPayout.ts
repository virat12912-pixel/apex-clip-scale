import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { extractEdgeFunctionError } from "@/lib/edgeFunctionError";

export type PayoutAction = "approve" | "reject" | "paid";

/**
 * Shared admin payout action (B-ADMIN-02).
 *
 * Every admin surface that acts on a payout (the flat payouts list, the
 * per-campaign payouts view, the per-user payout tab) goes through this
 * hook so the three actions — Approve, Reject, Mark Paid — are wired to
 * the same `process-payout` edge function the E2E test proved works, and
 * a failure surfaces the server's real error message instead of the
 * generic "Edge Function returned a non-2xx status code" toast.
 */
export function useProcessPayout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ payoutId, action }: { payoutId: string; action: PayoutAction }) => {
      const { data, error } = await supabase.functions.invoke("process-payout", {
        body: { payout_id: payoutId, action },
      });
      if (error) {
        throw new Error(await extractEdgeFunctionError(error, data));
      }
      const body = data as { error?: string } | null;
      if (body?.error) throw new Error(body.error);
      return data;
    },
    onSuccess: () => {
      // F-14: invalidate the full payout surface, not just payouts+wallet
      // — the per-campaign participant list and final submissions would
      // otherwise show a stale payout status until refetch.
      queryClient.invalidateQueries({ queryKey: ["payouts"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
      queryClient.invalidateQueries({ queryKey: ["campaign_participants"] });
      queryClient.invalidateQueries({ queryKey: ["final-submissions"] });
      queryClient.invalidateQueries({ queryKey: ["final-submission"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });
}

export function payoutActionLabel(action: PayoutAction): string {
  return action === "paid" ? "paid" : `${action}d`;
}
