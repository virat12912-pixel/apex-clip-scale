/**
 * User-facing submit messages (ownership + batch summary).
 *
 * The ownership message is Ramon's exact spec (2026-12-04): it names the
 * account that actually posted the clip and tells the creator to verify
 * it in Social Accounts. The handle is the clip's real author, never the
 * creator's own name.
 */

/** Strip a leading @ and whitespace from a handle for display. */
export function displayHandle(author: string | null | undefined): string {
  return (author ?? "").trim().replace(/^@/, "");
}

/**
 * "This video is from @<username>. You haven't verified this account yet.
 * Please verify it in Social Accounts to submit it."
 * When the author handle is unknown (the fetch could not resolve it),
 * the same sentence without a handle is used — never a placeholder name.
 */
export function unverifiedAuthorMessage(author: string | null | undefined): string {
  const handle = displayHandle(author);
  if (handle) {
    return `This video is from @${handle}. You haven't verified this account yet. Please verify it in Social Accounts to submit it.`;
  }
  return "This video is from an account you haven't verified yet. Please verify it in Social Accounts to submit it.";
}

/**
 * Batch summary with correct agreement ("1 needs attention", not
 * "1 need attention"). The description is unchanged.
 */
export function formatSubmitSummary(
  okCount: number,
  failCount: number,
): { title: string; description: string } {
  const title =
    failCount === 0
      ? "Clips submitted!"
      : `${okCount} ${okCount === 1 ? "clip" : "clips"} submitted, ${failCount} ${failCount === 1 ? "needs" : "need"} attention`;
  return {
    title,
    description:
      failCount === 0
        ? `${okCount} ${okCount === 1 ? "clip" : "clips"} submitted successfully`
        : "See the per-clip status below — fix the failed clips and resubmit only those.",
  };
}
