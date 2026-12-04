import { useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ArrowRight } from "lucide-react";
import { useCampaigns } from "@/hooks/useCampaigns";
import { supabaseConfigured } from "@/integrations/supabase/client";
import { VideoCardRow } from "./VideoCardRow";
import { CampaignDrawer, type DrawerCampaign } from "@/components/campaigns/CampaignDrawer";
import { DEMO_CAMPAIGNS, DEMO_MODE } from "@/lib/demo";
import type { DemoCampaign } from "@/lib/demo";

const HeroSection = () => {
  const navigate = useNavigate();
  const heroRef = useRef<HTMLDivElement>(null);
  const [drawerCampaign, setDrawerCampaign] = useState<DrawerCampaign | null>(null);

  // Live campaigns for the card row. The landing page is public, so when
  // the query has nothing (signed out, or no backend in the preview),
  // demo campaigns fill the row — clearly labelled as examples.
  const { data: liveCampaigns } = useCampaigns({ status: "active", enabled: supabaseConfigured });
  const rowCampaigns: DemoCampaign[] =
    liveCampaigns && liveCampaigns.length > 0 ? (liveCampaigns as DemoCampaign[]) : DEMO_CAMPAIGNS;
  const showingDemoRow = !(liveCampaigns && liveCampaigns.length > 0);

  // Entrance: content is visible by default (no CSS opacity: 0 anywhere)
  // and the GSAP tween only ever ADDS motion on top of it.
  // - `fromTo` with `immediateRender: false` so a stalled rAF ticker can
  //   never strand an element at opacity 0 before the first tick.
  // - A 2.5s safety timeout reverts the context (restoring the visible
  //   DOM) if the ticker stalls mid-tween. Reduced-motion users get no
  //   tween at all, as before.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".hero-anim",
        { y: 28, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.9,
          ease: "power3.out",
          stagger: 0.12,
          clearProps: "all",
          immediateRender: false,
        },
      );
      gsap.fromTo(
        ".hero-row",
        { y: 60, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 1.1,
          delay: 0.45,
          ease: "power3.out",
          clearProps: "all",
          immediateRender: false,
        },
      );
    }, heroRef);
    const safety = window.setTimeout(() => ctx.revert(), 2500);
    return () => {
      window.clearTimeout(safety);
      ctx.revert();
    };
  }, []);

  return (
    <section ref={heroRef} className="bg-glow-hero section-pad relative overflow-hidden">
      {/* Animated light layer (hero only, per the foundation engine). */}
      <div aria-hidden="true" className="bg-glow-layer animate-glow-drift bg-glow-hero" />
      <div className="absolute inset-0 dot-grid opacity-20 pointer-events-none" aria-hidden="true" />

      <div className="container relative z-10 content-wide">
        <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
          <div>
            <p className="hero-anim type-eyebrow mb-5">Content Distribution Network</p>

            <h1 className="hero-anim type-hero mb-6">
              <span className="block">Turn</span>
              <span className="block">Content</span>
              <span className="block">Into</span>
              <span className="block text-gradient">Income</span>
            </h1>

            <p className="hero-anim mb-8 max-w-xl text-base text-platinum sm:text-lg">
              Clip. Post. Distribute. Earn. The infrastructure for modern creators.
            </p>

            <div className="hero-anim flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              {/* Featured action: the only chrome-flow surface in the hero.
                  (btn-shimmer is the same sweep idea — one sweep only.) */}
              <button onClick={() => navigate("/auth")} className="btn-primary chrome-flow w-full sm:w-auto">
                Start Clipping
                <ArrowRight className="h-4 w-4" />
              </button>
              <button onClick={() => navigate("/brand-application")} className="btn-secondary w-full sm:w-auto">
                For Brands
              </button>
            </div>

            <p className="hero-anim mt-5 text-sm text-muted-foreground">
              Free to join · No follower count needed
            </p>
          </div>

          <figure className="hero-anim effect-metal-frame relative overflow-hidden rounded-2xl">
            <img
              src="/images/hero-statue.jpg"
              alt="Classical statue in front of brutalist concrete architecture"
              className="aspect-[4/3] w-full object-cover lg:aspect-[4/5]"
            />
            <figcaption className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-4 pt-10">
              <span className="font-bebas text-2xl tracking-wide text-off-white">Amplify</span>
              <span className="ml-2 text-xs text-white/70">Black × Titanium</span>
            </figcaption>
          </figure>
        </div>
      </div>

      <div className="hero-row container relative z-10 content-wide">
        <VideoCardRow campaigns={rowCampaigns} onOpen={setDrawerCampaign} />
        <p className="mt-1 text-center text-xs text-muted-foreground">
          {showingDemoRow
            ? "Example campaigns — rates and caps shown the way live campaigns list them."
            : "Live campaigns paying right now."}{" "}
          Drag the row, or tap a card to see the brief, the rate and the rules.
          {DEMO_MODE && " Demo preview."}
        </p>
      </div>

      <CampaignDrawer campaign={drawerCampaign} onClose={() => setDrawerCampaign(null)} />
    </section>
  );
};

export default HeroSection;
