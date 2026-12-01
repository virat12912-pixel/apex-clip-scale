/**
 * Payout-destination validation (F-16) — the same validators Profile.tsx
 * uses for the saved payout method, reused in the Earnings payout dialog
 * so a typo is caught at request time, not when the admin tries to pay.
 * Pure functions, unit-tested in tests/payoutValidation.test.ts.
 */

const SOLANA_WALLET_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PAYPAL_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidSolanaAddress(address: string): boolean {
  return SOLANA_WALLET_REGEX.test(address.trim());
}

export function isValidPaypalEmail(email: string): boolean {
  return PAYPAL_EMAIL_REGEX.test(email.trim());
}

export type PayoutMethod = "paypal" | "usdc_solana" | string;

/** Returns an error message, or null when the destination is valid. */
export function validatePayoutDestination(
  destination: string,
  method: PayoutMethod,
): string | null {
  const value = (destination || "").trim();
  if (!value) return "Enter where we should send your payout.";
  if (method === "usdc_solana") {
    return isValidSolanaAddress(value)
      ? null
      : "Enter a valid Solana wallet address (32–44 Base58 characters).";
  }
  // Default (paypal): an email address.
  return isValidPaypalEmail(value) ? null : "Enter a valid PayPal email address.";
}
