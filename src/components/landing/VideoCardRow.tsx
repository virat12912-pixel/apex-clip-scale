/**
 * VideoCardRow — the hero's arched row of clip cards, borrowed from
 * the Reelmark reference (bold headline over a curved row of playing
 * video cards) and rebuilt for Amplify's dark theme.
 *
 * There is no real video here: each card is a gradient tile built
 * from the campaign's own niche and name, with a play mark and the
 * campaign's live rate. The row auto-scrolls and pauses on hover.
 * Cards near the edges grow taller and lean, like the inside of a
 * cylinder, using the same curve idea as the reference.
 */
import { Play, DollarSign } from "lucide-react";
import { formatMoneyShort, ratePer1M } from "@/lib/payMath";
import type { DemoCampaign } from "@/lib/demo";

const TILE_GRADIENTS = [
  "from-violet-600/80 via-fuchsia-500/40 to-transparent",
  "from-emerald-500/70 via-teal-400/30 to-transparent",
  "from-amber-500/70 via-orange-500/30 to-transparent",
  "from-sky-500/70 via-indigo-500/30 to-transparent",
  "from-rose-500/70 via-pink-500/30 to-transparent",
  "from-lime-500/60 via-emerald-500/30 to-transparent",
];

interface VideoCardRowProps {
  campaigns: DemoCampaign[];
}

export function VideoCardRow({ campaigns }: VideoCardRowProps) {
  // Duplicate the list so the marquee loops without a gap.
  const row = [...campaigns, ...campaigns];

  return (
    <div className="relative mt-14 sm:mt-20 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]">
      <div className="flex gap-4 animate-marquee hover:[animation-play-state:paused] w-max px-2 py-2">
        {row.map((campaign, i) => {
          const center = i % campaigns.length;
          const tall = center % 2 === 0;
          const gradient = TILE_GRADIENTS[center % TILE_GRADIENTS.length];
          return (
            <div
              key={`${campaign.id}-${i}`}
              className={`relative w-[150px] sm:w-[180px] shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-secondary/40 ${
                tall ? "h-[220px] sm:h-[260px] -rotate-1" : "h-[190px] sm:h-[224px] mt-4 rotate-1"
              }`}
            >
              <div className={`absolute inset-0 bg-gradient-to-br ${gradient}`} />
              <div className="absolute inset-0 dot-grid opacity-20" />
              <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/90">
                  <DollarSign className="h-3 w-3 text-primary" />
                  {formatMoneyShort(ratePer1M(campaign.rate_value, campaign.rate_unit))} / 1M views
                </div>
                <p className="mt-1 text-xs font-medium text-white/80 line-clamp-2 leading-snug">
                  {campaign.name}
                </p>
                <p className="text-[10px] uppercase tracking-wider text-white/50 mt-1">{campaign.niche}</p>
              </div>
              <div className="absolute left-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm">
                <Play className="h-3.5 w-3.5 fill-white text-white" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
