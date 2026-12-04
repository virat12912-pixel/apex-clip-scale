// H-1: view-refresh result classification, shared between the
// update-all-views edge function and the vitest suite (M-3).
// A genuine 0-view fetch and a missing platform key are NOT failures:
// a new clip legitimately has 0 views, and an unconfigured key means the
// platform was never attempted. Only real failures (transport/API errors
// and RPC failures) count toward errorCount, so one 0-view clip can no
// longer poison every cron run. Skipped rows are reported separately as
// warnings, and the run returns 200 when there are no real errors.

export type RefreshOutcome =
  | { kind: "success"; views: number; likes: number; comments: number }
  | { kind: "zero_views" }
  | { kind: "skipped"; reason: string }
  | { kind: "error"; reason: string };

export interface RefreshCounts {
  success: number;
  skipped: number;
  errors: number;
  warnings: string[];
}

/**
 * Classify one submission's fetch result. `result` is null when the
 * platform fetch was never attempted (missing API key) or returned nothing.
 */
export function classifyRefreshResult(
  submissionId: string,
  platform: string,
  apiKeyConfigured: boolean,
  result: { views: number; likes: number; comments: number } | null,
  rpcError: boolean,
): RefreshOutcome {
  if (!apiKeyConfigured) {
    return { kind: "skipped", reason: `No API key configured for ${platform}` };
  }
  if (!result) {
    return { kind: "error", reason: "Could not fetch views" };
  }
  if (result.views === 0) {
    // Genuine 0-view fetch: a successful fetch of a clip nobody has
    // watched yet. Not a failure — and no RPC refresh is needed (0 views
    // changes nothing), so it counts as success-with-0.
    return { kind: "zero_views" };
  }
  if (rpcError) {
    return { kind: "error", reason: "View refresh failed" };
  }
  return { kind: "success", views: result.views, likes: result.likes, comments: result.comments };
}

export function tallyRefreshOutcomes(
  outcomes: { submissionId: string; outcome: RefreshOutcome }[],
): RefreshCounts {
  const counts: RefreshCounts = { success: 0, skipped: 0, errors: 0, warnings: [] };
  for (const { submissionId, outcome } of outcomes) {
    if (outcome.kind === "success" || outcome.kind === "zero_views") {
      counts.success += 1;
      if (outcome.kind === "zero_views") {
        counts.warnings.push(`${submissionId}: 0 views (new clip, counted as success)`);
      }
    } else if (outcome.kind === "skipped") {
      counts.skipped += 1;
      counts.warnings.push(`${submissionId}: skipped — ${outcome.reason}`);
    } else {
      counts.errors += 1;
    }
  }
  return counts;
}

/** The run fails only when a real error occurred. */
export function refreshRunFailed(counts: RefreshCounts): boolean {
  return counts.errors > 0;
}
