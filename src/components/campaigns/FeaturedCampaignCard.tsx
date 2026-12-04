/**
 * FeaturedCampaignCard — the top campaign of the current browse list,
 * given a different emphasis from the ordinary cards: a wide two-column
 * layout, larger artwork on the metallic light field, a gradient
 * border, and the brief up front. Same data as RateCard, same drawer
 * on click — only the presentation differs.
 */
import { ArrowRight, DollarSign, Eye, Trophy, Clock, Flame, Sparkles } from "lucide-react";
import { formatMoneyShort, formatViews, ratePer100k, daysLeft } from "@/lib/payMath";
import { deriveBounties, isCapReached } from "@/lib/bounties";
import type { Campaign } from "@/hooks/useCampaigns";
import { CampaignArtwork } from "./CampaignArtwork";
import { CampaignStatusBadge } from "./RateCard";

interface FeaturedCampaignCardProps {
  campaign: Campaign;
  onOpen: (campaign: Campaign) => void;
}

export function FeaturedCampaignCard({ campaign, onOpen }: FeaturedCampaignCardProps) {
  const capReached = isCapReached(campaign);
  const bounties = deriveBounties(campaign);
  const liveSlots = bounties.reduce((sum, b) => sum + (b.status === "live" ? b.slotsOpen : 0), 0);
  const spentPct = Math.min(100, (Number(campaign.spent_budget) / Math.max(1, Number(campaign.total_budget))) * 100);
  const left = daysLeft(campaign.end_date);
  const per100k = ratePer100k(campaign.rate_value, campaign.rate_unit);

  return (
    <button
      onClick={() => onOpen(campaign)}
      className="campaign-card campaign-card--featured group mb-6 block w-full overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platinum"
    >
      <div className="grid md:grid-cols-2">
        {/* Artwork — the visual focus */}
        <CampaignArtwork campaign={campaign} aspect="aspect-[16/9] md:aspect-auto md:h-full md:min-h-[280px]" />

        {/* Body */}
        <div className="campaign-card-body flex flex-col">
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="type-eyebrow flex items-center gap-1.5 !mb-0">
              <Sparkles className="h-3.5 w-3.5 text-metal-silver" />
              Featured campaign
            </span>
            <CampaignStatusBadge status={campaign.status} capReached={capReached} />
          </div>

          <h3 className="type-intro-title !text-[1.75rem] sm:!text-3xl">{campaign.name}</h3>
          {campaign.niche && (
            <span className="mt-2 inline-block w-fit rounded-md bg-raised px-2 py-0.5 text-xs capitalize text-ink-secondary">
              {campaign.niche}
            </span>
          )}
          {campaign.description && (
            <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-ink-secondary">{campaign.description}</p>
          )}

          <div className="mb-4 mt-5 grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
              <div className="type-micro mb-1 flex items-center gap-1">
                <DollarSign className="h-3 w-3" /> Pays
              </div>
              <div className="font-display text-xl font-bold text-metal-white">
                {formatMoneyShort(per100k)}
                <span className="text-xs font-medium text-ink-muted"> / 100K</span>
              </div>
            </div>
            <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
              <div className="type-micro mb-1 flex items-center gap-1">
                <Eye className="h-3 w-3" /> To qualify
              </div>
              <div className="font-display text-xl font-bold">{formatViews(Number(campaign.min_views))} views</div>
            </div>
            <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
              <div className="type-micro mb-1 flex items-center gap-1">
                <Trophy className="h-3 w-3" /> Est. slots
              </div>
              <div className="font-display text-xl font-bold">
                {capReached ? 0 : liveSlots}
                <span className="text-xs font-medium text-ink-muted"> open</span>
              </div>
            </div>
            <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
              <div className="type-micro mb-1 flex items-center gap-1">
                <Clock className="h-3 w-3" /> Runs until
              </div>
              <div className="font-display text-xl font-bold">
                {left === null ? "No end date" : left === 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`}
              </div>
            </div>
          </div>

          <div className="mt-auto">
            <div className="mb-1.5 flex justify-between text-xs text-ink-muted">
              <span className="font-semibold text-ink">${Number(campaign.spent_budget).toLocaleString()} spent</span>
              <span className="tabular-nums">${Number(campaign.total_budget).toLocaleString()} budget</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-raised">
              <div
                className="h-full rounded-full bg-gradient-primary transition-all duration-700"
                style={{ width: `${spentPct}%` }}
              />
            </div>
            {/* A3 / I-DB-03: visible warning when a campaign has spent
                more than its budget. Legacy overspend is flagged, never
                silently absorbed. */}
            {Number(campaign.spent_budget) > Number(campaign.total_budget) && (
              <p className="mt-1.5 text-xs font-semibold text-destructive">
                Over budget (legacy): ${Number(campaign.spent_budget).toLocaleString()} spent against a ${Number(campaign.total_budget).toLocaleString()} budget
              </p>
            )}
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs text-ink-muted">
                {campaign.max_earnings_per_post
                  ? `Max $${campaign.max_earnings_per_post} per post`
                  : "No per-post cap"}
                {spentPct >= 90 && !capReached && (
                  <span className="ml-2 inline-flex items-center gap-1 font-semibold text-amber-400">
                    <Flame className="h-3 w-3" /> Almost full
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-metal-white">
                View brief
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
              </span>
            </div>
          </div>
        </div>
      </div>
    </button>
  );
}
