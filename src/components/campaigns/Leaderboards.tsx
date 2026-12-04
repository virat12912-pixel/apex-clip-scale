/**
 * Leaderboards — Trending and Highest paying, ranked from the live
 * campaign list. Trending ranks by money already moving (approved
 * spend), highest paying by rate per 100K views. Both are computed
 * from the same campaign data as the cards, so they can never
 * disagree with the grid below them.
 *
 * Ranks run the metal ramp: 1 Platinum, 2 Silver, 3 Titanium.
 */
import { TrendingUp, DollarSign } from "lucide-react";
import { formatViews, ratePer100k } from "@/lib/payMath";
import type { Campaign } from "@/hooks/useCampaigns";

interface LeaderboardsProps {
  campaigns: Campaign[];
  onOpen: (campaign: Campaign) => void;
}

function rankStyle(rank: number): string {
  if (rank === 1) return "text-platinum";
  if (rank === 2) return "text-silver";
  if (rank === 3) return "text-titanium";
  return "text-ink-muted";
}

export function Leaderboards({ campaigns, onOpen }: LeaderboardsProps) {
  const trending = [...campaigns]
    .filter((c) => c.status === "active")
    .sort((a, b) => Number(b.spent_budget) - Number(a.spent_budget))
    .slice(0, 5);
  const highestPaying = [...campaigns]
    .filter((c) => c.status === "active")
    .sort((a, b) => ratePer100k(b.rate_value, b.rate_unit) - ratePer100k(a.rate_value, a.rate_unit))
    .slice(0, 5);

  if (campaigns.length === 0) return null;

  const Board = ({
    title,
    icon: Icon,
    rows,
    value,
  }: {
    title: string;
    icon: typeof TrendingUp;
    rows: Campaign[];
    value: (c: Campaign) => string;
  }) => (
    <div className="data-panel">
      <div className="data-panel-header">
        <span className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-metal-silver" />
          <span className="data-panel-title font-display text-base font-bold uppercase tracking-wide">{title}</span>
        </span>
        <span className="type-micro">Top 5</span>
      </div>
      <div className="data-panel-body !py-2">
        {rows.map((campaign, i) => (
          <button
            key={campaign.id}
            onClick={() => onOpen(campaign)}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-raised/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platinum"
          >
            <span className={`w-6 shrink-0 text-center font-display text-lg font-bold ${rankStyle(i + 1)}`}>
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{campaign.name}</span>
              <span className="text-xs text-ink-muted">{formatViews(Number(campaign.spent_budget))} spent so far</span>
            </span>
            <span className="shrink-0 text-sm font-bold tabular-nums text-metal-white">{value(campaign)}</span>
          </button>
        ))}
        {rows.length === 0 && <p className="py-4 text-center text-sm text-ink-muted">Nothing here yet.</p>}
      </div>
    </div>
  );

  return (
    <div className="mb-8 grid gap-4 md:grid-cols-2">
      <Board
        title="Most active"
        icon={TrendingUp}
        rows={trending}
        value={(c) => `$${Number(c.spent_budget).toLocaleString()} spent`}
      />
      <Board
        title="Highest paying"
        icon={DollarSign}
        rows={highestPaying}
        value={(c) => `$${ratePer100k(c.rate_value, c.rate_unit).toFixed(0)} / 100K`}
      />
    </div>
  );
}
