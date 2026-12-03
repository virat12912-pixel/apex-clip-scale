import { ArrowRight, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";

/**
 * U-MED-05: this section used to be dead code (imported nowhere) and its
 * content was three invented campaigns ("StreamerX — $5,000 Gaming
 * Highlights") with fake budgets and deadlines. Publishing invented
 * listings as live opportunities would mislead visitors — the same
 * reason MetricsSection was de-faked (F-25). The section now carries
 * `id="campaigns"` so the footer's #campaigns anchor lands here, and
 * points at the real campaign browser instead of fake cards. Live
 * campaign data can't be fetched anonymously (anon campaign reads are
 * closed), so the real listings live behind sign-in at /campaigns.
 */
const CampaignsPreviewSection = () => {
  return (
    <section id="campaigns" className="py-20 px-4 relative bg-gradient-dark overflow-hidden">
      {/* Background accent */}
      <div className="absolute top-0 right-0 w-[400px] h-[400px] rounded-full bg-primary/5 blur-[100px]" />

      <div className="container relative z-10">
        <div className="text-center mb-12">
          <span className="inline-block text-primary text-sm font-semibold tracking-wider uppercase mb-4">
            Active Campaigns
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold mb-4">
            Browse <span className="text-gradient">Live Opportunities</span>
          </h2>
          <p className="text-muted-foreground max-w-xl mx-auto">
            Brands post paid clipping campaigns — pick one that matches your style and start earning per 1,000 views.
          </p>
        </div>

        <div className="max-w-2xl mx-auto mb-10 p-8 rounded-2xl bg-card border border-border text-center">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Megaphone className="h-6 w-6 text-primary" />
          </div>
          <h3 className="font-semibold text-lg mb-2">Live campaigns are inside the app</h3>
          <p className="text-sm text-muted-foreground mb-6">
            Sign in to browse active campaigns with real budgets, rates, and requirements — and submit your first clip.
          </p>
          <Button size="lg" className="bg-gradient-primary hover:opacity-90 transition-opacity glow-primary" asChild>
            <Link to="/campaigns">
              View All Campaigns
              <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
};

export default CampaignsPreviewSection;
