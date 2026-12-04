/**
 * VideoCardRow — the hero's arched row of clip cards, from the Reelmark
 * reference (bold headline over a curved row of playing video cards),
 * rebuilt for Amplify's titanium theme.
 *
 * Each card shows the campaign's real image. Tapping a card opens the
 * CampaignDrawer with the brief, the rate and the rules.
 *
 * The arch is real geometry, not a zigzag: one rAF loop drives the
 * scroll (time-based, like Reelmark's clock) and, every frame, bends
 * each card from its distance to the centre of the row — cards near the
 * edges grow taller, rise and lean outward, like the inside of a
 * cylinder. The row is draggable: grab it, fling it, it coasts with
 * momentum and the slow auto-scroll carries on. Pauses off-screen and
 * honours prefers-reduced-motion (static flat row).
 */
import { useEffect, useRef, useState } from "react";
import { Play, DollarSign, Pause, ChevronLeft, ChevronRight } from "lucide-react";
import { formatMoneyShort, ratePer1M } from "@/lib/payMath";
import type { DemoCampaign } from "@/lib/demo";

/** Real campaign images. Demo campaigns map to the closest board image;
 * live campaigns fall back by niche. */
const CAMPAIGN_IMAGES: Record<string, string> = {
  "demo-neon-rush": "/images/campaign-after-zero.jpg",
  "demo-midnight-drive": "/images/campaign-after-zero.jpg",
  "demo-pixel-quest": "/images/campaign-auto-culture.jpg",
  "demo-lumen-phone": "/images/campaign-auto-culture.jpg",
  "demo-iron-forge": "/images/campaign-stake-media.jpg",
  "demo-golden-hour": "/images/campaign-stake-media.jpg",
};

function imageForCampaign(campaign: DemoCampaign): string {
  if (CAMPAIGN_IMAGES[campaign.id]) return CAMPAIGN_IMAGES[campaign.id];
  if (campaign.niche === "gaming" || campaign.niche === "tech") {
    return "/images/campaign-auto-culture.jpg";
  }
  if (campaign.niche === "fitness" || campaign.niche === "food") {
    return "/images/campaign-stake-media.jpg";
  }
  return "/images/campaign-after-zero.jpg";
}

interface VideoCardRowProps {
  campaigns: DemoCampaign[];
  onOpen: (campaign: DemoCampaign) => void;
}

