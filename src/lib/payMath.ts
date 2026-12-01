/**
 * Pay maths for Amplify — one place for every rate conversion.
 *
 * A campaign pays `rate_value` dollars per `rate_unit` views
 * (rate_unit is 1000 by default). Every earnings figure in the new UI
 * comes from these helpers so the landing, the campaign cards, the
 * drawer and the earnings guide can never disagree with each other.
 */

export function earningsForViews(views: number, rateValue: number, rateUnit: number): number {
  if (!rateUnit || rateUnit <= 0) return 0;
  return (views / rateUnit) * rateValue;
}

export function ratePer100k(rateValue: number, rateUnit: number): number {
  return earningsForViews(100_000, rateValue, rateUnit);
}

export function ratePer1M(rateValue: number, rateUnit: number): number {
  return earningsForViews(1_000_000, rateValue, rateUnit);
}

/** Views a clip needs before it earns anything on this campaign. */
export function viewsToFirstDollar(rateValue: number, rateUnit: number, minViews: number): number {
  if (rateValue <= 0) return minViews;
  return Math.max(minViews, rateUnit);
}

export function formatViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}

export function formatMoneyShort(n: number): string {
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/** Days left until a campaign ends, from its end_date. Null when open ended. */
export function daysLeft(endDate: string | null | undefined): number | null {
  if (!endDate) return null;
  const ms = new Date(endDate).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}
