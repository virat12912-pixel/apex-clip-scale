import { useRef } from "react";
import { useCampaigns } from "@/hooks/useCampaigns";
import { supabaseConfigured } from "@/integrations/supabase/client";
import { DEMO_CAMPAIGNS } from "@/lib/demoMarket";
import { MarketNav } from "@/components/market/MarketNav";
import { RatesTicker } from "@/components/market/RatesTicker";
import { MarketBoard } from "@/components/market/MarketBoard";
import { HowPayWorks } from "@/components/market/HowPayWorks";
import { useEntrance, useMarketMotion, useScrollReveal } from "@/lib/motion";

/**
 * v4 home — the site IS the market. No landing page, no hero, no stats
 * band, no testimonials, no FAQ. Thin rates ticker, then the live market
 * board, then one compact how-pay-works strip. Signed out, the public
 * market runs on labelled demo campaigns; signed in with a live backend
 * it shows the real campaigns.
 */
const Index = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  useMarketMotion(true);
  useEntrance(rootRef);

  const { data: liveCampaigns, isLoading } = useCampaigns({ status: "active" });
  const hasLive = supabaseConfigured && !!liveCampaigns && liveCampaigns.length > 0;
  const campaigns = hasLive ? liveCampaigns : DEMO_CAMPAIGNS;
  const marketReady = !isLoading || !supabaseConfigured;
  useScrollReveal(rootRef, [marketReady, campaigns.length]);

  return (
    <div ref={rootRef} className="min-h-screen bg-background text-foreground">
      <MarketNav />
      <RatesTicker campaigns={campaigns} isDemo={!hasLive} />
      <main>
        <MarketBoard campaigns={campaigns} isDemo={!hasLive} isLoading={isLoading && supabaseConfigured} />
        <HowPayWorks />
      </main>
    </div>
  );
};

export default Index;
