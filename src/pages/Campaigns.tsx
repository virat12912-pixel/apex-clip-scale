import { useState } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import {
  Search, Filter, Gamepad2, Dumbbell, Laptop, Music, Utensils, Sparkles, AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCampaigns, CampaignStatus, Campaign } from "@/hooks/useCampaigns";
import { useAuth } from "@/hooks/useAuth";
import { CampaignFiltersModal, FilterValues } from "@/components/campaigns/CampaignFiltersModal";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
import { RateCard } from "@/components/campaigns/RateCard";
import { Leaderboards } from "@/components/campaigns/Leaderboards";
import { CampaignDrawer, DrawerCampaign } from "@/components/campaigns/CampaignDrawer";
import { DEMO_CAMPAIGNS, DEMO_MODE } from "@/lib/demo";
import { Skeleton } from "@/components/ui/skeleton";

const categories = [
  { id: "all", label: "All", icon: Sparkles },
  { id: "gaming", label: "Gaming", icon: Gamepad2 },
  { id: "fitness", label: "Fitness", icon: Dumbbell },
  { id: "tech", label: "Tech", icon: Laptop },
  { id: "music", label: "Music", icon: Music },
  { id: "food", label: "Food", icon: Utensils },
];

const Campaigns = () => {
  const { role } = useAuth();
  const isAdmin = role === "admin";

  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CampaignStatus | "all">("active");
  const [showFilters, setShowFilters] = useState(false);
  const [drawerCampaign, setDrawerCampaign] = useState<DrawerCampaign | null>(null);
  const [filters, setFilters] = useState<FilterValues>({
    platforms: [],
    minRate: 0,
    maxRate: 500,
    minViews: 0,
  });

  // In the public demo preview there is no backend, so the page reads
  // the labelled demo campaigns instead of querying Supabase.
  const { data: liveCampaigns, isLoading, isError, refetch } = useCampaigns({
    status: statusFilter,
    niche: selectedCategory === "all" ? undefined : selectedCategory,
    search: searchQuery || undefined,
    enabled: !DEMO_MODE,
  });

  // P2-9: the hero falls back to demo campaigns whenever the live query
  // is empty, whatever the build flag. The browse page now does the same —
  // but only when no search/category/filter is active, so an empty result
  // for a real query still reads as "no match", not as demo data.
  const hasActiveFilters = filters.platforms.length > 0 || filters.minRate > 0 || filters.maxRate < 500 || filters.minViews > 0;
  const noFiltersActive =
    statusFilter === "active" && selectedCategory === "all" && !searchQuery && !hasActiveFilters;
  const demoFallback =
    !DEMO_MODE && !isLoading && noFiltersActive && (isError || (liveCampaigns?.length ?? 0) === 0);
  const sourceCampaigns: Campaign[] = DEMO_MODE || demoFallback ? DEMO_CAMPAIGNS : (liveCampaigns ?? []);

  const filteredCampaigns = sourceCampaigns.filter((campaign) => {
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

  return (
    <AppLayout title="Browse Campaigns">
      {(DEMO_MODE || demoFallback) && (
        <div className="mb-6 rounded-xl border border-yellow-500/25 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200">
          Demo preview — these are example campaigns with example rates. Sign in on the live
          site to see real campaigns.
        </div>
      )}

      {/* Status Tabs - Admin Only */}
      <div className="mb-6">
        <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as CampaignStatus | "all")}>
          <TabsList className="bg-secondary/30 backdrop-blur-sm">
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="completed">Completed</TabsTrigger>
            {isAdmin && (
              <>
                <TabsTrigger value="paused">Paused</TabsTrigger>
                <TabsTrigger value="private">Private</TabsTrigger>
                <TabsTrigger value="all">All</TabsTrigger>
              </>
            )}
          </TabsList>
        </Tabs>
      </div>

      {/* Search and filters */}
      <div className="mb-6 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/50" />
          <Input
            placeholder="Search campaigns..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-11 h-12 bg-matte border-border/40 rounded-xl focus:border-primary/30 focus:bg-card/80 transition-all duration-200"
          />
        </div>
        <Button
          variant="outline"
          className={`h-12 gap-2 rounded-xl border-border/40 hover:border-platinum/40 hover:bg-white/5 transition-all duration-200 ${hasActiveFilters ? "border-primary/50 text-primary bg-white/5" : ""}`}
          onClick={() => setShowFilters(true)}
        >
          <Filter className="h-4 w-4" />
          Filters
          {hasActiveFilters && <span className="ml-1 px-1.5 py-0.5 text-[10px] bg-primary text-primary-foreground rounded-full font-bold">!</span>}
        </Button>
      </div>

      {/* Category tabs - Pill style */}
      <div className="mb-8 flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
        {categories.map((category) => (
          <button
            key={category.id}
            onClick={() => setSelectedCategory(category.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-all duration-200 ${
              selectedCategory === category.id
                ? "bg-gradient-primary text-primary-foreground glow-primary-sm"
                : "bg-matte border border-border/30 text-muted-foreground hover:text-foreground hover:border-platinum/30 hover:bg-white/5"
            }`}
          >
            <category.icon className="h-4 w-4" />
            {category.label}
          </button>
        ))}
      </div>

      {/* Leaderboards */}
      <Leaderboards campaigns={filteredCampaigns} onOpen={(c) => setDrawerCampaign(c as DrawerCampaign)} />

      {/* Results count */}
      <div className="mb-4 text-sm text-muted-foreground/60">
        {isLoading && !DEMO_MODE ? "Loading..." : `Showing ${filteredCampaigns.length} campaigns`}
      </div>

      {/* Campaign grid — 2×2 rate cards */}
      {isLoading && !DEMO_MODE ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {Array(6).fill(0).map((_, i) => (
            <Skeleton key={i} className="h-[360px] rounded-2xl" />
          ))}
        </div>
      ) : isError && !DEMO_MODE && !demoFallback ? (
        <ErrorState
          title="Couldn't load campaigns"
          message="The campaign list couldn't be loaded. Check your connection and try again."
          onRetry={() => void refetch()}
        />
      ) : filteredCampaigns.length === 0 ? (
        <EmptyState
          icon={AlertCircle}
          title="No campaigns found"
          description={searchQuery || hasActiveFilters ? "Try adjusting your filters" : "Check back later for new campaigns"}
          variant="gradient"
          action={
            (searchQuery || hasActiveFilters)
              ? { label: "Clear Filters", onClick: () => { setSearchQuery(""); setFilters({ platforms: [], minRate: 0, maxRate: 500, minViews: 0 }); } }
              : undefined
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5 stagger-enter">
          {filteredCampaigns.map((campaign) => (
            <RateCard key={campaign.id} campaign={campaign} onOpen={(c) => setDrawerCampaign(c as DrawerCampaign)} />
          ))}
        </div>
      )}

      <CampaignDrawer campaign={drawerCampaign} onClose={() => setDrawerCampaign(null)} />
      <CampaignFiltersModal open={showFilters} onOpenChange={setShowFilters} onApply={setFilters} currentFilters={filters} />
    </AppLayout>
  );
};

export default Campaigns;
