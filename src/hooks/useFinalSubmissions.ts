import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { validateImageUpload, validateVideoUpload } from "@/lib/uploadValidation";
import {
  pageRange,
  resolvePage,
  toPageResult,
  type PageParams,
  type PageResult,
} from "@/lib/pagination";

export interface FinalSubmission {
  id: string;
  campaign_id: string;
  user_id: string;
  video_link_1: string;
  video_link_2: string;
  video_link_3: string;
  video_screenshot_1: string | null;
  video_screenshot_2: string | null;
  video_screenshot_3: string | null;
  followers_count: number;
  account_analytics_screenshot: string | null;
  demographics_screenshot: string | null;
  ran_paid_ads: boolean;
  videos_deleted: boolean;
  content_is_original: boolean;
  status: "submitted" | "under_review" | "approved" | "rejected" | "paid";
  tracked_views: number;
  verified_views: number | null;
  final_earnings: number;
  admin_notes: string | null;
  client_payment_received: boolean;
  submitted_at: string;
  reviewed_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  attempt_count?: number;
  // Joined fields
  campaign?: {
    name: string;
    rate_value: number;
    rate_unit: number;
    status: string;
    min_payout_views: number | null;
  };
  creator_profile?: {
    full_name: string | null;
    email: string;
    avatar_url: string | null;
  };
}

export interface FinalSubmissionReview {
  id: string;
  final_submission_id: string;
  reviewer_id: string;
  action: string;
  previous_verified_views: number | null;
  new_verified_views: number | null;
  previous_earnings: number | null;
  new_earnings: number | null;
  notes: string | null;
  created_at: string;
}

