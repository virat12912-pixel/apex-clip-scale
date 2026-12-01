import { useNavigate } from "react-router-dom";
import { useEffect, useCallback, useRef, useState } from "react";
import gsap from "gsap";
import { useCampaigns } from "@/hooks/useCampaigns";
import { supabaseConfigured } from "@/integrations/supabase/client";
import { VideoCardRow } from "./VideoCardRow";
import { DEMO_CAMPAIGNS, DEMO_MODE } from "@/lib/demo";
import type { DemoCampaign } from "@/lib/demo";

const HeroSection = () => {
  const navigate = useNavigate();
  const heroRef = useRef<HTMLDivElement>(null);
  const [mousePos, setMousePos] = useState({ x: 50, y: 50 });

  // Live campaigns for the card row. The landing page is public, so when
  // the query has nothing (signed out, or no backend in the preview),
  // demo campaigns fill the row — clearly labelled as examples.
  const { data: liveCampaigns } = useCampaigns({ status: "active", enabled: supabaseConfigured });
  const rowCampaigns: DemoCampaign[] =
    liveCampaigns && liveCampaigns.length > 0 ? (liveCampaigns as DemoCampaign[]) : DEMO_CAMPAIGNS;
  const showingDemoRow = !(liveCampaigns && liveCampaigns.length > 0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.from(".hero-anim", {
        y: 28,
        opacity: 0,
        duration: 0.9,
        ease: "power3.out",
        stagger: 0.12,
        clearProps: "all",
      });
      gsap.from(".hero-row", {
        y: 60,
        opacity: 0,
        duration: 1.1,
        delay: 0.45,
        ease: "power3.out",
        clearProps: "all",
      });
    }, heroRef);
    return () => ctx.revert();
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!heroRef.current) return;
    const rect = heroRef.current.getBoundingClientRect();
    setMousePos({
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    });
  }, []);

  return (
    <section
      ref={heroRef}
      onMouseMove={handleMouseMove}
      className="relative flex flex-col items-center overflow-hidden px-4 pb-10 pt-24 sm:pt-28"
    >
      <div className="mesh-bg" />
      <div className="mesh-bg-extra" />
      <div className="absolute inset-0 dot-grid opacity-20 pointer-events-none" />
      <div
        className="absolute inset-0 pointer-events-none opacity-30 transition-opacity duration-500"
        style={{
          background: `radial-gradient(400px circle at ${mousePos.x}% ${mousePos.y}%, hsl(267 89% 59% / 0.1), transparent 60%)`,
        }}
      />
      {/* Glow rising behind the arch, so the row reads as a stage, not a strip */}
      <div className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[900px] max-w-full h-[340px] pointer-events-none bg-[radial-gradient(ellipse_at_bottom,hsl(267_89%_59%/0.22),transparent_65%)]" />

      <div className="container relative z-10 text-center max-w-5xl">
        <p className="hero-anim mb-5 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-4 py-1.5 text-xs font-semibold text-primary">
          Free to join · No follower count needed
        </p>

        <h1 className="hero-anim text-6xl sm:text-7xl lg:text-[84px] font-bold tracking-tight mb-5 leading-[1.02]">
          Turn Views Into
          <br />
          <span className="gradient-word inline-block">Revenue</span>
        </h1>

        <p className="hero-anim text-base sm:text-lg text-muted-foreground mb-8 max-w-xl mx-auto">
          Clip content people already love. Get paid for every verified view. Brands launch a
          campaign in minutes, no minimum budget, no sales call.
        </p>

        <div className="hero-anim flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            onClick={() => navigate("/auth")}
            className="btn-shimmer group w-full sm:w-auto px-10 py-4 rounded-full bg-gradient-to-r from-primary to-[hsl(280_90%_65%)] text-primary-foreground font-semibold text-sm tracking-wide transition-all duration-300 hover:scale-105 active:scale-[0.98] shadow-[0_0_30px_hsl(var(--primary)/0.4),_inset_0_1px_0_hsl(0_0%_100%/0.15)] hover:shadow-[0_0_50px_hsl(var(--primary)/0.6),_inset_0_1px_0_hsl(0_0%_100%/0.2)]"
          >
            Start Clipping
          </button>
          <button
            onClick={() => navigate("/brand-application")}
            className="group w-full sm:w-auto px-10 py-4 rounded-full bg-secondary/50 border border-primary/20 text-foreground font-semibold text-sm tracking-wide transition-all duration-300 hover:bg-secondary/80 hover:border-primary/50 hover:shadow-[0_0_25px_hsl(var(--primary)/0.15)] hover:scale-105 active:scale-[0.98] backdrop-blur-sm"
          >
            Launch a Campaign
          </button>
        </div>
      </div>

      <div className="hero-row container relative z-10 max-w-6xl">
        <VideoCardRow campaigns={rowCampaigns} />
        <p className="mt-1 text-center text-xs text-muted-foreground/60">
          {showingDemoRow
            ? "Example campaigns — rates and caps shown the way live campaigns list them. Drag the row."
            : "Live campaigns paying right now. Drag the row, tap a card to see the brief, the rate and the rules."}
          {DEMO_MODE && " Demo preview."}
        </p>
      </div>
    </section>
  );
};

export default HeroSection;
