import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { RateCard } from "@/components/campaigns/RateCard";
import { DEMO_CAMPAIGNS } from "@/lib/demo";

/**
 * Campaign preview on the landing page. These are example campaigns:
 * the landing page is public and campaign data needs a signed-in
 * account, so the preview shows the same card a live campaign gets,
 * with example rates, and says so on screen.
 */
const CampaignsPreviewSection = () => {
  const navigate = useNavigate();

  return (
    <section className="py-20 px-4 relative bg-gradient-dark overflow-hidden">
      <div className="absolute top-0 right-0 w-[400px] h-[400px] rounded-full bg-primary/5 blur-[100px]" />

      <div className="container relative z-10">
        <div className="text-center mb-12">
          <span className="inline-block text-primary text-sm font-semibold tracking-wider uppercase mb-4">
            Campaigns
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold mb-4">
            Pick a campaign. Post a clip. Get paid.
          </h2>
          <p className="text-muted-foreground max-w-xl mx-auto">
            Every card shows the pay, the minimum views, the open bounties and the time left.
            No application, no follower count needed.
          </p>
          <p className="mt-3 text-xs text-muted-foreground/70">
            Example campaigns below. Sign in to see the live list.
          </p>
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5 max-w-6xl mx-auto mb-10">
          {DEMO_CAMPAIGNS.slice(0, 3).map((campaign) => (
            <RateCard key={campaign.id} campaign={campaign} onOpen={() => navigate("/campaigns")} />
          ))}
        </div>

        <div className="text-center">
          <Button size="lg" className="bg-gradient-primary hover:opacity-90 transition-opacity glow-primary" onClick={() => navigate("/campaigns")}>
            View all campaigns
            <ArrowRight className="ml-2 h-5 w-5" />
          </Button>
        </div>
      </div>
    </section>
  );
};

export default CampaignsPreviewSection;
