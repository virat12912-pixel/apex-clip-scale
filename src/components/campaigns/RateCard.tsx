/**
 * RateCard — a campaign card as a 2×2 rate card, the Clipping.net
 * pattern: Pays / To qualify / Live bounties / Runs until, plus the
 * budget bar Amplify already had and an explicit "Cap reached" state
 * when the budget is gone.
 *
 * Artwork is optional and supplied by the caller (the browse page
 * passes <CampaignArtwork />; the landing preview renders its own
 * artwork banner above the card, so it passes nothing and the card
 * is unchanged there).
 */
import { DollarSign, Eye, Trophy, Clock, Flame, Lock } from "lucide-react";
import { formatMoneyShort, formatViews, ratePer100k, daysLeft } from "@/lib/payMath";
import { deriveBounties, isCapReached } from "@/lib/bounties";
import type { Campaign, CampaignStatus } from "@/hooks/useCampaigns";

/**
 * CampaignStatusBadge — the browse status badge, ported from the old
 * site's `getStatusColor` mapping with the one purple leak retinted:
 * the old site used `bg-purple-500/15 text-purple-400
 * border-purple-500/20` for "private"; titanium has no decorative
 * purple, so private (like completed) uses the neutral metal chip.
 * Active stays semantic green, paused semantic amber.
 */
export function CampaignStatusBadge({
  status,
  capReached,
}: {
  status: CampaignStatus;
  capReached: boolean;
}) {
  if (status === "paused") {
    return <span className="status status-warning shrink-0">Paused</span>;
  }
  if (status === "completed") {
    return <span className="status status-neutral shrink-0">Completed</span>;
  }
  if (status === "private") {
    return <span className="status status-neutral shrink-0">Private</span>;
  }
  if (capReached) {
    return (
      <span className="status status-error shrink-0">
        <Lock className="h-3 w-3" />
        Cap reached
      </span>
    );
  }
  return (
    <span className="status status-success shrink-0">
      <span className="status-dot animate-pulse" />
      Live
    </span>
  );
}

interface RateCardProps {
  campaign: Campaign;
  onOpen: (campaign: Campaign) => void;
  artwork?: React.ReactNode;
  footer?: React.ReactNode;
}

export function RateCard({ campaign, onOpen, artwork, footer }: RateCardProps) {
  const capReached = isCapReached(campaign);
  const bounties = deriveBounties(campaign);
  const liveSlots = bounties.reduce((sum, b) => sum + (b.status === "live" ? b.slotsOpen : 0), 0);
  const spentPct = Math.min(100, (Number(campaign.spent_budget) / Math.max(1, Number(campaign.total_budget))) * 100);
  const left = daysLeft(campaign.end_date);
  const per100k = ratePer100k(campaign.rate_value, campaign.rate_unit);

  return (
    <button
      onClick={() => onOpen(campaign)}
      className="campaign-card group block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platinum"
    >
      {artwork}

      <div className="campaign-card-body">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="line-clamp-1 font-display text-lg font-bold leading-tight group-hover:text-metal-white transition-colors">
              {campaign.name}
            </h3>
            {campaign.niche && (
              <span className="mt-1.5 inline-block rounded-md bg-raised px-2 py-0.5 text-xs capitalize text-ink-secondary">
                {campaign.niche}
              </span>
            )}
          </div>
          <CampaignStatusBadge status={campaign.status} capReached={capReached} />
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
            <div className="type-micro mb-1 flex items-center gap-1">
              <DollarSign className="h-3 w-3" /> Pays
            </div>
            <div className="font-display text-base font-bold text-metal-white">
              {formatMoneyShort(per100k)}
              <span className="text-xs font-medium text-ink-muted"> / 100K</span>
            </div>
          </div>
          <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
            <div className="type-micro mb-1 flex items-center gap-1">
              <Eye className="h-3 w-3" /> To qualify
            </div>
            <div className="font-display text-base font-bold">{formatViews(Number(campaign.min_views))} views</div>
          </div>
          <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
            <div className="type-micro mb-1 flex items-center gap-1">
              <Trophy className="h-3 w-3" /> Est. slots
            </div>
            <div className="font-display text-base font-bold">
              {capReached ? 0 : liveSlots}
              <span className="text-xs font-medium text-ink-muted"> open</span>
            </div>
          </div>
          <div className="rounded-xl border border-line-subtle bg-raised/60 p-3">
            <div className="type-micro mb-1 flex items-center gap-1">
              <Clock className="h-3 w-3" /> Runs until
            </div>
            <div className="font-display text-base font-bold">
              {left === null ? "No end date" : left === 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`}
            </div>
          </div>
        </div>

        <div>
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
          <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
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

        {footer}
      </div>
    </button>
  );
}
