/**
 * RateCard — a campaign card as a 2×2 rate card, the Clipping.net
 * pattern: Pays / To qualify / Live bounties / Runs until, plus the
 * budget bar Amplify already had and an explicit "Cap reached" state
 * when the budget is gone.
 *
 * v3 skin: glassy dark panel, hairline white border, white glow on
 * hover. The Pays cell is solid white with black text — the money is
 * the brightest thing on the card. Strictly monochrome.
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
      className="surface-gradient group block w-full rounded-xl p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:border-white/25 hover:shadow-[0_8px_40px_hsl(0_0%_0%/0.6),0_0_24px_hsl(0_0%_100%/0.07)]"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold leading-tight text-white transition-colors line-clamp-1">
            {campaign.name}
          </h3>
          {campaign.niche && (
            <span className="mt-1.5 inline-block rounded border border-white/10 bg-white/[0.06] px-2 py-0.5 text-xs capitalize text-white/50">
              {campaign.niche}
            </span>
          )}
        </div>
        {capReached ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-white/50">
            <Lock className="h-3 w-3" />
            Cap reached
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-black">
            <span className="h-1.5 w-1.5 rounded-full bg-black animate-pulse" />
            Live
          </span>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-white p-3">
          <div className="mb-1 flex items-center gap-1 whitespace-nowrap text-[10px] uppercase tracking-wider text-black/50">
            <DollarSign className="h-3 w-3" /> Pays
          </div>
          <div className="font-display text-base font-bold text-black">
            {formatMoneyShort(per100k)}
            <span className="text-xs font-medium text-black/50"> / 100K</span>
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
          <div className="mb-1 flex items-center gap-1 whitespace-nowrap text-[10px] uppercase tracking-wider text-white/40">
            <Eye className="h-3 w-3" /> To qualify
          </div>
          <div className="font-display text-base font-bold text-white">{formatViews(Number(campaign.min_views))} views</div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
          <div className="mb-1 flex items-center gap-1 whitespace-nowrap text-[10px] uppercase tracking-wider text-white/40">
            <Trophy className="h-3 w-3" /> Live bounties
          </div>
          <div className="font-display text-base font-bold text-white">
            {capReached ? 0 : liveSlots}
            <span className="text-xs font-medium text-white/40"> open</span>
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
          <div className="mb-1 flex items-center gap-1 whitespace-nowrap text-[10px] uppercase tracking-wider text-white/40">
            <Clock className="h-3 w-3" /> Runs until
          </div>
          <div className="font-display text-base font-bold text-white">
            {left === null ? "No end date" : left === 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex justify-between text-xs text-white/40">
          <span className="font-semibold text-white/80">${Number(campaign.spent_budget).toLocaleString()} spent</span>
          <span>${Number(campaign.total_budget).toLocaleString()} budget</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full transition-all duration-700"
            style={{
              width: `${spentPct}%`,
              background: capReached
                ? "rgba(255,255,255,0.25)"
                : "linear-gradient(90deg, rgba(255,255,255,0.5), #ffffff)",
            }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-white/40">
          <span>
            {campaign.max_earnings_per_post
              ? `Max $${campaign.max_earnings_per_post} per post`
              : "No per-post cap"}
          </span>
          {spentPct >= 90 && !capReached && (
            <span className="flex items-center gap-1 font-semibold text-white/80">
              <Flame className="h-3 w-3" /> Almost full
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