// Get a user's final submission for a specific campaign
export function useFinalSubmission(campaignId: string) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // Subscribe to realtime changes on the user's final submission
  useEffect(() => {
    if (!user || !campaignId) return;
    const channel = supabase
      .channel(`final-submission-${campaignId}-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "final_submissions",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["final-submission", campaignId, user.id] });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, campaignId, queryClient]);

  return useQuery({
    queryKey: ["final-submission", campaignId, user?.id],
    queryFn: async () => {
      if (!user || !campaignId) return null;
      const { data, error } = await supabase
        .from("final_submissions")
        .select("*")
        .eq("campaign_id", campaignId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      return data as FinalSubmission | null;
    },
    enabled: !!user && !!campaignId,
  });
}

// Get all final submissions for the current user (for earnings page)
export function useMyFinalSubmissions() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["final-submissions", "my", user?.id],
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from("final_submissions")
        .select(`
          *,
          campaign:campaigns(name, rate_value, rate_unit, status, min_payout_views)
        `)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as FinalSubmission[];
    },
    enabled: !!user,
  });
}

// Get all final submissions (admin) — paginated (I-DB-04). The old
// version fetched the whole table, which PostgREST silently caps at
// 1,000 rows. `status` filters server-side; the page shows
// "Showing X–Y of N" via PaginationControls.
export function useAllFinalSubmissions(params?: PageParams & { status?: string }) {
  const { role } = useAuth();
  const { page, pageSize } = resolvePage(params);
  const status = params?.status && params.status !== "all" ? params.status : undefined;

  return useQuery<PageResult<FinalSubmission>>({
    queryKey: ["final-submissions", "all", page, pageSize, status ?? "all"],
    queryFn: async () => {
      if (role !== "admin") throw new Error("Unauthorized");
      const { from, to } = pageRange(page, pageSize);
      let query = supabase
        .from("final_submissions")
        .select(`
          *,
          campaign:campaigns(name, rate_value, rate_unit, status),
          creator_profile:profiles!final_submissions_user_id_fkey(full_name, email, avatar_url)
        `, { count: "exact" })
        .order("submitted_at", { ascending: false })
        .range(from, to);
      if (status) query = query.eq("status", status as FinalSubmission["status"]);
      const { data, error, count } = await query;
      if (error) throw error;
      return toPageResult(data as FinalSubmission[], count ?? 0, page, pageSize);
    },
    enabled: role === "admin",
  });
}

// Get review history for a final submission
export function useFinalSubmissionReviews(finalSubmissionId: string) {
  return useQuery({
    queryKey: ["final-submission-reviews", finalSubmissionId],
    queryFn: async () => {
      if (!finalSubmissionId) return [];
      const { data, error } = await supabase
        .from("final_submission_reviews")
        .select("*")
        .eq("final_submission_id", finalSubmissionId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as FinalSubmissionReview[];
    },
    enabled: !!finalSubmissionId,
  });
}

// Create final submission (clipper)
export function useCreateFinalSubmission() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (params: {
      campaign_id: string;
      video_link_1: string;
      video_link_2: string;
      video_link_3: string;
      video_screenshot_1?: string;
      video_screenshot_2?: string;
      video_screenshot_3?: string;
      // Attestations are no longer collected in the final submission form
      // (removed 2026-12-04) — the DB columns keep their defaults
      // (followers_count 0, booleans false/false/true), so these stay
      // optional for any caller that still passes them.
      followers_count?: number;
      account_analytics_screenshot?: string;
      demographics_screenshot?: string;
      ran_paid_ads?: boolean;
      videos_deleted?: boolean;
      content_is_original?: boolean;
      tracked_views: number;
    }) => {
      if (!user) throw new Error("Not authenticated");
      const { data, error } = await supabase
        .from("final_submissions")
        .insert({ ...params, user_id: user.id })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["final-submission"] });
      queryClient.invalidateQueries({ queryKey: ["final-submissions"] });
    },
  });
}

// Clipper: resend analytics after rejection (max 2 resends)
export const MAX_FINAL_ATTEMPTS = 3;
export function useResubmitFinalSubmission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, attempt_count, ...updates }: {
      id: string; attempt_count: number;
      video_link_1: string; video_link_2: string; video_link_3: string;
      video_screenshot_1: string; video_screenshot_2: string; video_screenshot_3: string;
      account_analytics_screenshot: string;
      // H-13: resends carry the same real attestations + demographics
      // screenshot as a first submission — never hardcoded values.
      demographics_screenshot?: string;
      followers_count?: number;
      ran_paid_ads?: boolean;
      videos_deleted?: boolean;
      content_is_original?: boolean;
    }) => {
      const { data, error } = await supabase
        .from("final_submissions")
        .update({ ...updates, attempt_count: attempt_count + 1, status: "submitted", final_earnings: 0, verified_views: null })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["final-submission"] });
      queryClient.invalidateQueries({ queryKey: ["final-submissions"] });
    },
  });
}

// Admin: update final submission — restricted to the non-money admin
// note (H-09). Status, verified_views and final_earnings move only
// through the review-final-submission Edge Function (C-04); the old
// approve/reject path that wrote them from AdminFinalReviews is gone.
export function useUpdateFinalSubmission() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, admin_notes }: { id: string; admin_notes?: string | null }) => {
      const { data, error } = await supabase
        .from("final_submissions")
        .update({ admin_notes })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["final-submission"] });
      queryClient.invalidateQueries({ queryKey: ["final-submissions"] });
    },
  });
}

// I-DB-06: the direct-insert review hook is gone. Review-history
// rows are written only by the accounting_review_final RPC, reached
// through the review-final-submission edge function (see
// AdminFinalReviews). A direct PostgREST insert 403s under the
// revoked policy, so the old hook could only ever fail.


// Upload a final-submission file to the final-submissions bucket.
// B-17: validate MIME type + extension + size BEFORE uploading — the
// bucket has no server-side validation, and upsert:true lets an owner
// overwrite their own files, so the check must happen here.
// Recordings are videos and screenshots are images — the old code ran
// EVERY file through the image validator, so a real screen recording
// was rejected with "Only image files can be uploaded."
export async function uploadFinalSubmissionScreenshot(
  userId: string,
  campaignId: string,
  file: File,
  label: string,
  kind: "recording" | "screenshot" = "screenshot",
): Promise<string> {
  const validationError =
    kind === "recording" ? validateVideoUpload(file) : validateImageUpload(file);
  if (validationError) throw new Error(validationError);
  const ext = file.name.split(".").pop() || (kind === "recording" ? "mp4" : "png");
  const path = `${userId}/${campaignId}/${label}-${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from("final-submissions")
    .upload(path, file, { upsert: true });

  if (error) throw error;

  return path;
}

export function getFinalSubmissionFilePath(fileRef: string | null): string | null {
  if (!fileRef) return null;
  if (!/^https?:\/\//i.test(fileRef)) return fileRef;
  const marker = "/storage/v1/object/public/final-submissions/";
  const markerIndex = fileRef.indexOf(marker);
  if (markerIndex < 0) return null;
  try {
    return decodeURIComponent(fileRef.slice(markerIndex + marker.length));
  } catch {
    return null;
  }
}