export function VideoCardRow({ campaigns, onOpen }: VideoCardRowProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const animRef = useRef({ offset: 0, velocity: 0, paused: false });
  const dragDistanceRef = useRef(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  // Duplicate the list so the scroll loops without a gap. The second
  // copy is hidden from assistive tech and removed from tab order.
  const row = [...campaigns, ...campaigns];

  useEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let last = performance.now();
    let dragging = false;
    let lastPointerX = 0;
    let lastMoveTime = 0;
    let visible = true;
    const BASE_SPEED = 48; // px per second, slow drift

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
      },
      { threshold: 0 },
    );
    io.observe(container);

    const applyArch = () => {
      const rect = container.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const halfSpan = rect.width / 2;
      const cards = track.children;
      for (let i = 0; i < cards.length; i++) {
        const el = cards[i] as HTMLElement;
        const r = el.getBoundingClientRect();
        const cardCx = r.left + r.width / 2;
        const d = Math.min(Math.abs(cardCx - cx) / halfSpan, 1.1);
        const dir = cardCx >= cx ? 1 : -1;
        const grow = 1 + 0.3 * Math.pow(d, 2.6); // edges up to ~30% taller
        const lift = -Math.pow(d, 2) * 14; // edge tops rise
        const tilt = dir * d * 4; // edges lean outward
        el.style.transform = `translateY(${lift.toFixed(1)}px) rotate(${tilt.toFixed(2)}deg) scale(${grow.toFixed(3)})`;
        el.style.transformOrigin = "50% 100%";
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (visible) {
        const anim = animRef.current;
        if (!dragging && !anim.paused) {
          anim.offset += (BASE_SPEED + anim.velocity) * dt;
          anim.velocity *= Math.exp(-2.5 * dt); // coast decays to ~8% after a second
        }
        const half = track.scrollWidth / 2;
        if (half > 0) anim.offset = ((anim.offset % half) + half) % half;
        track.style.transform = `translate3d(${-anim.offset}px, 0, 0)`;
        applyArch();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      dragDistanceRef.current = 0;
      lastPointerX = e.clientX;
      lastMoveTime = performance.now();
      animRef.current.velocity = 0;
      container.setPointerCapture(e.pointerId);
      container.style.cursor = "grabbing";
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const now = performance.now();
      const dx = e.clientX - lastPointerX;
      const dt = Math.max((now - lastMoveTime) / 1000, 0.008);
      dragDistanceRef.current += Math.abs(dx);
      animRef.current.offset -= dx;
      animRef.current.velocity = (-dx / dt) * 0.55; // fling velocity, eased so it never flies off
      lastPointerX = e.clientX;
      lastMoveTime = now;
    };
    const onPointerUp = () => {
      dragging = false;
      container.style.cursor = "grab";
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerUp);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerUp);
    };
  }, []);

  const togglePaused = () => {
    const next = !paused;
    animRef.current.paused = next;
    setPaused(next);
  };

  const step = (direction: 1 | -1) => {
    // One card width (178px) + gap (16px) on desktop; 148px + 16px on mobile.
    const cardWidth = window.innerWidth >= 640 ? 194 : 164;
    animRef.current.offset += direction * cardWidth;
    animRef.current.velocity = 0;
    const track = trackRef.current;
    if (track) {
      const half = track.scrollWidth / 2;
      if (half > 0) animRef.current.offset = ((animRef.current.offset % half) + half) % half;
      track.style.transform = `translate3d(${-animRef.current.offset}px, 0, 0)`;
    }
  };

  const handleCardClick = (campaign: DemoCampaign) => {
    // A drag is not a tap: ignore clicks that end a drag.
    if (dragDistanceRef.current > 8) return;
    onOpen(campaign);
  };

  return (
    <div>
      <div
        ref={containerRef}
        className="relative mt-10 sm:mt-12 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)] cursor-grab touch-pan-y select-none"
        role="region"
        aria-label="Campaign clips, drag to browse"
      >
        <div ref={trackRef} className="flex gap-4 w-max px-2 py-3 will-change-transform">
          {row.map((campaign, i) => {
            const isDuplicate = i >= campaigns.length;
            return (
              <button
                key={`${campaign.id}-${i}`}
                type="button"
                onClick={() => handleCardClick(campaign)}
                aria-hidden={isDuplicate || undefined}
                tabIndex={isDuplicate ? -1 : 0}
                aria-label={`${campaign.name}, ${formatMoneyShort(ratePer1M(campaign.rate_value, campaign.rate_unit))} per 1 million views. View the brief, rate and rules.`}
                className="relative w-[148px] sm:w-[178px] h-[232px] sm:h-[292px] shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-secondary/40 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platinum"
              >
                <img
                  src={imageForCampaign(campaign)}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                  loading="lazy"
                  draggable={false}
                />
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 via-black/40 to-transparent">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/90">
                    <DollarSign className="h-3 w-3 text-platinum" />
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
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-center gap-2">
        {!reducedMotion && (
          <button
            type="button"
            onClick={togglePaused}
            aria-pressed={paused}
            aria-label={paused ? "Resume campaign row" : "Pause campaign row"}
            className="flex h-11 min-w-11 items-center gap-2 rounded-full border border-border bg-gunmetal px-4 text-xs font-semibold text-platinum transition-colors hover:border-platinum/50 hover:text-off-white"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {paused ? "Play" : "Pause"}
          </button>
        )}
        <button
          type="button"
          onClick={() => step(-1)}
          aria-label="Show previous campaigns"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-gunmetal text-platinum transition-colors hover:border-platinum/50 hover:text-off-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => step(1)}
          aria-label="Show next campaigns"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-gunmetal text-platinum transition-colors hover:border-platinum/50 hover:text-off-white"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
