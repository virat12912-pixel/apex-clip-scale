import { useEffect, useMemo, useState } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import {
  Search, Filter, Gamepad2, Dumbbell, Laptop, Music, Utensils, Sparkles, AlertCircle,
  ChevronDown, ChevronLeft, ChevronRight,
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
import { CampaignArtwork } from "@/components/campaigns/CampaignArtwork";
import { FeaturedCampaignCard } from "@/components/campaigns/FeaturedCampaignCard";
import { Leaderboards } from "@/components/campaigns/Leaderboards";
import { CampaignDrawer, DrawerCampaign } from "@/components/campaigns/CampaignDrawer";
import { DEMO_CAMPAIGNS, DEMO_MODE } from "@/lib/demo";
import { Skeleton } from "@/components/ui/skeleton";
import { ratePer100k } from "@/lib/payMath";

const categories = [
  { id: "all", label: "All", icon: Sparkles },
  { id: "gaming", label: "Gaming", icon: Gamepad2 },
  { id: "fitness", label: "Fitness", icon: Dumbbell },
  { id: "tech", label: "Tech", icon: Laptop },
  { id: "music", label: "Music", icon: Music },
  { id: "food", label: "Food", icon: Utensils },
];

type SortKey = "recommended" | "highest-paying" | "most-active" | "ending-soon" | "newest";

const sortOptions: { id: SortKey; label: string }[] = [
  { id: "recommended", label: "Recommended" },
  { id: "highest-paying", label: "Highest paying" },
  { id: "most-active", label: "Most active" },
  { id: "ending-soon", label: "Ending soonest" },
  { id: "newest", label: "Newest" },
];

const PAGE_SIZE = 9;

function sortCampaigns(campaigns: Campaign[], sort: SortKey): Campaign[] {
  if (sort === "recommended") return campaigns;
  const sorted = [...campaigns];
  switch (sort) {
    case "highest-paying":
      return sorted.sort((a, b) => ratePer100k(b.rate_value, b.rate_unit) - ratePer100k(a.rate_value, a.rate_unit));
    case "most-active":
      return sorted.sort((a, b) => Number(b.spent_budget) - Number(a.spent_budget));
    case "ending-soon":
      return sorted.sort((a, b) => {
        if (!a.end_date) return 1;
        if (!b.end_date) return -1;
        return new Date(a.end_date).getTime() - new Date(b.end_date).getTime();
      });
    case "newest":
      return sorted.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }
}

const Campaigns = () => {
  const { role } = useAuth();
  const isAdmin = role === "admin";

  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CampaignStatus | "all">("active");
  const [showFilters, setShowFilters] = useState(false);
  const [drawerCampaign, setDrawerCampaign] = useState<DrawerCampaign | null>(null);
  const [sort, setSort] = useState<SortKey>("recommended");
  const [page, setPage] = useState(1);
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
  const activeFilterCount =
    filters.platforms.length + (filters.minRate > 0 ? 1 : 0) + (filters.maxRate < 500 ? 1 : 0) + (filters.minViews > 0 ? 1 : 0);
  const noFiltersActive =
    statusFilter === "active" && selectedCategory === "all" && !searchQuery && !hasActiveFilters;
  const demoFallback =
    !DEMO_MODE && !isLoading && noFiltersActive && (isError || (liveCampaigns?.length ?? 0) === 0);
  const sourceCampaigns: Campaign[] = DEMO_MODE || demoFallback ? DEMO_CAMPAIGNS : (liveCampaigns ?? []);

  const filteredCampaigns = useMemo(() => {
    const filtered = sourceCampaigns.filter((campaign) => {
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
    return sortCampaigns(filtered, sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceCampaigns, selectedCategory, searchQuery, filters, sort]);

  // The featured slot takes the top campaign of the current list; the
  // grid shows the rest, paginated. Any filter/sort change restarts
  // the list at page 1.
  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedCategory, filters, statusFilter, sort]);

  const featured = filteredCampaigns.length > 0 ? filteredCampaigns[0] : null;
  const rest = featured ? filteredCampaigns.slice(1) : filteredCampaigns;
  const totalPages = Math.max(1, Math.ceil(rest.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = rest.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const showFeatured = featured !== null && safePage === 1;

  return (
    <AppLayout title="Browse Campaigns">
      {(DEMO_MODE || demoFallback) && (
        <div className="mb-6 rounded-xl border border-yellow-500/25 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200">
          Demo preview — these are example campaigns with example rates. Sign in on the live
          site to see real campaigns.
        </div>
      )}

      {/* Editorial page header */}
      <header className="page-header">
        <span className="type-eyebrow">Campaigns</span>
        <h2 className="type-intro-title">Pick a campaign. Post a clip. Get paid.</h2>
        <p className="page-header-sub">
          Every card shows the pay, the minimum views, the open slots and the time left.
          No application, no follower count needed.
        </p>
      </header>

      {/* Status Tabs - Admin Only */}
      <div className="mb-6">
        <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as CampaignStatus | "all")}>
          <TabsList className="border border-line bg-raised">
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

      {/* Search, filters and sort — filters stay usable on mobile: the
          search is full width, Filters and Sort share one thumb row. */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
          <Input
            placeholder="Search campaigns..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search campaigns"
            className="pl-11 h-12 bg-elevated border-line rounded-xl focus:border-line-highlight transition-all duration-200"
          />
        </div>
        <div className="flex gap-3">
          <Button
            variant="outline"
            className={`h-12 flex-1 gap-2 rounded-xl border-line hover:border-line-highlight hover:bg-white/5 transition-all duration-200 sm:flex-none ${hasActiveFilters ? "border-metal-silver/50 text-ink bg-white/5" : ""}`}
            onClick={() => setShowFilters(true)}
            aria-label={`Filters${activeFilterCount > 0 ? `, ${activeFilterCount} active` : ""}`}
          >
            <Filter className="h-4 w-4" />
            Filters
            {activeFilterCount > 0 && (
              <span className="ml-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-metal-white px-1.5 text-[11px] font-bold text-canvas">
                {activeFilterCount}
              </span>
            )}
          </Button>
          <div className="relative flex-1 sm:w-48 sm:flex-none">
            <label htmlFor="campaign-sort" className="sr-only">Sort campaigns</label>
            <select
              id="campaign-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="h-12 w-full appearance-none rounded-xl border border-line bg-elevated pl-4 pr-9 text-sm font-medium text-ink outline-none transition-colors focus:border-line-highlight"
            >
              {sortOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          </div>
        </div>
      </div>

      {/* Category tabs - Pill style */}
      <div className="mb-8 flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
        {categories.map((category) => (
          <button
            key={category.id}
            onClick={() => setSelectedCategory(category.id)}
            aria-pressed={selectedCategory === category.id}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-all duration-200 ${
              selectedCategory === category.id
                ? "bg-gradient-primary text-primary-foreground glow-primary-sm"
                : "bg-elevated border border-line-subtle text-ink-secondary hover:text-ink hover:border-line-highlight hover:bg-white/5"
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
      <div className="mb-4 flex items-baseline justify-between gap-3 text-sm text-ink-muted">
        <span>
          {isLoading && !DEMO_MODE ? "Loading..." : `Showing ${filteredCampaigns.length} campaign${filteredCampaigns.length === 1 ? "" : "s"}`}
        </span>
        {totalPages > 1 && (
          <span className="tabular-nums">Page {safePage} of {totalPages}</span>
        )}
      </div>

      {/* Featured campaign — the top of the current list, presented
          differently from the ordinary cards below it. */}
      {isLoading && !DEMO_MODE ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {Array(6).fill(0).map((_, i) => (
            <Skeleton key={i} className="h-[460px] rounded-2xl" />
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
        <>
          {showFeatured && featured && (
            <FeaturedCampaignCard campaign={featured} onOpen={(c) => setDrawerCampaign(c as DrawerCampaign)} />
          )}

          {/* Campaign grid — artwork-led rate cards */}
          {pageItems.length > 0 && (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 stagger-enter">
              {pageItems.map((campaign) => (
                <RateCard
                  key={campaign.id}
                  campaign={campaign}
                  onOpen={(c) => setDrawerCampaign(c as DrawerCampaign)}
                  artwork={<CampaignArtwork campaign={campaign} />}
                />
              ))}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <nav className="mt-8 flex items-center justify-center gap-2" aria-label="Campaign pages">
              <Button
                variant="outline"
                size="sm"
                className="h-10 gap-1 rounded-xl border-line"
                disabled={safePage === 1}
                onClick={() => setPage(safePage - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                <Button
                  key={pageNum}
                  variant={pageNum === safePage ? "default" : "outline"}
                  size="sm"
                  className={`h-10 min-w-10 rounded-xl tabular-nums ${pageNum === safePage ? "" : "border-line"}`}
                  aria-current={pageNum === safePage ? "page" : undefined}
                  onClick={() => setPage(pageNum)}
                >
                  {pageNum}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="h-10 gap-1 rounded-xl border-line"
                disabled={safePage === totalPages}
                onClick={() => setPage(safePage + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </nav>
          )}
        </>
      )}

      <CampaignDrawer campaign={drawerCampaign} onClose={() => setDrawerCampaign(null)} />
      <CampaignFiltersModal open={showFilters} onOpenChange={setShowFilters} onApply={setFilters} currentFilters={filters} />
    </AppLayout>
  );
};

export default Campaigns;
