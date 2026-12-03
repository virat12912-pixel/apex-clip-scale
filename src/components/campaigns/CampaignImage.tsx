import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { resolveCampaignImageUrl } from "@/lib/campaignImage";

/**
 * Campaign banner / thumbnail with a graceful fallback (B-LOW-01).
 * A stored image URL that 404s/400s (e.g. Eclipse's, which still points
 * at the old project's bucket where the object no longer exists) renders
 * a gradient placeholder with the campaign initial instead of a broken
 * grey block. `className` sizes the outer box; the image fills it.
 */
export function CampaignImage({
  imageUrl,
  name,
  className = "",
  imgClassName = "w-full h-full object-cover",
}: {
  imageUrl: string | null | undefined;
  name: string;
  className?: string;
  imgClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveCampaignImageUrl(imageUrl);

  if (!resolved || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-primary/15 via-secondary/40 to-primary/5 ${className}`}
        role="img"
        aria-label={`${name} (no image available)`}
      >
        <span className="flex flex-col items-center gap-1 text-muted-foreground/50">
          <ImageIcon className="h-8 w-8" />
          <span className="text-xs font-display font-bold">{name.charAt(0).toUpperCase()}</span>
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={name}
      className={imgClassName}
      onError={() => setFailed(true)}
    />
  );
}
