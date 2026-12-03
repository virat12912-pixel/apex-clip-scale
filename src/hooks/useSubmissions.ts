import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { getMissingCaptionRequirements, isBioLinkRequirementSatisfied, ProfileLinkData } from "@/lib/campaignRequirements";
import { dedupeById } from "@/lib/formatNumber";
import { useEffect } from "react";
import { SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS, SUBMIT_FETCH_MAX_ATTEMPTS, SUBMIT_PROCESS_TIMEOUT_MS } from "@/lib/timeouts";

export { SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS, SUBMIT_FETCH_MAX_ATTEMPTS, SUBMIT_PROCESS_TIMEOUT_MS };

/** Live stage of a submit/reprocess, for the progress UI (B-CRIT-01:
    the browser submit used to hang forever — the fetch retried 3x with
    no timeout, so one clip could hold the form 250s+ on "Checking clip
    0 of 1...". Every call in the path is now bounded by the deadlines
    in src/lib/timeouts.ts, and a timeout records a per-clip "saved but
    not processed" outcome instead of locking the form). */
export type SubmitStage =
  | "saving"
  | "fetching_views"
  | "checking_requirements"
  | "processing"
  | "done";

export interface Submission {
  id: string;
  campaign_id: string;
  creator_id: string;
  clip_url: string;
  platform: "tiktok" | "instagram" | "youtube";
  views: number;
  likes: number;
  comments: number;
  earnings: number;
  status: "pending" | "approved" | "rejected" | "paid";
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
  submitted_views?: number;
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
  };
}

export function useMySubmissions() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // Set up realtime subscription for view updates
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel('my-submissions-realtime')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'submissions',
          filter: `creator_id=eq.${user.id}`
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["submissions", "my", user.id] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, queryClient]);

  return useQuery({
    queryKey: ["submissions", "my", user?.id],
    queryFn: async () => {
      if (!user) return [];

      // Explicitly exclude admin_notes for security
      const { data, error } = await supabase
        .from("submissions")
        .select(`
          id, campaign_id, creator_id, clip_url, platform, views, likes, comments, earnings, status, created_at, updated_at,
          campaign:campaigns(name, rate_value, rate_unit, status, min_payout_views)
        `)
        .eq("creator_id", user.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as Omit<Submission, 'admin_notes'>[];
    },
    enabled: !!user,
  });
}

