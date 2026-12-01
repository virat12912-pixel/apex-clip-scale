import type { Campaign } from "@/hooks/useCampaigns";

/**
 * Example market data. Shown on the public market whenever there is no
 * live backend data (signed out, backend unconfigured, or an empty
 * campaign list). Every figure here is EXAMPLE data — the UI labels it
 * DEMO on every surface that renders it. Never present these as real.
 */
export const DEMO_CAMPAIGNS: Campaign[] = [
  {
    id: "demo-dream-it",
    created_by: "demo",
    name: "DREAM IT — Clipping Challenge",
    description:
      "Clip the DREAM IT podcast moments — the wildest takes, the coldest lines, the clips that stop the scroll. Post on TikTok, Instagram or YouTube and get paid per verified 1K views.",
    requirements:
      "English only. No AI voiceovers. Original edits only — no reposts or duplicates. Follow the brief and keep the DREAM IT watermark visible.",
    platforms: ["tiktok", "instagram", "youtube"],
    niche: "podcast",
    rate_value: 4.5,
    rate_unit: 1000,
    min_views: 1000,
    min_payout_views: 10000,
    max_earnings_per_post: 120,
    total_budget: 5000,
    spent_budget: 2870,
    status: "active",
    image_url: null,
    duration_days: 30,
    end_date: new Date(Date.now() + 18 * 86400000).toISOString(),
    required_hashtags: ["#dreamit", "#amplify"],
    required_links: null,
    created_at: new Date(Date.now() - 12 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "demo-wrizz",
    created_by: "demo",
    name: "WRIZZ — Stream Highlights",
    description:
      "Wrizz live moments: the clutches, the rages, the impossible plays. Cut the best 15–60 seconds and post it. Verified views pay out at the end of the cycle.",
    requirements:
      "English only. Clip must be from a Wrizz stream in the last 30 days. No clickbait captions that misrepresent the clip.",
    platforms: ["tiktok", "youtube"],
    niche: "gaming",
    rate_value: 3.2,
    rate_unit: 1000,
    min_views: 2000,
    min_payout_views: 10000,
    max_earnings_per_post: 90,
    total_budget: 3500,
    spent_budget: 1140,
    status: "active",
    image_url: null,
    duration_days: 21,
    end_date: new Date(Date.now() + 9 * 86400000).toISOString(),
    required_hashtags: ["#wrizz"],
    required_links: null,
    created_at: new Date(Date.now() - 8 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "demo-boxabl",
    created_by: "demo",
    name: "BOXABL — The House That Folds",
    description:
      "Foldable houses, big reactions. Clip the house unfolding, the tours, the “wait, that’s a house?” moments. Comedy and wow-factor edits earn best.",
    requirements:
      "English only. Use official BOXABL footage or your own reaction. No misleading claims about price or availability.",
    platforms: ["tiktok", "instagram"],
    niche: "tech",
    rate_value: 6.0,
    rate_unit: 1000,
    min_views: 1000,
    min_payout_views: 5000,
    max_earnings_per_post: 200,
    total_budget: 8000,
    spent_budget: 5230,
    status: "active",
    image_url: null,
    duration_days: 45,
    end_date: new Date(Date.now() + 26 * 86400000).toISOString(),
    required_hashtags: ["#boxabl", "#foldablehouse"],
    required_links: null,
    created_at: new Date(Date.now() - 19 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "demo-at-the-bar",
    created_by: "demo",
    name: "AT THE BAR — Impossible This or That",
    description:
      "The bar game show where guests pick the impossible. Clip the funniest answers, the debates, the moments the room loses it.",
    requirements:
      "English only. Keep clips under 90 seconds. No AI voices. Credit the show in the caption.",
    platforms: ["tiktok", "instagram", "youtube"],
    niche: "entertainment",
    rate_value: 2.8,
    rate_unit: 1000,
    min_views: 1000,
    min_payout_views: 10000,
    max_earnings_per_post: 75,
    total_budget: 2500,
    spent_budget: 640,
    status: "active",
    image_url: null,
    duration_days: 30,
    end_date: new Date(Date.now() + 14 * 86400000).toISOString(),
    required_hashtags: ["#atthebar"],
    required_links: null,
    created_at: new Date(Date.now() - 5 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "demo-fitness",
    created_by: "demo",
    name: "PUMP — 30-Day Transformation",
    description:
      "Real transformation clips, real routines. Post the grind, the before/after, the one tip that actually works. No fake natty claims, no stolen footage.",
    requirements:
      "English only. Original footage of yourself or a licensed clip. No medical claims. Minimum 1,000 views to count.",
    platforms: ["tiktok", "instagram"],
    niche: "fitness",
    rate_value: 2.2,
    rate_unit: 1000,
    min_views: 1000,
    min_payout_views: 10000,
    max_earnings_per_post: 60,
    total_budget: 1800,
    spent_budget: 210,
    status: "active",
    image_url: null,
    duration_days: 30,
    end_date: new Date(Date.now() + 21 * 86400000).toISOString(),
    required_hashtags: ["#pump30"],
    required_links: null,
    created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export function formatCompact(n: number): string {
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${Number.isInteger(v) ? v : v.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const v = n / 1_000;
    return `${Number.isInteger(v) ? v : v.toFixed(1)}K`;
  }
  return `${n}`;
}

export function formatMoney(n: number): string {
  return `$${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** "$4.50 / 1K" — the market's core unit. */
export function formatRate(c: Pick<Campaign, "rate_value" | "rate_unit">): string {
  return `$${Number(c.rate_value).toFixed(2)} / ${formatCompact(c.rate_unit)}`;
}

/** Worked pay maths: what N views earns at this rate. */
export function payForViews(c: Pick<Campaign, "rate_value" | "rate_unit">, views: number): number {
  if (!c.rate_unit) return 0;
  return (views / c.rate_unit) * c.rate_value;
}

export function timeLeft(c: Campaign): string {
  if (!c.end_date) return "—";
  const ms = new Date(c.end_date).getTime() - Date.now();
  if (ms <= 0) return "Ended";
  const days = Math.floor(ms / 86400000);
  if (days >= 1) return `${days}d left`;
  const hours = Math.floor(ms / 3600000);
  if (hours >= 1) return `${hours}h left`;
  return `${Math.max(1, Math.floor(ms / 60000))}m left`;
}
