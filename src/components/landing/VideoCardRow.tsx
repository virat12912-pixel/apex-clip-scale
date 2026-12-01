/**
 * VideoCardRow — the hero's arched row of clip cards, from the Reelmark
 * reference (bold headline over a curved row of playing video cards),
 * rebuilt for Amplify's dark theme.
 *
 * There is no real video here: each card is a gradient tile built from
 * the campaign's own niche and name, with a play mark and the campaign's
 * live rate.
 *
 * The arch is real geometry, not a zigzag: one rAF loop drives the
 * scroll (time-based, like Reelmark's clock) and, every frame, bends
 * each card from its distance to the centre of the row — cards near the
 * edges grow taller, rise and lean outward, like the inside of a
 * cylinder. The row is draggable: grab it, fling it, it coasts with
 * momentum and the slow auto-scroll carries on. Pauses off-screen and
 * honours prefers-reduced-motion (static flat row).
 */
import { useEffect, useRef } from "react";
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
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  // Duplicate the list so the scroll loops without a gap.
  const row = [...campaigns, ...campaigns];

  useEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let last = performance.now();
    let offset = 0;
    let velocity = 0; // extra px/s from a fling, decays to zero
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

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (visible) {
        if (!dragging) {
          offset += (BASE_SPEED + velocity) * dt;
          velocity *= Math.exp(-2.5 * dt); // coast decays to ~8% after a second
        }
        const half = track.scrollWidth / 2;
        if (half > 0) offset = ((offset % half) + half) % half;
        track.style.transform = `translate3d(${-offset}px, 0, 0)`;

        // Cylinder arch: bend each card from its distance to the row centre.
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
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastPointerX = e.clientX;
      lastMoveTime = performance.now();
      velocity = 0;
      container.setPointerCapture(e.pointerId);
      container.style.cursor = "grabbing";
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const now = performance.now();
      const dx = e.clientX - lastPointerX;
      const dt = Math.max((now - lastMoveTime) / 1000, 0.008);
      offset -= dx;
      velocity = (-dx / dt) * 0.55; // fling velocity, eased so it never flies off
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

  return (
    <div
      ref={containerRef}
      className="relative mt-10 sm:mt-12 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)] cursor-grab touch-pan-y select-none"
      role="region"
      aria-label="Campaign clips, drag to browse"
    >
      <div ref={trackRef} className="flex gap-4 w-max px-2 py-3 will-change-transform">
        {row.map((campaign, i) => {
          const center = i % campaigns.length;
          const gradient = TILE_GRADIENTS[center % TILE_GRADIENTS.length];
          return (
            <div
              key={`${campaign.id}-${i}`}
              className="relative w-[148px] sm:w-[178px] h-[232px] sm:h-[292px] shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-secondary/40"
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
