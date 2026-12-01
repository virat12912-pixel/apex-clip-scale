/**
 * Home — campaign-first. The discover feed IS the page: no
 * marketing hero, no stat cards, no old section order. A compact
 * feed header, then the live campaign list with leaderboards in a
 * right rail. How it works, verification, the demo dashboard, FAQ
 * and the call to action sit below the feed.
 */
import { ArrowRight, Calculator, Megaphone } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "@/components/landing/Navbar";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import { TrustPipeline } from "@/components/landing/TrustPipeline";
import { DemoDashboard } from "@/components/landing/DemoDashboard";
import FAQSection from "@/components/landing/FAQSection";
import FinalCTASection from "@/components/landing/FinalCTASection";
import Footer from "@/components/landing/Footer";
import { DiscoverFeed } from "@/components/campaigns/DiscoverFeed";
import { useCampaigns, type Campaign } from "@/hooks/useCampaigns";
import { useAuth } from "@/hooks/useAuth";
import { DEMO_CAMPAIGNS, DEMO_MODE } from "@/lib/demo";

const Index = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Signed-in users see the live list. Signed-out visitors see the
  // labelled example campaigns — the feed is public, the data is not.
  const { data: liveCampaigns, isLoading, isError, refetch } = useCampaigns({
    status: "active",
    enabled: !!user && !DEMO_MODE,
  });

  const showingExamples = DEMO_MODE || !user;
  const sourceCampaigns: Campaign[] = DEMO_MODE
    ? DEMO_CAMPAIGNS
    : user
      ? (liveCampaigns ?? [])
      : DEMO_CAMPAIGNS;
  const activeCount = sourceCampaigns.filter((c) => c.status === "active").length;

  const railExtra = (
    <>
      <div className="surface-gradient rounded-xl p-5">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.08]">
            <Calculator className="h-4 w-4 text-white" />
          </span>
          <h3 className="font-display text-base font-bold text-white">How pay works</h3>
        </div>
        <p className="text-sm leading-relaxed text-white/60">
          $45 per 100K views. $450 per 1M. A clip with 200K views earns $90. Minimums and
          caps are printed on every campaign card.
        </p>
        <Link to="/earnings" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-white hover:underline">
          Full guide <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.08]">
            <Megaphone className="h-4 w-4 text-white" />
          </span>
          <h3 className="font-display text-base font-bold text-white">For brands</h3>
        </div>
        <p className="text-sm leading-relaxed text-white/60">
          Launch a campaign in minutes. No minimum budget, no sales call. You only pay for
          verified views.
        </p>
        <button
          onClick={() => navigate("/brand-application")}
          className="mt-4 w-full rounded-full border border-white/20 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white hover:text-black"
        >
          Launch a campaign
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-16">
        {/* Demo figures — labelled, never presented as earned */}
        <div className="border-b border-white/10 bg-white/[0.03]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5 text-xs text-white/50 sm:px-6">
            <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">
              Demo figures
            </span>
            <span>
              <span className="font-semibold text-white">2.4M+</span> views delivered
            </span>
            <span>
              <span className="font-semibold text-white">500+</span> active creators
            </span>
            <span>
              <span className="font-semibold text-white">98%</span> payout rate
            </span>
          </div>
        </div>

        {/* Feed header — compact, left-aligned, not a hero */}
        <div id="feed" className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 sm:pt-14">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                Live now — {activeCount} campaigns open
              </p>
              <h1 className="text-gradient mt-3 font-display text-5xl font-bold leading-[0.95] tracking-tight sm:text-6xl">
                Live campaigns
              </h1>
              <p className="mt-3 max-w-xl text-base text-white/60">
                Pick one. Post your clip. Earn per verified view. No application, no
                following required.
              </p>
            </div>
          </div>

          <div className="mt-8">
            <DiscoverFeed
              campaigns={sourceCampaigns}
              isLoading={isLoading}
              isError={isError}
              onRetry={() => void refetch()}
              demoBanner={showingExamples}
              rail
              railExtra={railExtra}
            />
          </div>
        </div>

        <HowItWorksSection />
        <TrustPipeline />

        {/* Demo dashboard — always labelled demo, figures made up */}
        <section className="px-4 py-20 sm:py-24">
          <div className="mx-auto max-w-5xl">
            <div className="mb-10 text-center">
              <span className="mb-4 block text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
                The platform
              </span>
              <h2 className="text-gradient mb-4 text-3xl font-bold sm:text-4xl md:text-5xl">
                Your command center
              </h2>
              <p className="mx-auto max-w-xl text-sm text-white/60 sm:text-base">
                Brands watch verified views and spend as it happens. Clippers watch the same
                numbers turn into money. Try it below. The figures are made up, the dashboard
                is real.
              </p>
            </div>
            <DemoDashboard />
          </div>
        </section>

        <FAQSection />
        <FinalCTASection />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
