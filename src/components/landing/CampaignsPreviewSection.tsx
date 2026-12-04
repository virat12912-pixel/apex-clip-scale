import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { RateCard } from "@/components/campaigns/RateCard";
import { CampaignDrawer, type DrawerCampaign } from "@/components/campaigns/CampaignDrawer";
import type { DemoCampaign } from "@/lib/demo";

/**
 * Campaign preview on the landing page. These are example campaigns:
 * the landing page is public and campaign data needs a signed-in
 * account, so the preview shows the same card a live campaign gets,
 * with example rates, and says so on screen.
 *
 * The three board campaigns — After Zero, Auto Culture, Stake Media —
 * carry the real campaign images. Tapping a card (or its image) opens
 * the CampaignDrawer with the brief, the rate and the rules.
 */
const PREVIEW_CAMPAIGNS: DemoCampaign[] = [
  {
    id: "preview-after-zero",
    created_by: "preview-brand",
    name: "After Zero — Series Clips",
    description:
      "Create short-form clips from After Zero. Focus on key moments, characters and story beats.",
    requirements:
      "English captions only. No reposts or duplicates. Keep the show title on screen for the first 3 seconds.",
    platforms: ["tiktok", "instagram"],
    niche: "series",
    rate_value: 12,
    rate_unit: 1000,
    min_views: 2000,
    min_payout_views: 10000,
    max_earnings_per_post: 120,
    earning_cap: null,
    total_budget: 10000,
    spent_budget: 4200,
    status: "active",
    image_url: "/images/campaign-after-zero.jpg",
    duration_days: 30,
    end_date: new Date(Date.now() + 12 * 86_400_000).toISOString(),
    required_hashtags: ["#afterzero", "#amplifypartner"],
    required_links: null,
    created_at: new Date(Date.now() - 18 * 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    creator_profile: { full_name: "After Zero", avatar_url: null },
  },
  {
    id: "preview-auto-culture",
    created_by: "preview-brand",
    name: "Auto Culture — Cars",
    description:
      "Auto Culture shorts: the cars, the builds and the culture around them. Cut the moment that makes people stop scrolling.",
    requirements:
      "Show real cars, no stock footage. English only. Tag the car in the caption.",
    platforms: ["tiktok", "youtube"],
    niche: "cars",
    rate_value: 8,
    rate_unit: 1000,
    min_views: 2000,
    min_payout_views: 10000,
    max_earnings_per_post: 80,
    earning_cap: null,
    total_budget: 8000,
    spent_budget: 3100,
    status: "active",
    image_url: "/images/campaign-auto-culture.jpg",
    duration_days: 30,
    end_date: new Date(Date.now() + 19 * 86_400_000).toISOString(),
    required_hashtags: ["#autoculture"],
    required_links: null,
    created_at: new Date(Date.now() - 17 * 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    creator_profile: { full_name: "Auto Culture", avatar_url: null },
  },
  {
    id: "preview-stake-media",
    created_by: "preview-brand",
    name: "Stake Media — Brand",
    description:
      "Stake Media brand clips: clean, confident cuts that put the brand in the story without making it an ad.",
    requirements:
      "Keep the brand name on screen once. No reposts or duplicates. English captions only.",
    platforms: ["tiktok", "instagram", "youtube"],
    niche: "brand",
    rate_value: 15,
    rate_unit: 1000,
    min_views: 5000,
    min_payout_views: 10000,
    max_earnings_per_post: 150,
    earning_cap: null,
    total_budget: 12000,
    spent_budget: 5600,
    status: "active",
    image_url: "/images/campaign-stake-media.jpg",
    duration_days: 21,
    end_date: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    required_hashtags: ["#stakemedia"],
    required_links: null,
    created_at: new Date(Date.now() - 11 * 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    creator_profile: { full_name: "Stake Media", avatar_url: null },
  },
];

const CampaignsPreviewSection = () => {
  const navigate = useNavigate();
  const [drawerCampaign, setDrawerCampaign] = useState<DrawerCampaign | null>(null);

  return (
    <section id="campaigns" className="bg-glow-campaign section-pad relative overflow-hidden">
      <div className="container relative z-10 content-wide">
        <div className="section-intro section-intro--center">
          <span className="section-intro-eyebrow block">Campaigns</span>
          <h2 className="section-intro-title">Pick a campaign. Post a clip. Get paid.</h2>
          <p className="section-intro-copy">
            Every card shows the pay, the minimum views, the open bounties and the time left.
            No application, no follower count needed.
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Example campaigns below. Sign in to see the live list.
          </p>
        </div>

        <div className="mb-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {PREVIEW_CAMPAIGNS.map((campaign) => (
            <div key={campaign.id}>
              <button
                type="button"
                onClick={() => setDrawerCampaign(campaign)}
                aria-label={`${campaign.name} — view the brief, rate and rules`}
                className="effect-metal-frame group block w-full overflow-hidden rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platinum"
              >
                <span className="relative block aspect-[16/10] w-full overflow-hidden">
                  <img
                    src={campaign.image_url ?? ""}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    loading="lazy"
                  />
                  <span className="status status-success absolute left-3 top-3">
                    <span className="status-dot" aria-hidden="true" />
                    Active
                  </span>
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 pt-10 text-left">
                    <span className="font-bebas text-3xl tracking-wide text-off-white">
                      {campaign.name.split(" — ")[0]}
                    </span>
                    <span className="ml-2 text-[11px] font-semibold uppercase tracking-wider text-white/70">
                      {campaign.niche} · ${campaign.rate_value} / 1K views
                    </span>
                  </span>
                </span>
              </button>
              <div className="mt-4">
                <RateCard campaign={campaign} onOpen={setDrawerCampaign} />
              </div>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Button size="lg" className="btn-primary" onClick={() => navigate("/campaigns")}>
            View all campaigns
            <ArrowRight className="ml-2 h-5 w-5" />
          </Button>
        </div>
      </div>

      <CampaignDrawer campaign={drawerCampaign} onClose={() => setDrawerCampaign(null)} />
    </section>
  );
};

export default CampaignsPreviewSection;
