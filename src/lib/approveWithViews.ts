/**
 * Auto-refresh views on approve (Ramon, 2026-12-04).
 *
 * Approving a clip with no verified views used to be hard-blocked with a
 * red toast ("No views available — Please refresh views first before
 * approving"), forcing the admin through a separate 60–90s manual Refresh
 * Views step first. Approve now fetches the views itself:
 *
 *   1. If the clip already has verified views (> 0), approve directly —
 *      no refresh, same as before.
 *   2. Otherwise call the same `refresh-views` edge function the manual
 *      Refresh button uses (same fetch ladder, same monotonicity and
 *      rate-limit behaviour), then approve with the refreshed views.
 *   3. If the refresh fails, the approval NEVER runs — the clip stays
 *      pending with 0 views and the caller gets a clear error. Approving
 *      with 0 views (or stale/zero earnings) is impossible by construction:
 *      `calculate-earnings` is only invoked with a positive view count
 *      obtained either from the row or from a successful refresh.
 *
 * 409 handling (per the refresh ladder): a 409 means "a newer refresh
 * already updated this clip" — views ARE available, so re-read the row
 * and approve with the stored views instead of failing. A 429 means the
 * per-creator fetch cap tripped — fail with a retry message, do not
 * approve.
 *
 * The min_views gate (F17) is untouched: it lives server-side in
 * accounting_clip, so a below-threshold approval still earns $0 exactly
 * as before. Reject is untouched (no refresh, views stay 0, earnings $0).
 * The manual Refresh Views button is untouched.
 */
import { supabase } from "@/integrations/supabase/client";
import { extractEdgeFunctionError } from "./edgeFunctionError";
import { REFRESH_VIEWS_TIMEOUT_MS } from "./timeouts";

export type ApproveStage = "fetching_views" | "approving";

export interface ApproveWithViewsResult {
  /** Earnings credited by the approval (0 when below the F17 min_views gate). */
  earnings: number;
  /** The verified view count the approval was made with. Always > 0. */
  verifiedViews: number;
  /** True when a refresh ran before the approval (known views were 0). */
  refreshed: boolean;
  /** The views actually paid for, derived from the capped dollars
      (counted = capped earnings / RPM). Only differs from verifiedViews
      when a dollar cap bound (earning cap / per-video max); otherwise
      it equals verifiedViews. */
  countedViews: number;
}

export interface ApproveWithViewsDeps {
  /** Runs the refresh-views ladder for one submission. */
  refreshViews?: (submissionId: string) => Promise<{
    data: unknown;
    error: unknown;
    status?: number;
  }>;
  /** Re-reads the stored view count (used after a 409 stale-refresh). */
  readStoredViews?: (submissionId: string) => Promise<number>;
  /** Runs the money write (calculate-earnings / accounting_clip approve). */
  approve?: (submissionId: string, verifiedViews: number) => Promise<{
    data: unknown;
    error: unknown;
  }>;
  onStage?: (stage: ApproveStage) => void;
}

const TIMEOUT_LIKE = /abort|timeout|timed out/i;

/** A 409 from refresh-views means a newer refresh already landed. */
export function isStaleRefreshResult(status: number | undefined, message: string): boolean {
  return status === 409 || /newer refresh already updated/i.test(message);
}

/** Verified views out of a successful refresh-views response, or null. */
export function refreshedViewsFrom(data: unknown): number | null {
  const views = Number(
    (data as { verified_views?: unknown } | null)?.verified_views ?? NaN,
  );
  return Number.isFinite(views) && views > 0 ? views : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "";
}

async function defaultRefreshViews(submissionId: string) {
  const { data, error, response } = await supabase.functions.invoke(
    "refresh-views",
    {
      body: { submission_id: submissionId },
      timeout: REFRESH_VIEWS_TIMEOUT_MS,
    },
  );
  return {
    data,
    error,
    status:
      typeof response?.status === "number" ? response.status : undefined,
  };
}

async function defaultReadStoredViews(submissionId: string): Promise<number> {
  const { data, error } = await supabase
    .from("submissions")
    .select("views")
    .eq("id", submissionId)
    .maybeSingle();
  if (error || !data) return 0;
  return Number((data as { views?: unknown }).views) || 0;
}

async function defaultApprove(submissionId: string, verifiedViews: number) {
  return supabase.functions.invoke("calculate-earnings", {
    body: { submission_id: submissionId, verified_views: verifiedViews },
  });
}

export async function approveWithViews(
  submissionId: string,
  knownViews: number,
  deps: ApproveWithViewsDeps = {},
): Promise<ApproveWithViewsResult> {
  const refreshViews = deps.refreshViews ?? defaultRefreshViews;
  const readStoredViews = deps.readStoredViews ?? defaultReadStoredViews;
  const approve = deps.approve ?? defaultApprove;
  const onStage = deps.onStage ?? (() => {});

  let verifiedViews = Number(knownViews) || 0;
  let refreshed = false;

  if (verifiedViews <= 0) {
    // No verified views yet: fetch them first. Any failure below throws
    // BEFORE calculate-earnings is called, so the clip cannot be
    // approved with 0 views.
    onStage("fetching_views");
    const { data, error, status } = await refreshViews(submissionId);
    if (!error) {
      const fromData = (data as { error?: string } | null)?.error;
      if (fromData) {
        throw new Error(
          `Could not fetch current views: ${fromData} The clip was not approved. Please try again.`,
        );
      }
      const refreshedViews = refreshedViewsFrom(data);
      if (refreshedViews === null) {
        throw new Error(
          "Could not fetch current views for this clip. The clip was not approved. Please try again.",
        );
      }
      verifiedViews = refreshedViews;
      refreshed = true;
    } else {
      const message = await extractEdgeFunctionError(error, data);
      if (isStaleRefreshResult(status, message)) {
        // A newer refresh already updated the clip: its stored views are
        // available — approve with those, do not fail.
        const storedViews = await readStoredViews(submissionId);
        if (storedViews > 0) {
          verifiedViews = storedViews;
          refreshed = true;
        } else {
          throw new Error(
            "A newer views refresh already updated this clip, but no views were found. The clip was not approved. Please try again.",
          );
        }
      } else if (status === 429 || /rate limit/i.test(message)) {
        throw new Error(
          "View fetch is rate limited right now. The clip was not approved. Please try again shortly.",
        );
      } else if (
        TIMEOUT_LIKE.test(
          `${(error as { name?: string } | null)?.name ?? ""} ${errorMessage(error)} ${message}`,
        )
      ) {
        throw new Error(
          `The views fetch did not finish within ${Math.round(REFRESH_VIEWS_TIMEOUT_MS / 1000)}s. The clip was not approved. Please try again.`,
        );
      } else {
        throw new Error(
          `Could not fetch current views: ${message} The clip was not approved. Please try again.`,
        );
      }
    }
  }

  onStage("approving");
  const { data, error } = await approve(submissionId, verifiedViews);
  if (error || (data as { error?: string } | null)?.error) {
    const message = error
      ? await extractEdgeFunctionError(error, data)
      : (data as { error: string }).error;
    throw new Error(message);
  }
  return {
    earnings: Number((data as { earnings?: unknown } | null)?.earnings ?? 0),
    verifiedViews,
    countedViews: Number((data as { counted_views?: unknown } | null)?.counted_views ?? verifiedViews),
    refreshed,
  };
}
