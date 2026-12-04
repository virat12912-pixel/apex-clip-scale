/**
 * RateCard — a campaign card as a 2×2 rate card, the Clipping.net
 * pattern: Pays / To qualify / Live bounties / Runs until, plus the
 * budget bar Amplify already had and an explicit "Cap reached" state
 * when the budget is gone.
 */
import { DollarSign, Eye, Trophy, Clock, Flame, Lock } from "lucide-react";
import { formatMoneyShort, formatViews, ratePer100k, daysLeft } from "@/lib/payMath";
import { deriveBounties, isCapReached } from "@/lib/bounties";
import type { Campaign } from "@/hooks/useCampaigns";

interface RateCardProps {
  campaign: Campaign;
  onOpen: (campaign: Campaign) => void;
}

export function RateCard({ campaign, onOpen }: RateCardProps) {
  const capReached = isCapReached(campaign);
  const bounties = deriveBounties(campaign);
  const liveSlots = bounties.reduce((sum, b) => sum + (b.status === "live" ? b.slotsOpen : 0), 0);
  const spentPct = Math.min(100, (Number(campaign.spent_budget) / Math.max(1, Number(campaign.total_budget))) * 100);
  const left = daysLeft(campaign.end_date);
  const per100k = ratePer100k(campaign.rate_value, campaign.rate_unit);

  return (
    <button
      onClick={() => onOpen(campaign)}
      className="group block w-full rounded-2xl border border-steel bg-matte p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:border-platinum/40 effect-metal-frame hover:shadow-[0_8px_40px_hsl(0_0%_0%/0.5),0_0_20px_hsl(0_0%_100%/0.06)]"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold leading-tight group-hover:text-primary transition-colors line-clamp-1">
            {campaign.name}
          </h3>
          {campaign.niche && (
            <span className="mt-1.5 inline-block rounded-md bg-secondary/50 px-2 py-0.5 text-xs capitalize text-muted-foreground">
              {campaign.niche}
            </span>
          )}
        </div>
        {capReached ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-red-500/10 border border-red-500/20 px-2.5 py-1 text-[11px] font-semibold text-red-400">
            <Lock className="h-3 w-3" />
            Cap reached
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Live
          </span>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-secondary/30 border border-border/20 p-3">
          <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
            <DollarSign className="h-3 w-3" /> Pays
          </div>
          <div className="font-display text-base font-bold text-primary">
            {formatMoneyShort(per100k)}
            <span className="text-xs font-medium text-muted-foreground"> / 100K</span>
          </div>
        </div>
        <div className="rounded-xl bg-secondary/30 border border-border/20 p-3">
          <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
            <Eye className="h-3 w-3" /> To qualify
          </div>
          <div className="font-display text-base font-bold">{formatViews(Number(campaign.min_views))} views</div>
        </div>
        <div className="rounded-xl bg-secondary/30 border border-border/20 p-3">
          <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
            <Trophy className="h-3 w-3" /> Est. slots
          </div>
          <div className="font-display text-base font-bold">
            {capReached ? 0 : liveSlots}
            <span className="text-xs font-medium text-muted-foreground"> open</span>
          </div>
        </div>
        <div className="rounded-xl bg-secondary/30 border border-border/20 p-3">
          <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
            <Clock className="h-3 w-3" /> Runs until
          </div>
          <div className="font-display text-base font-bold">
            {left === null ? "No end date" : left === 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex justify-between text-xs text-muted-foreground/60">
          <span className="font-semibold text-foreground/80">${Number(campaign.spent_budget).toLocaleString()} spent</span>
          <span>${Number(campaign.total_budget).toLocaleString()} budget</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-secondary/50">
          <div
            className={`h-full rounded-full transition-all duration-700 ${capReached ? "bg-red-500/70" : "bg-gradient-primary"}`}
            style={{ width: `${spentPct}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground/50">
          <span>
            {campaign.max_earnings_per_post
              ? `Max $${campaign.max_earnings_per_post} per post`
              : "No per-post cap"}
          </span>
          {spentPct >= 90 && !capReached && (
            <span className="flex items-center gap-1 font-semibold text-amber-400">
              <Flame className="h-3 w-3" /> Almost full
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
