/**
 * Shared compact number formatting (B-ADMIN-05).
 *
 * The old per-file `formatNumber` copies only knew K/M, so a view total
 * of ~1,000,011,400 rendered as the implausible "1000011.4M" — and the
 * admin chart's Y axis clipped it to "000.0M" in its 50px-wide gutter.
 * This helper adds B/T tiers and trims a trailing ".0", so every caller
 * formats large numbers the same way.
 */
export function formatCompactNumber(num: number): string {
  if (!Number.isFinite(num)) return "0";
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";
  const trim = (value: number, suffix: string) => {
    const text = value.toFixed(1);
    return `${sign}${text.endsWith(".0") ? text.slice(0, -2) : text}${suffix}`;
  };
  if (abs >= 1_000_000_000_000) return trim(abs / 1_000_000_000_000, "T");
  if (abs >= 1_000_000_000) return trim(abs / 1_000_000_000, "B");
  if (abs >= 1_000_000) return trim(abs / 1_000_000, "M");
  if (abs >= 1_000) return trim(abs / 1_000, "K");
  return String(num);
}

/**
 * Compact money for narrow stat strips (P1-3): "$12.3K" instead of
 * "$12,345.67", so an earnings figure fits a ~100px column on a phone.
 * Small amounts stay exact ("$600", "$0").
 */
export function formatCompactMoney(num: number): string {
  return `$${formatCompactNumber(num)}`;
}

/**
 * Deduplicate a list by `id`, keeping the first occurrence (B-ADMIN-06).
 * PostgREST many-to-one joins do not fan out, so a genuinely duplicated
 * row in a list is a defect worth guarding against at the hook level —
 * but two rows with different ids are two different records even when
 * they share a name, and must NOT be merged here.
 */
export function dedupeById<T extends { id: string }>(rows: T[] | null | undefined): T[] {
  if (!rows) return [];
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}
