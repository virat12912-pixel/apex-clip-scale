/**
 * Payment references for admin-marked payouts (A-ARCH-05).
 *
 * The server still requires a non-empty payment_reference to mark a
 * payout paid, but the admin no longer has to type one: every payout
 * has a deterministic auto reference derived from its own id and
 * request date. The admin can paste the real PayPal batch id /
 * transaction hash over it; clearing the box falls back to the auto
 * reference on submit, so a paid action never goes out empty.
 */

export interface PayoutReferenceSource {
  id: string;
  created_at: string;
}

function localDatePart(createdAt: string): string {
  const d = new Date(createdAt);
  const valid = !Number.isNaN(d.getTime()) ? d : new Date();
  const y = valid.getFullYear();
  const m = String(valid.getMonth() + 1).padStart(2, "0");
  const day = String(valid.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

/**
 * Deterministic auto reference for a payout: AMP-YYYYMMDD-XXXXXX,
 * where YYYYMMDD is the payout's request date (local date) and XXXXXX
 * is the first 6 characters of the payout id, uppercased. The same
 * payout always yields the same reference; different payouts differ
 * in the id suffix (and usually the date).
 */
export function autoPaymentReference(payout: PayoutReferenceSource): string {
  return `AMP-${localDatePart(payout.created_at)}-${payout.id.slice(0, 6).toUpperCase()}`;
}

/**
 * The reference actually submitted for a payout: what the admin typed
 * (trimmed), or the auto reference when the box is empty or cleared.
 * Never returns an empty string.
 */
export function effectivePaymentReference(
  typed: string | undefined | null,
  payout: PayoutReferenceSource,
): string {
  const value = (typed ?? "").trim();
  return value || autoPaymentReference(payout);
}
