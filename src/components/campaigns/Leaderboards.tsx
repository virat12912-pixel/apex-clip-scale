/**
 * Leaderboards — Trending and Highest paying, ranked from the live
 * campaign list. Trending ranks by money already moving (approved
 * spend), highest paying by rate per 100K views. Both are computed
 * from the same campaign data as the cards, so they can never
 * disagree with the grid below them.
 *
 * v3 skin: glassy dark panels, rank numbers in gradient white,
 * the #1 row lit white. Strictly monochrome.
 */
import { TrendingUp, DollarSign } from "lucide-react";
import { formatViews, ratePer100k } from "@/lib/payMath";
import type { Campaign } from "@/hooks/useCampaigns";

interface LeaderboardsProps {
  campaigns: Campaign[];
  onOpen: (campaign: Campaign) => void;
  /** Single-column stack for the right rail. */
  stacked?: boolean;
}

function rankStyle(rank: number): string {
  if (rank === 1) return "text-white";
  if (rank === 2) return "text-white/70";
  if (rank === 3) return "text-white/50";
  return "text-white/30";
}

export function Leaderboards({ campaigns, onOpen, stacked }: LeaderboardsProps) {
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
    <div className="surface-gradient rounded-xl p-5">
      <div className="mb-4 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.08]">
          <Icon className="h-4 w-4 text-white" />
        </span>
        <h3 className="font-display text-base font-bold text-white">{title}</h3>
      </div>
      <div className="space-y-1">
        {rows.map((campaign, i) => (
          <button
            key={campaign.id}
            onClick={() => onOpen(campaign)}
            className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.06] ${
              i === 0 ? "bg-white/[0.05]" : ""
            }`}
          >
            <span className={`w-6 shrink-0 text-center font-display text-xl font-bold ${rankStyle(i + 1)}`}>
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-white">{campaign.name}</span>
              <span className="text-xs text-white/40">{formatViews(Number(campaign.spent_budget))} already paid out</span>
            </span>
            <span className="shrink-0 text-sm font-bold text-white">{value(campaign)}</span>
          </button>
        ))}
        {rows.length === 0 && <p className="py-4 text-center text-sm text-white/40">Nothing here yet.</p>}
      </div>
    </div>
  );

  return (
    <div className={`grid gap-4 ${stacked ? "" : "mb-8 md:grid-cols-2"}`}>
      <Board
        title="Trending this week"
        icon={TrendingUp}
        rows={trending}
        value={(c) => `$${Number(c.spent_budget).toLocaleString()} paid`}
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
