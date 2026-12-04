import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { unverifiedAuthorMessage } from "@/lib/submitMessages";
import { getMissingCaptionRequirements, isBioLinkRequirementSatisfied, ProfileLinkData } from "@/lib/campaignRequirements";
import { dedupeById } from "@/lib/formatNumber";
import { useEffect } from "react";
import { SUBMIT_FETCH_ATTEMPT_TIMEOUT_MS, SUBMIT_FETCH_MAX_ATTEMPTS, SUBMIT_PROCESS_TIMEOUT_MS } from "@/lib/timeouts";
import {
  pageRange,
  resolvePage,
  toPageResult,
  type PageParams,
  type PageResult,
} from "@/lib/pagination";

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

      if (error) throw new Error(mapErrorToUserMessage(error));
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

      if (error) throw new Error(mapErrorToUserMessage(error));
      return data as Omit<Submission, 'admin_notes'>[];
    },
    enabled: !!campaignId,
  });
}

// Admin submissions list — paginated (I-DB-04). The old version
// fetched the whole table, which PostgREST silently caps at 1,000
// rows. `status` / `campaignId` filter server-side; the page shows
// "Showing X–Y of N" via PaginationControls.
export function useAllSubmissions(params?: PageParams & { status?: string; campaignId?: string }) {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const { page, pageSize } = resolvePage(params);
  const status = params?.status && params.status !== "all" ? params.status : undefined;
  const campaignId = params?.campaignId || undefined;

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
  
  return useQuery<PageResult<Submission>>({
    queryKey: ["submissions", "all", page, pageSize, status ?? "all", campaignId ?? "all"],
    queryFn: async () => {
      // Client-side role check before API call
      if (role !== "admin") {
        throw new Error("Unauthorized");
      }

      const { from, to } = pageRange(page, pageSize);
      let query = supabase
        .from("submissions")
        .select(`
          *,
          campaign:campaigns(name, rate_value, rate_unit, status, min_payout_views),
          creator_profile:profiles!submissions_creator_id_fkey(full_name, email)
        `, { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to);
      if (status) query = query.eq("status", status as Submission["status"]);
      if (campaignId) query = query.eq("campaign_id", campaignId);
      const { data, error, count } = await query;

      if (error) {
        logError("useAllSubmissions", error);
        throw new Error(mapErrorToUserMessage(error));
      }
      // B-ADMIN-06: guard against a genuinely duplicated row (same id
      // twice) reaching the admin list. Two rows with different ids are
      // two different submissions even when they share a campaign name.
      return toPageResult(dedupeById(data as Submission[]), count ?? 0, page, pageSize);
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
  /**
   * True when the fetch function answered 403 `not_owned`: the clip's
   * author is not one of the caller's verified accounts. The fetch is
   * never retried for this (the answer cannot change), and the caller
   * must reject the clip WITHOUT saving it — see the no-save rule in
   * useCreateSubmission.
   */
  ownershipFailed?: boolean;
  /** The clip's real author handle when the ownership check failed. */
  ownershipAuthor?: string | null;
}

/**
 * Read the JSON error body out of a failed edge-function invoke.
 * `supabase.functions.invoke` returns the raw `Response` for non-2xx
 * results; the body is unconsumed there, so it can be parsed once.
 * Returns null when there is no response or the body is not JSON
 * (timeouts, network errors, already-consumed 2xx bodies).
 */
export async function readFunctionErrorBody(
  response: unknown,
): Promise<{ error?: string; error_code?: string; author?: string } | null> {
  const res = response as { clone?: () => Response } | null | undefined;
  if (!res || typeof res.clone !== "function") return null;
  try {
    const body = (await res.clone().json()) as {
      error?: unknown;
      error_code?: unknown;
      author?: unknown;
    };
    if (!body || typeof body !== "object") return null;
    return {
      error: typeof body.error === "string" ? body.error : undefined,
      error_code: typeof body.error_code === "string" ? body.error_code : undefined,
      author: typeof body.author === "string" ? body.author : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * The ownership rejection carried by a fetch-*-views 403 (or a 200
 * `success:false` body): `error_code: "not_owned"` plus the clip's real
 * author handle. `data` is the already-parsed invoke payload (used for
 * the 200 path); `response` is the raw invoke response (used for the
 * 403 path). Returns null when the failure is anything else.
 */
export async function readNotOwned(
  data: unknown,
  response: unknown,
): Promise<{ author: string | null } | null> {
  const fromBody = (body: unknown): { author: string | null } | null => {
    const b = body as { error_code?: unknown; author?: unknown } | null;
    if (!b || typeof b !== "object" || b.error_code !== "not_owned") return null;
    return { author: typeof b.author === "string" ? b.author : null };
  };
  return fromBody(data) ?? (await readFunctionErrorBody(response).then(fromBody));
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

      const { data, error, response } = await supabase.functions.invoke(functionName, {
        body: {
          video_url: clipUrl,
          ...(submissionId ? { submission_id: submissionId } : {}),
        },
        // B-CRIT-01: bound the wait — without this, one slow scraper
        // fetch held the whole submit form indefinitely.
        timeout: timeoutMs,
      });

      // Ownership 403 (`not_owned`, author in the body): the clip is
      // from an account the caller has not verified. Never retry — the
      // answer cannot change — and carry the author handle so the caller
      // can name the account instead of showing "could not fetch views".
      const notOwned = error
        ? await readNotOwned(null, response)
        : await readNotOwned(data, null);
      if (notOwned) {
        return {
          views: 0,
          likes: 0,
          comments: 0,
          description: null,
          author: notOwned.author,
          ownershipFailed: true,
          ownershipAuthor: notOwned.author,
        };
      }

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
        .select("id, status, total_budget, spent_budget, min_views, required_hashtags, required_links, rate_value, rate_unit, earning_cap")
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
        rate_value: number | null;
        rate_unit: number | null;
        earning_cap: number | null;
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
              rate_value: Number(row.rate_value ?? 0),
              rate_unit: Number(row.rate_unit ?? 0),
              earning_cap: row.earning_cap == null ? null : Number(row.earning_cap),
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

      // EARNING CAP (client fast-fail): a creator who has reached the
      // earning cap cannot submit more clips to that campaign. The DB
      // trigger is the server-side enforcement (it cannot be bypassed);
      // this check fails fast with a clear message before any fetch or
      // insert, so the creator never sees a spinner for a refused submit.
      const cappedCampaignIds = new Set<string>();
      for (const campaignId of campaignIds) {
        const cap = campaignMap.get(campaignId)?.earning_cap;
        if (cap == null) continue;
        const { data: creatorTotal } = await supabase.rpc("creator_campaign_earnings", {
          p_creator: user.id,
          p_campaign: campaignId,
        });
        if (Number(creatorTotal ?? 0) >= cap) cappedCampaignIds.add(campaignId);
      }

      // Pre-validate platforms
      for (const s of submissions) {
        if (s.platform !== "tiktok" && s.platform !== "instagram" && s.platform !== "youtube") {
          throw new Error("Auto-validation currently supports TikTok, Instagram, and YouTube only.");
        }
        if (!campaignMap.get(s.campaign_id)) throw new Error("Campaign not found for submission.");
      }

      // NO-SAVE (validate-before-insert, Ramon 2026-12-04): the fetch
      // runs FIRST and every validation check below runs BEFORE the
      // insert. A clip that fails validation (unverified author, missing
      // caption / bio link, below min_views, wrong platform) is rejected
      // with its specific message and NO submission row is created — it
      // never appears in My Submissions and a re-submit re-runs the same
      // validation and returns the same message, instead of tripping the
      // duplicate check on a wrongly saved row. Only two outcomes insert
      // a row: the clip passes all validation (insert, then process), or
      // the views fetch itself failed / the author could not be resolved
      // (insert a zeroed pending row so the clip can be retried in place
      // via useReprocessSubmission — it is never re-inserted).
      // H-04 note: the assertion is minted by the pre-insert fetch, so
      // it is NOT bound to a submission id — it is bound to the canonical
      // clip key (FRAUD-1) and stays single-use via process-submission's
      // canonical-clip dedup + persisted assertion-hash check, which
      // reject any replay of the same video or assertion. That was the
      // old fetch-first flow's protection, and it is what the insert-first
      // flow's binding hardened; the no-save rule needs fetch-first, so
      // the dedup + hash backstop is the binding that carries it now.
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

        // EARNING CAP: this creator has already reached the cap in this
        // campaign — no more submits. Fail fast with the cap message and
        // create NO row (the DB trigger enforces this server-side too).
        if (cappedCampaignIds.has(s.campaign_id)) {
          clipFailures.push({
            clip_url: s.clip_url,
            status: "failed",
            error: `You have reached the earning cap of $${Number(campaignReq.earning_cap).toFixed(2)} for this campaign. You cannot submit more clips to it.`,
          });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        // Add a small delay between API calls to avoid rate limits
        if (clipIndex > 0) {
          await sleep(1000);
        }

        const clipUrl = s.clip_url.trim();
        // Batch-failure prefix — used ONLY on the insert-error path
        // below ("Could not save..."), the one case where the batch
        // genuinely could not save this clip after earlier ones were
        // saved. Validation / fetch / process failures show only their
        // own reason: prefixing them reads as if the whole batch failed.
        const failPrefix =
          insertedSubmissions.length > 0
            ? `Clip ${clipIndex + 1} of ${submissions.length} failed after ${insertedSubmissions.length} clip(s) were already submitted. `
            : "";

        // NO-SAVE: the insert lives in this helper and is only called
        // AFTER validation passes — or when the fetch itself failed, so
        // the clip can be reprocessed later. A validation failure below
        // returns before any insert happens, so no row is ever created
        // for it.
        const insertPendingRow = async (): Promise<string> => {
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
          return submissionId;
        };

        // Fetch FIRST (no submission id — the assertion is bound to the
        // canonical clip key, not to a row that does not exist yet).
        onStage?.("fetching_views", clipIndex, submissions.length, s.clip_url);
        const viewData = await fetchViewsForPlatform(clipUrl, s.platform, SUBMIT_FETCH_MAX_ATTEMPTS, 2000, undefined, {
          onAttempt: (attempt, maxAttempts) =>
            onStage?.("fetching_views", clipIndex, submissions.length, `${s.clip_url} (attempt ${attempt}/${maxAttempts})`),
        });

        // Ownership failure: the clip is from an account the creator has
        // not verified. Reject with the exact message naming the author —
        // and create NO row (a re-submit after verifying re-runs the
        // same check and then passes it).
        if (viewData.ownershipFailed) {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${unverifiedAuthorMessage(viewData.ownershipAuthor ?? viewData.author ?? null)}` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        if (viewData.views <= 0) {
          // The fetch itself failed, so validation could not run: save
          // the clip as pending so it can be reprocessed later.
          await insertPendingRow();
          const timeoutNote = viewData.fetchTimedOut
            ? "Checking the clip's views timed out — the platform was too slow to answer. "
            : "";
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${timeoutNote}Could not fetch views for this clip. Your clip was saved as pending — please double-check the URL and reprocess it from My Submissions instead of submitting it again.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }
        if (!viewData.metricsAssertion) {
          // The fetch answered but no signed assertion was minted, so the
          // clip cannot be processed — save it as pending for reprocess.
          await insertPendingRow();
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `Could not securely verify clip metrics for this clip. Your clip was saved as pending — please reprocess it from My Submissions.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        // NO-SAVE: below min_views is a validation failure — the clip is
        // rejected with its specific message and no row is created, so
        // the creator can submit it again once it has more views.
        if (viewData.views < campaignReq.min_views) {
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `This campaign requires at least ${campaignReq.min_views.toLocaleString()} views. Your clip currently has ${viewData.views.toLocaleString()} views. Please submit it again once it has more views.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        // EARNING CAP — submit-time block: a single clip already worth
        // more than the whole campaign cap can never be submitted. The
        // clip's earnings are its current views times the campaign RPM.
        // Fail with the cap message and create NO row (process-submission
        // enforces this server-side too, deleting the row on a bypass).
        // Distinct from partial accept at review time, which only counts
        // a clip's headroom when the clip is UNDER the cap but would push
        // the creator's TOTAL over it.
        if (campaignReq.earning_cap != null && campaignReq.rate_unit > 0) {
          const clipEarnings = Math.round((viewData.views / campaignReq.rate_unit) * campaignReq.rate_value * 100) / 100;
          if (clipEarnings > campaignReq.earning_cap) {
            clipFailures.push({
              clip_url: s.clip_url,
              status: "failed",
              error: `This clip would earn more than the $${Number(campaignReq.earning_cap).toFixed(2)} earning cap for this campaign`,
            });
            onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
            continue;
          }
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
            // NO-SAVE: unverified author — the exact message naming the
            // clip's real author, and no row is created.
            clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${unverifiedAuthorMessage(viewData.author)}` });
            onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
            continue;
          }
        } else {
          // The fetch could not resolve an author, so ownership cannot be
          // checked — save the clip as pending for reprocess instead of
          // rejecting an author that might be verified.
          await insertPendingRow();
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `Could not verify the clip author. Please ensure the video is public. Your clip was saved as pending — reprocess it from My Submissions.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        const missingCaption = getMissingCaptionRequirements(viewData.description, campaignReq.required_hashtags);
        if (missingCaption.length) {
          // NO-SAVE: caption rule failure — no row is created, so a
          // re-submit after fixing the caption returns this same message
          // instead of tripping the duplicate check.
          clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `Missing caption: ${missingCaption.join(", ")}. Add it to the caption and submit the clip again.` });
          onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
          continue;
        }

        if (campaignReq.required_links?.length && (s.platform === "tiktok" || s.platform === "instagram")) {
          const linkedAccount = verifiedAccounts.find(
            (account) => account.platform === s.platform && account.verified === true &&
              account.username.toLowerCase().replace(/^@/, "") === viewData.author?.toLowerCase().replace(/^@/, ""),
          );
          if (!linkedAccount) {
            // NO-SAVE: no verified account matches the clip's author —
            // the same ownership rejection as the author check above.
            clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `${unverifiedAuthorMessage(viewData.author ?? null)}` });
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
              // The profile read itself failed, so the link rule could
              // not be checked: save the clip as pending for reprocess.
              await insertPendingRow();
              clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `Could not check the account's profile link: ${mapErrorToUserMessage(error ?? new Error(data?.error || "unknown error"))} Your clip was saved as pending.` });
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
            // NO-SAVE: bio-link rule failure — no row is created.
            clipFailures.push({ clip_url: s.clip_url, status: "failed", error: `Missing bio link: add ${campaignReq.required_links.join(", ")} to your clickable profile link area, then submit the clip again.` });
            onProgress?.(clipIndex + 1, submissions.length, s.clip_url);
            continue;
          }
        }

        // All validation passed — only now is the row created.
        const submissionId = await insertPendingRow();

        // Process this clip now, with the assertion minted by the
        // pre-insert fetch (bound to the canonical clip key; the
        // duplicate-URL + assertion-hash checks in process-submission are
        // the backstop that keeps it single-use).
        // F-20: a processing failure records a per-clip outcome instead of
        // aborting the batch — the clip stays pending for reprocessing.
        // B-CRIT-01: the process call is bounded too, so a hung
        // process-submission cannot lock the form either.
        onStage?.("processing", clipIndex, submissions.length, s.clip_url);
        // A process-submission rejection carries its specific reason in
        // the response body — surface that instead of the generic "could
        // not be processed" text: a 409 "already been processed" is a
        // duplicate submit, a 403 ownership rejection names the author,
        // and the rule rejections (caption / bio link / platform) carry
        // their own message.
        const processErrorText = (bodyError: string | null, timedOut: boolean): string => {
          if (timedOut) {
            return `Processing timed out — your clip was saved as pending. Please reprocess it from My Submissions instead of submitting it again.`;
          }
          if (bodyError) {
            if (/already been processed/i.test(bodyError)) return "This clip was already submitted.";
            if (/must belong to one of your verified accounts/i.test(bodyError)) {
              return unverifiedAuthorMessage(viewData.author ?? null);
            }
            const punctuated = bodyError.endsWith(".") ? bodyError : `${bodyError}.`;
            return `${punctuated} Your clip was saved as pending — reprocess it from My Submissions.`;
          }
          return `Your clip was saved but could not be processed. Please reprocess it from My Submissions before submitting it again.`;
        };
        try {
          const { data: processed, error: processError, response: processResponse } = await supabase.functions.invoke("process-submission", {
            body: {
              submission_id: submissionId,
              metrics_assertion: viewData.metricsAssertion,
            },
            timeout: SUBMIT_PROCESS_TIMEOUT_MS,
          });
          if (processError || !processed?.success) {
            const bodyError =
              (await readFunctionErrorBody(processResponse))?.error ??
              (typeof processed?.error === "string" ? processed.error : null);
            clipResults.push({
              clip_url: s.clip_url,
              status: "processing_failed",
              error: processErrorText(bodyError, isTimeoutLikeError(processError)),
            });
          } else {
            clipResults.push({ clip_url: s.clip_url, status: "submitted" });
          }
        } catch (processError) {
          console.error("Failed to process submission:", processError);
          clipResults.push({
            clip_url: s.clip_url,
            status: "processing_failed",
            error: processErrorText(null, isTimeoutLikeError(processError)),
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
      // Ownership failure on a stalled row (e.g. a clip saved before the
      // no-save rule, from an account the creator never verified): name
      // the author instead of the generic "could not fetch views" error.
      if (viewData.ownershipFailed) {
        throw new Error(unverifiedAuthorMessage(viewData.ownershipAuthor ?? viewData.author ?? null));
      }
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
      const { data, error, response } = await supabase.functions.invoke("process-submission", {
        body: {
          submission_id: params.submission_id,
          metrics_assertion: viewData.metricsAssertion,
        },
        timeout: SUBMIT_PROCESS_TIMEOUT_MS,
      });
      // A process-submission rejection carries its specific reason in the
      // response body — surface that (MySubmissions shows the thrown
      // message verbatim), instead of genericizing it through the mapper.
      const processBodyError =
        (await readFunctionErrorBody(response))?.error ??
        (typeof data?.error === "string" ? data.error : null);
      const mapProcessError = (bodyError: string | null): string | null => {
        if (!bodyError) return null;
        if (/already been processed/i.test(bodyError)) return "This clip was already submitted.";
        if (/must belong to one of your verified accounts/i.test(bodyError)) {
          return unverifiedAuthorMessage(viewData.author ?? null);
        }
        return bodyError;
      };
      if (error) {
        if (isTimeoutLikeError(error)) {
          throw new Error("Processing timed out — your clip is still saved as pending. Please try reprocessing again.");
        }
        // U-LOW-05: never surface the raw edge-function error to the
        // creator — map it like every other submit failure.
        throw new Error(mapProcessError(processBodyError) ?? mapErrorToUserMessage(error));
      }
      if (data?.success === false) throw new Error(mapProcessError(processBodyError) ?? mapErrorToUserMessage(new Error(data?.error || "Submission processing failed")));
      if (data?.error) throw new Error(mapProcessError(processBodyError) ?? mapErrorToUserMessage(new Error(data.error)));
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

      if (error) throw new Error(mapErrorToUserMessage(error));
      // U-LOW-05: never surface the raw edge-function error to the creator.
      if (data?.error) throw new Error(mapErrorToUserMessage(new Error(data.error)));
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
