/**
 * DiscoverFeed — the campaign-first feed, shared by the home page
 * and /campaigns. Search, category pills, filters, leaderboards,
 * the 2×2 rate-card grid and the campaign drawer. The parent owns
 * the data source (live query, or labelled example campaigns when
 * there is no signed-in account); this component owns the browsing.
 *
 * `rail` puts the leaderboards in a sticky right rail (home layout);
 * without it they sit above the grid (/campaigns layout).
 */
import { useState, type ReactNode } from "react";
import {
  Search, Filter, Gamepad2, Dumbbell, Laptop, Music, Utensils, Sparkles, AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Campaign } from "@/hooks/useCampaigns";
import { CampaignFiltersModal, type FilterValues } from "@/components/campaigns/CampaignFiltersModal";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
import { RateCard } from "@/components/campaigns/RateCard";
import { Leaderboards } from "@/components/campaigns/Leaderboards";
import { CampaignDrawer, type DrawerCampaign } from "@/components/campaigns/CampaignDrawer";
import { Skeleton } from "@/components/ui/skeleton";

const categories = [
  { id: "all", label: "All", icon: Sparkles },
  { id: "gaming", label: "Gaming", icon: Gamepad2 },
  { id: "fitness", label: "Fitness", icon: Dumbbell },
  { id: "tech", label: "Tech", icon: Laptop },
  { id: "music", label: "Music", icon: Music },
  { id: "food", label: "Food", icon: Utensils },
];

interface DiscoverFeedProps {
  campaigns: Campaign[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Shown when the list is labelled example data. */
  demoBanner?: boolean;
  /** Extra header content above the search, e.g. admin status tabs. */
  headerExtra?: ReactNode;
  /** Right-rail layout for the home page. */
  rail?: boolean;
  /** Extra cards under the leaderboards in the rail. */
  railExtra?: ReactNode;
}

export function DiscoverFeed({
  campaigns,
  isLoading,
  isError,
  onRetry,
  demoBanner,
  headerExtra,
  rail,
  railExtra,
}: DiscoverFeedProps) {
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [drawerCampaign, setDrawerCampaign] = useState<DrawerCampaign | null>(null);
  const [filters, setFilters] = useState<FilterValues>({
    platforms: [],
    minRate: 0,
    maxRate: 500,
    minViews: 0,
  });

  const filteredCampaigns = campaigns.filter((campaign) => {
    if (selectedCategory !== "all" && campaign.niche !== selectedCategory) return false;
    if (searchQuery && !campaign.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (filters.platforms.length > 0) {
      const hasMatchingPlatform = campaign.platforms?.some((p) => filters.platforms.includes(p));
      if (!hasMatchingPlatform) return false;
    }
    if (campaign.rate_value < filters.minRate || campaign.rate_value > filters.maxRate) return false;
    if (filters.minViews > 0 && campaign.min_views > filters.minViews) return false;
    return true;
  });

  const hasActiveFilters =
    filters.platforms.length > 0 || filters.minRate > 0 || filters.maxRate < 500 || filters.minViews > 0;

  const clearFilters = () => {
    setSearchQuery("");
    setFilters({ platforms: [], minRate: 0, maxRate: 500, minViews: 0 });
  };

  const openDrawer = (c: Campaign) => setDrawerCampaign(c as DrawerCampaign);

  const feedMain = (
    <>
      {/* Search and filters */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <Input
            placeholder="Search campaigns..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-12 rounded-xl border-white/10 bg-white/[0.04] pl-11 text-white placeholder:text-white/35 focus:border-white/40 focus:bg-white/[0.06]"
          />
        </div>
        <Button
          variant="outline"
          className={`h-12 gap-2 rounded-xl border-white/10 bg-transparent text-white/80 hover:bg-white hover:text-black ${
            hasActiveFilters ? "border-white bg-white text-black hover:bg-white/90" : ""
          }`}
          onClick={() => setShowFilters(true)}
        >
          <Filter className="h-4 w-4" />
          Filters
          {hasActiveFilters && (
            <span className="ml-1 rounded-full bg-black px-1.5 py-0.5 text-[10px] font-bold text-white">!</span>
          )}
        </Button>
      </div>

      {/* Category pills */}
      <div className="mb-8 flex gap-2 overflow-x-auto pb-2">
        {categories.map((category) => (
          <button
            key={category.id}
            onClick={() => setSelectedCategory(category.id)}
            className={`flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-medium transition-all duration-200 ${
              selectedCategory === category.id
                ? "bg-white text-black"
                : "border border-white/10 bg-white/[0.04] text-white/60 hover:border-white/25 hover:text-white"
            }`}
          >
            <category.icon className="h-4 w-4" />
            {category.label}
          </button>
        ))}
      </div>

      {/* Results count */}
      <div className="mb-4 text-sm text-white/40">
        {isLoading ? "Loading..." : `Showing ${filteredCampaigns.length} campaigns`}
      </div>

      {/* Campaign grid — 2×2 rate cards */}
      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array(6)
            .fill(0)
            .map((_, i) => (
              <Skeleton key={i} className="h-[360px] rounded-xl bg-white/[0.05]" />
            ))}
        </div>
      ) : isError ? (
        <ErrorState
          title="Couldn't load campaigns"
          message="The campaign list couldn't be loaded. Check your connection and try again."
          onRetry={onRetry}
        />
      ) : filteredCampaigns.length === 0 ? (
        <EmptyState
          icon={AlertCircle}
          title="No campaigns found"
          description={searchQuery || hasActiveFilters ? "Try adjusting your filters" : "Check back later for new campaigns"}
          variant="gradient"
          action={
            searchQuery || hasActiveFilters ? { label: "Clear Filters", onClick: clearFilters } : undefined
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 stagger-enter">
          {filteredCampaigns.map((campaign) => (
            <RateCard key={campaign.id} campaign={campaign} onOpen={openDrawer} />
          ))}
        </div>
      )}
    </>
  );

  return (
    <div>
      {demoBanner && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 text-sm text-white/70">
          <span className="mt-0.5 shrink-0 rounded bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">
            Demo
          </span>
          <span>
            Example campaigns with example rates. Sign in on the live site to see real campaigns.
          </span>
        </div>
      )}

      {headerExtra}

      {rail ? (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
          <div className="min-w-0">{feedMain}</div>
          <aside className="mt-10 lg:mt-0">
            <div className="space-y-4 lg:sticky lg:top-24">
              <Leaderboards stacked campaigns={filteredCampaigns} onOpen={openDrawer} />
              {railExtra}
            </div>
          </aside>
        </div>
      ) : (
        <>
          <Leaderboards campaigns={filteredCampaigns} onOpen={openDrawer} />
          {feedMain}
        </>
      )}

      <CampaignDrawer campaign={drawerCampaign} onClose={() => setDrawerCampaign(null)} />
      <CampaignFiltersModal open={showFilters} onOpenChange={setShowFilters} onApply={setFilters} currentFilters={filters} />
    </div>
  );
}
