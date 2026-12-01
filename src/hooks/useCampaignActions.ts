import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useDeleteCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: string | { id: string; onProgress?: (deleted: number, total: number) => void }) => {
      const id = typeof params === "string" ? params : params.id;
      const onProgress = typeof params === "string" ? undefined : params.onProgress;
      // H-07: submissions must be deleted through the delete-submission
      // Edge Function (accounting_clip "delete"), which reverses wallet
      // earnings / campaign spend server-side and refuses paid clips.
      // A direct `submissions` DELETE bypasses that reversal — and an
      // admin has no DELETE policy on other users' submissions at all,
      // so the old client-side delete failed on them.
      const { data: submissions, error: listError } = await supabase
        .from("submissions")
        .select("id")
        .eq("campaign_id", id);

      if (listError) throw listError;

      // F-28: delete the clips in parallel batches (5 at a time) instead
      // of one sequential round trip per clip, with progress reported to
      // the caller. Still fail-safe: any failure aborts before the
      // campaign delete below, so no half-deleted set is ever left.
      const BATCH_SIZE = 5;
      let deleted = 0;
      const total = (submissions ?? []).length;
      for (let i = 0; i < total; i += BATCH_SIZE) {
        const batch = (submissions ?? []).slice(i, i + BATCH_SIZE);
        const outcomes = await Promise.all(batch.map(async (sub) => {
          const { data, error } = await supabase.functions.invoke("delete-submission", {
            body: { submission_id: sub.id },
          });
          if (error) return new Error((data as { error?: string } | null)?.error || error.message);
          if ((data as { error?: string } | null)?.error) return new Error((data as { error: string }).error);
          return null;
        }));
        const firstFailure = outcomes.find((o) => o !== null);
        if (firstFailure) throw firstFailure;
        deleted += batch.length;
        onProgress?.(deleted, total);
      }

      // Then delete the campaign
      const { error } = await supabase
        .from("campaigns")
        .delete()
        .eq("id", id);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
    },
  });
}