export function useCampaignSubmissions(campaignId: string) {
  return useQuery({
    queryKey: ["submissions", "campaign", campaignId],
    queryFn: async () => {
      // Explicitly exclude admin_notes for brand users viewing their campaign submissions
      const { data, error } = await supabase
        .from("submissions")
        .select(`
          id, campaign_id, creator_id, clip_url, platform, views, likes, comments, earnings, status, created_at, updated_at,
          creator_profile:profiles!submissions_creator_id_fkey(full_name, email)
        `)
        .eq("campaign_id", campaignId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as Omit<Submission, 'admin_notes'>[];
    },
    enabled: !!campaignId,
  });
}

export function useAllSubmissions() {
  const { role } = useAuth();
  const queryClient = useQueryClient();

  // Set up realtime subscription for admin view updates (all submissions)
  useEffect(() => {
    if (role !== "admin") return;

    const channel = supabase
      .channel('all-submissions-realtime')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'submissions'
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["submissions", "all"] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [role, queryClient]);
  
  return useQuery({
    queryKey: ["submissions", "all"],
    queryFn: async () => {
      // Client-side role check before API call
      if (role !== "admin") {
        throw new Error("Unauthorized");
      }

      const { data, error } = await supabase
        .from("submissions")
        .select(`
          *,
          campaign:campaigns(name, rate_value, rate_unit, status, min_payout_views),
          creator_profile:profiles!submissions_creator_id_fkey(full_name, email)
        `)
        .order("created_at", { ascending: false });

      if (error) {
        logError("useAllSubmissions", error);
        throw new Error(mapErrorToUserMessage(error));
      }
      // B-ADMIN-06: guard against a genuinely duplicated row (same id
      // twice) reaching the admin list. Two rows with different ids are
      // two different submissions even when they share a campaign name.
      return dedupeById(data as Submission[]);
    },
    enabled: role === "admin",
  });
}

interface ViewData {
  views: number;
  likes: number;
  comments: number;
  description?: string | null;
  author?: string | null;
  metricsAssertion?: string;
  /** True when every fetch attempt died on the deadline (B-CRIT-01). */
  fetchTimedOut?: boolean;
}

interface VerifiedAccount {
  platform: string;
  username: string;
  verified: boolean | null;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchViewsForPlatform(
  clipUrl: string,
  platform: string,
  maxRetries = SUBMIT_FETCH_MAX_ATTEMPTS,
  retryDelayMs = 1500,
  // B-10: when the caller already inserted the pending row, pass its id
  // so the minted metrics assertion is bound to that submission (H-04)
  // and cannot be replayed across duplicate rows.
  submissionId?: string,
  opts?: {
    /** Per-attempt deadline in ms (B-CRIT-01). */
    timeoutMs?: number;
    /** Called before each attempt so the UI can show real progress. */
    onAttempt?: (attempt: number, maxAttempts: number) => void;
  },
): Promise<ViewData> {
  if (platform !== "tiktok" && platform !== "instagram" && platform !== "youtube") {
    return { views: 0, likes: 0, comments: 0, description: null };
  }

  const functionName = platform === "instagram"
    ? "fetch-instagram-views"
    : platform === "youtube"
      ? "fetch-youtube-views"
      : "fetch-tiktok-views";
  const timeoutMs = opts?.timeoutMs ?? SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS;

  let lastError: unknown = null;
  let lastAttemptTimedOut = false;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    opts?.onAttempt?.(attempt, maxRetries);
    try {
      console.log(`[${platform}] Fetching views, attempt ${attempt}/${maxRetries}...`);

      const { data, error } = await supabase.functions.invoke(functionName, {
        body: {
          video_url: clipUrl,
          ...(submissionId ? { submission_id: submissionId } : {}),
        },
        // B-CRIT-01: bound the wait — without this, one slow scraper
        // fetch held the whole submit form indefinitely.
        timeout: timeoutMs,
      });

      if (error) {
        lastError = error;
        lastAttemptTimedOut = isTimeoutLikeError(error);
        console.warn(`[${platform}] Attempt ${attempt} failed:`, error.message);
        if (attempt < maxRetries) {
          await sleep(retryDelayMs * attempt); // Exponential backoff
          continue;
        }
      }

      if (data?.success === false) {
        const errorCode = data?.error_code || "unknown";
        console.warn(`[${platform}] API returned error: ${errorCode}`);
        
        // Don't retry for certain error codes
        if (errorCode === "VIDEO_NOT_FOUND" || errorCode === "PRIVATE_VIDEO") {
          throw new Error(`Video not accessible. Please check the URL is correct and the video is public.`);
        }
        
        if (attempt < maxRetries) {
          await sleep(retryDelayMs * attempt);
          continue;
        }
      }

      if (data?.play_count !== undefined) {
        console.log(`[${platform}] Successfully fetched views: ${data.play_count}, author: ${data.author}`);
        return {
          views: Number(data.play_count ?? 0),
          likes: Number(data.like_count ?? 0),
          comments: Number(data.comment_count ?? 0),
          description: (data.description as string | null | undefined) ?? null,
          author: (data.author as string | null | undefined) ?? null,
          metricsAssertion: typeof data.metrics_assertion === "string" ? data.metrics_assertion : undefined,
        };
      }

      // If we got here with no data, retry
      if (attempt < maxRetries) {
        await sleep(retryDelayMs * attempt);
        continue;
      }
    } catch (err) {
      lastError = err;
      lastAttemptTimedOut = isTimeoutLikeError(err);
      console.error(`[${platform}] Attempt ${attempt} error:`, err);

      // Re-throw user-friendly errors immediately
      if (err instanceof Error && err.message.includes("Video not accessible")) {
        throw err;
      }

      if (attempt < maxRetries) {
        await sleep(retryDelayMs * attempt);
        continue;
      }
    }
  }

  // All retries exhausted
  console.error(`[${platform}] All ${maxRetries} attempts failed. Last error:`, lastError);
  return { views: 0, likes: 0, comments: 0, description: null, author: null, fetchTimedOut: lastAttemptTimedOut };
}

/**
 * True when an edge-function failure looks like a deadline abort
 * (B-CRIT-01). The invoke `timeout` aborts the underlying fetch, which
 * surfaces as a FunctionsFetchError wrapping an AbortError — the message
 * varies by runtime, so match on the abort/timeout wording, not one
 * exact string.
 */
export function isTimeoutLikeError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const name = error instanceof Error ? error.name : "";
  return /abort|timeout|timed out|deadline/i.test(`${name} ${message}`);
}


export interface ClipSubmitResult {
  clip_url: string;
  status: "submitted" | "processing_failed" | "failed";
  error?: string;
}

export interface BatchSubmitResult {
  inserted: unknown[];
  /** One entry per clip the user submitted — never aborts the batch. */
  results: ClipSubmitResult[];
}

export function useCreateSubmission() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (params: {
      submissions: {
        campaign_id: string;
        clip_url: string;
        platform: "tiktok" | "instagram" | "youtube";
      }[];
      verifiedAccounts: VerifiedAccount[];
      /** F-20: called after each clip is checked (done, total, clipUrl). */
      onProgress?: (done: number, total: number, clipUrl: string) => void;
      /** B-CRIT-01: called when the stage changes, so the UI can show
          what is happening right now instead of a frozen counter. */
      onStage?: (stage: SubmitStage, done: number, total: number, clipUrl: string) => void;
    }): Promise<BatchSubmitResult> => {
      const { submissions: rawSubmissions, verifiedAccounts, onProgress, onStage } = params;
      if (!user) throw new Error("Not authenticated");

      // F-20: client-side dedup — the same URL twice in one batch (or the
      // same URL pasted into two inputs) is rejected up front with a
      // per-clip error instead of a late server duplicate error.
      const seenUrls = new Set<string>();
      const clipFailures: ClipSubmitResult[] = [];
      const submissions = rawSubmissions.filter((s) => {
        const key = s.clip_url.trim().toLowerCase();
        if (seenUrls.has(key)) {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: "Duplicate URL in this batch — submitted once." });
          return false;
        }
        seenUrls.add(key);
        return true;
      });
      if (submissions.length === 0) {
        throw new Error(clipFailures.map((f) => `${f.clip_url}: ${f.error}`).join("\n"));
      }

      // Fetch campaign requirements once (for validation)
      const campaignIds = [...new Set(submissions.map((s) => s.campaign_id))];
      const { data: campaigns, error: campaignError } = await supabase
        .from("campaigns")
        .select("id, status, total_budget, spent_budget, min_views, required_hashtags, required_links")
        .in("id", campaignIds);

      if (campaignError) throw campaignError;

      // Campaign row shape for the gate below (typed — no `any` casts).
      interface CampaignGateRow {
        id: string;
        status: string;
        total_budget: number | null;
        spent_budget: number | null;
        min_views: number | null;
        required_hashtags: string[] | null;
        required_links: string[] | null;
      }

      const campaignMap = new Map(
        (campaigns || []).map((c) => {
          const row = c as unknown as CampaignGateRow;
          return [
            row.id,
            {
              status: row.status,
              total_budget: Number(row.total_budget ?? 0),
              spent_budget: Number(row.spent_budget ?? 0),
              min_views: Number(row.min_views ?? 0),
              required_hashtags: row.required_hashtags ?? null,
              required_links: row.required_links ?? null,
            },
          ] as const;
        }),
      );

      // H-12: gate at insert — only `active` campaigns with budget left
      // accept submissions. Without this, a clip for a paused/completed
      // (or fully spent) campaign inserts a zeroed pending row that
      // process-submission then 409s forever.
      for (const s of submissions) {
        const campaign = campaignMap.get(s.campaign_id);
        if (!campaign) throw new Error("Campaign not found for submission.");
        if (campaign.status !== "active") {
          throw new Error("This campaign is not accepting submissions right now.");
        }
        if (campaign.total_budget - campaign.spent_budget <= 0) {
          throw new Error("This campaign's budget is fully spent.");
        }
      }

      // Pre-validate platforms
      for (const s of submissions) {
        if (s.platform !== "tiktok" && s.platform !== "instagram" && s.platform !== "youtube") {
          throw new Error("Auto-validation currently supports TikTok, Instagram, and YouTube only.");
        }
        if (!campaignMap.get(s.campaign_id)) throw new Error("Campaign not found for submission.");
      }

      // B-10 (insert-first): insert the zeroed pending row BEFORE fetching
      // metrics, so the fetch can mint a submission-bound assertion
      // (H-04) and the assertion cannot be replayed across duplicate rows.
      // The old fetch-first flow left assertions unbound; single-use then
      // rested on process-submission's pre-checks + the partial unique
      // index. If the fetch or the checks below fail, the zeroed pending
      // row stays and the clip can be retried in place via
      // useReprocessSubmission — it is never re-inserted (no duplicates).
      // Clips are processed one at a time in order; a failure on clip N
      // leaves clips 1..N-1 submitted and processed, which the error
      // message says plainly.
      interface SubmissionInsertRow {
        campaign_id: string;
        clip_url: string;
        platform: "tiktok" | "instagram" | "youtube";
        creator_id: string;
        submitted_views: number;
        views: number;
        earnings: number;
        likes: number;
        comments: number;
        status: "pending";
      }
      const insertedSubmissions: { id: string }[] = [];
      // F-20: per-clip outcomes in loop order (submitted / failed /
      // processing_failed); merged with clipFailures at the end so the
      // caller gets one entry per clip and the batch never aborts.
      const clipResults: ClipSubmitResult[] = [];
      const profileCache = new Map<string, ProfileLinkData>();
      for (let clipIndex = 0; clipIndex < submissions.length; clipIndex++) {
        const s = submissions[clipIndex];
        const campaignReq = campaignMap.get(s.campaign_id);
        if (!campaignReq) throw new Error("Campaign not found for submission.");

        // Add a small delay between API calls to avoid rate limits
        if (clipIndex > 0) {
          await sleep(1000);
        }

        const clipUrl = s.clip_url.trim();
        const failPrefix =
          insertedSubmissions.length > 0
            ? `Clip ${clipIndex + 1} of ${submissions.length} failed after ${insertedSubmissions.length} clip(s) were already submitted. `
            : "";

        // Insert first: the pending row exists before any metrics are
        // fetched, so the assertion below is bound to it.
        const insertRow: SubmissionInsertRow = {
          ...s,
          clip_url: clipUrl,
          creator_id: user.id,
          submitted_views: 0,
          views: 0,
          earnings: 0,
          likes: 0,
          comments: 0,
          status: "pending" as const,
        };
        const { data: inserted, error: insertError } = await supabase
          .from("submissions")
          .insert(insertRow)
          .select("id")
          .single();
        if (insertError || !inserted) {
          // B-MED-01: map the raw Postgres duplicate error to a clean
          // message — the raw text leaks the constraint name
          // ("submissions_one_active_clip_per_creator") to the creator.
          const friendly = mapErrorToUserMessage(insertError ?? new Error("insert failed"));
          throw new Error(
            `${failPrefix}Could not save ${s.clip_url}: ${friendly} Please try again — do not resubmit the clips that already went through.`
          );
        }
        const submissionId = (inserted as { id: string }).id;
        insertedSubmissions.push({ id: submissionId });

        onStage?.("fetching_views", clipIndex, submissions.length, s.clip_url);
        const viewData = await fetchViewsForPlatform(clipUrl, s.platform, SUBMIT_FETCH_MAX_ATTEMPTS, 2000, submissionId, {
          onAttempt: (attempt, maxAttempts) =>
            onStage?.("fetching_views", clipIndex, submissions.length, `${s.clip_url} (attempt ${attempt}/${maxAttempts})`),
        });

        if (viewData.views <= 0) {
          const timeoutNote = viewData.fetchTimedOut
            ? "Checking the clip's views timed out — the platform was too slow to answer. "
            : "";
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}${timeoutNote}Could not fetch views for this clip. Your clip was saved as pending — please double-check the URL and reprocess it from My Submissions instead of submitting it again.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }
        if (!viewData.metricsAssertion) {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}Could not securely verify clip metrics for this clip. Your clip was saved as pending — please reprocess it from My Submissions.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        if (viewData.views < campaignReq.min_views) {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}This campaign requires at least ${campaignReq.min_views.toLocaleString()} views. Your clip currently has ${viewData.views.toLocaleString()} views. Your clip was saved as pending.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        if (viewData.author) {
          const normalizedAuthor = viewData.author.toLowerCase().replace(/^@/, '');
          const hasVerifiedAccount = verifiedAccounts.some(
            (a) =>
              a.platform === s.platform &&
              a.verified === true &&
              a.username.toLowerCase().replace(/^@/, '') === normalizedAuthor
          );

          if (!hasVerifiedAccount) {
            const platformName = s.platform.charAt(0).toUpperCase() + s.platform.slice(1);
            clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}The clip is from @${viewData.author}, but you haven't verified this account. Go to Social Accounts to add and verify @${viewData.author} on ${platformName}. Your clip was saved as pending.` });
            onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
            continue;
          }
        } else {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}Could not verify the clip author. Please ensure the video is public and reprocess the saved pending clip from My Submissions.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        const missingCaption = getMissingCaptionRequirements(viewData.description, campaignReq.required_hashtags);
        if (missingCaption.length) {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}Missing caption: ${missingCaption.join(", ")}. Your clip was saved as pending.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        if (campaignReq.required_links?.length && (s.platform === "tiktok" || s.platform === "instagram")) {
          const linkedAccount = verifiedAccounts.find(
            (account) => account.platform === s.platform && account.verified === true &&
              account.username.toLowerCase().replace(/^@/, "") === viewData.author?.toLowerCase().replace(/^@/, ""),
          );
          if (!linkedAccount) {
            clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}Verify the account that posted this clip before submitting.` });
            onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
            continue;
          }

          const cacheKey = `${s.platform}:${linkedAccount.username.toLowerCase()}`;
          let profile = profileCache.get(cacheKey);
          if (!profile) {
            const { data, error } = await supabase.functions.invoke("fetch-social-profile", {
              body: { platform: s.platform, username: linkedAccount.username },
            });
            if (error || !data?.success) {
              // U-LOW-05: never surface the raw edge-function error to
              // the creator — map it like every other submit failure.
              clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}Could not check the account's profile link: ${mapErrorToUserMessage(error ?? new Error(data?.error || "unknown error"))} Your clip was saved as pending.` });
              onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
              continue;
            }
            profile = {
              followersCount: typeof data.followers_count === "number" ? data.followers_count : null,
              bioLinks: Array.isArray(data.bio_links) ? data.bio_links.filter((link: unknown): link is string => typeof link === "string") : [],
            };
            profileCache.set(cacheKey, profile);
          }

          if (!isBioLinkRequirementSatisfied(s.platform, campaignReq.required_links, profile)) {
            clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${failPrefix}Missing bio link: add ${campaignReq.required_links.join(", ")} to your clickable profile link area. Your clip was saved as pending.` });
            onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
            continue;
          }
        }

        // Process this clip now, with the submission-bound assertion.
        // The duplicate-URL + assertion-hash checks in process-submission
        // stay as the backstop for unbound (legacy) assertions.
        // F-20: a processing failure records a per-clip outcome instead of
        // aborting the batch — the clip stays pending for reprocessing.
        // B-CRIT-01: the process call is bounded too, so a hung
        // process-submission cannot lock the form either.
        onStage?.("processing", clipIndex, submissions.length, s.clip_url);
        try {
          const { data: processed, error: processError } = await supabase.functions.invoke("process-submission", {
            body: {
              submission_id: submissionId,
              metrics_assertion: viewData.metricsAssertion,
            },
            timeout: SUBMIT_PROCESS_TIMEOUT_MS,
          });
          if (processError || !processed?.success) {
            throw processError || new Error(processed?.error || "Submission processing failed");
          }
          clipResults.push({ clip_url: s.clip_url, status: "submitted" });
        } catch (processError) {
          console.error("Failed to process submission:", processError);
          const timedOut = isTimeoutLikeError(processError);
          clipResults.push({
            clip_url: s.clip_url,
            status: "processing_failed",
            error: timedOut
              ? `${failPrefix}Processing timed out — your clip was saved as pending. Please reprocess it from My Submissions instead of submitting it again.`
              : `${failPrefix}Your clip was saved but could not be processed. Please reprocess it from My Submissions before submitting it again.`,
          });
        }
        onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
      }

      return { inserted: insertedSubmissions, results: [...clipFailures, ...clipResults] };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["campaign"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
    },
  });
}

// H-09: restricted to non-money fields only. Money fields (status,
// views, likes, comments, earnings, submitted_views) must NEVER be
// written from the browser — status/earnings move only through the
// accounting Edge Functions (calculate-earnings, reject-submission,
// delete-submission, refresh-views, process-submission).
// H-12: reprocess a zeroed pending row (views=0, earnings=0) instead of
// forcing the creator to re-insert the clip (which duplicates it — see
// H-04). Re-fetches fresh metrics to get a new signed assertion, then
// runs process-submission again for the SAME row. process-submission
// itself re-checks campaign status/budget and rejects already-processed
// rows, so this is safe to offer on any stalled pending row.
export function useReprocessSubmission() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      submission_id: string;
      clip_url: string;
      platform: "tiktok" | "instagram" | "youtube";
      /** B-CRIT-01: live stage updates so the Reprocess button can show
          what is happening instead of a frozen "Reprocessing...". */
      onStage?: (stage: SubmitStage) => void;
    }) => {
      // B-CRIT-01: bounded exactly like the submit path — the QA run
      // showed Reprocess hanging 30+ seconds with no change, because
      // this fetch had no timeout either. A timeout throws a clear
      // error (the pending row is untouched) instead of hanging.
      params.onStage?.("fetching_views");
      const viewData = await fetchViewsForPlatform(params.clip_url.trim(), params.platform, SUBMIT_FETCH_MAX_ATTEMPTS, 2000, params.submission_id);
      if (viewData.views <= 0) {
        if (viewData.fetchTimedOut) {
          throw new Error("Checking the clip's views timed out — the platform was too slow to answer. Your clip is still saved as pending; please try again.");
        }
        throw new Error("Could not fetch views for this clip. Please double-check the URL is still public and try again.");
      }
      if (!viewData.metricsAssertion) {
        throw new Error("Could not securely verify clip metrics. Please retry.");
      }
      // B-10: the insert-first flow can leave a pending row for a clip
      // that is below the campaign's min_views (the check runs after the
      // insert). Reprocessing must enforce min_views too, or the retry
      // path would process a clip the first submit rightly refused.
      const { data: submissionRow } = await supabase
        .from("submissions")
        .select("campaign_id")
        .eq("id", params.submission_id)
        .maybeSingle();
      if (submissionRow?.campaign_id) {
        const { data: campaignRow } = await supabase
          .from("campaigns")
          .select("min_views")
          .eq("id", submissionRow.campaign_id)
          .maybeSingle();
        const minViews = Number((campaignRow as { min_views?: number | null } | null)?.min_views ?? 0);
        if (viewData.views < minViews) {
          throw new Error(
            `This campaign requires at least ${minViews.toLocaleString()} views. Your clip currently has ${viewData.views.toLocaleString()} views.`
          );
        }
      }
      params.onStage?.("processing");
      const { data, error } = await supabase.functions.invoke("process-submission", {
        body: {
          submission_id: params.submission_id,
          metrics_assertion: viewData.metricsAssertion,
        },
        timeout: SUBMIT_PROCESS_TIMEOUT_MS,
      });
      if (error) {
        if (isTimeoutLikeError(error)) {
          throw new Error("Processing timed out — your clip is still saved as pending. Please try reprocessing again.");
        }
        throw error;
      }
      if (data?.success === false) throw new Error(data?.error || "Submission processing failed");
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["campaign"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
    },
  });
}

export function useDeleteSubmission() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      // Reverse earnings/budget server-side, then delete
      const { data, error } = await supabase.functions.invoke("delete-submission", {
        body: { submission_id: id },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["campaign"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["campaign-analytics"] });
    },
  });
}
