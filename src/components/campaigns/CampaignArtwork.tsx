/**
 * CampaignArtwork — the visual top of a campaign card.
 *
 * Real campaigns carry an image_url; when one exists it is the focus,
 * shown full-bleed on a metallic light field. Campaigns without artwork
 * get an honest metal placeholder (initial + niche), never a stock or
 * borrowed image pretending to be the campaign.
 */
import { Clapperboard } from "lucide-react";
import type { Campaign } from "@/hooks/useCampaigns";

interface CampaignArtworkProps {
  campaign: Campaign;
  /** Aspect ratio of the artwork frame. */
  aspect?: string;
  className?: string;
}

export function CampaignArtwork({ campaign, aspect = "aspect-[16/10]", className = "" }: CampaignArtworkProps) {
  if (campaign.image_url) {
    return (
      <div className={`bg-glow-campaign bg-metal-field relative overflow-hidden ${aspect} ${className}`}>
        <img
          src={campaign.image_url}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 to-transparent" />
      </div>
    );
  }

  const initial = (campaign.name || "?").trim().charAt(0).toUpperCase();
  return (
    <div
      className={`bg-glow-campaign bg-metal-field relative flex flex-col items-center justify-center overflow-hidden ${aspect} ${className}`}
      aria-hidden="true"
    >
      <span className="font-display text-5xl font-bold leading-none text-metal-silver/40">{initial}</span>
      <span className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-ink-muted">
        <Clapperboard className="h-3.5 w-3.5" />
        {campaign.niche || "Campaign"}
      </span>
    </div>
  );
}
