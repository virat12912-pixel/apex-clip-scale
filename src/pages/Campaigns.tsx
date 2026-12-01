import { useMemo, useState } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import { Search, Filter, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCampaigns, CampaignStatus } from "@/hooks/useCampaigns";
import { useAuth } from "@/hooks/useAuth";
import { CampaignFiltersModal, FilterValues } from "@/components/campaigns/CampaignFiltersModal";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
import { MarketRow } from "@/components/market/MarketRow";
import { formatMoney } from "@/lib/demoMarket";

/**
 * v4 campaigns view — the same live market board as the home page, inside
 * the app shell. Full-width rows that expand in place; no card grid.
 */
const Campaigns = () => {
  const { role } = useAuth();
  const isAdmin = role === "admin";

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CampaignStatus | "all">("active");
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<FilterValues>({
    platforms: [],
    minRate: 0,
    maxRate: 500,
    minViews: 0,
  });

  const { data: campaigns, isLoading, isError, refetch } = useCampaigns({
    status: statusFilter,
    search: searchQuery || undefined,
  });

  const rows = useMemo(() => {
    const list = (campaigns || []).filter((campaign) => {
      if (filters.platforms.length > 0) {
        const hasMatchingPlatform = campaign.platforms?.some((p) =>
          filters.platforms.includes(p),
        );
        if (!hasMatchingPlatform) return false;
      }
      if (campaign.rate_value < filters.minRate || campaign.rate_value > filters.maxRate) return false;
      if (filters.minViews > 0 && campaign.min_views > filters.minViews) return false;
      return true;
    });
    return [...list].sort((a, b) => b.rate_value - a.rate_value);
  }, [campaigns, filters]);

  const hasActiveFilters =
    filters.platforms.length > 0 || filters.minRate > 0 || filters.maxRate < 500 || filters.minViews > 0;

  const totalRemaining = rows.reduce(
    (s, c) => s + Math.max(0, c.total_budget - c.spent_budget),
    0,
  );

  return (
    <AppLayout title="Market">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.24em] text-primary">
            <span className="v4-live-dot inline-block h-2 w-2 rounded-full bg-primary" />
            Live market
          </p>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
            Highest rate first. Open a row for the brief, the requirements and
            the worked pay maths — then submit.
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Left in the market
          </p>
          <p className="v4-nums mt-1 font-display text-4xl font-semibold leading-none text-primary">
            {formatMoney(totalRemaining)}
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
          <Input
            placeholder="Search campaigns..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-11 rounded-sm border-border bg-white/[0.03] pl-10 focus:border-primary/60"
          />
        </div>
        <Button
          variant="outline"
          onClick={() => setShowFilters(true)}
          className={`h-11 gap-2 rounded-sm border-border font-mono text-[11px] uppercase tracking-[0.14em] hover:border-primary/50 ${
            hasActiveFilters ? "border-primary/60 text-primary" : ""
          }`}
        >
          <Filter className="h-4 w-4" />
          Filters
          {hasActiveFilters && (
            <span className="ml-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">!</span>
          )}
        </Button>
      </div>

      <div className="mb-4">
        <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as CampaignStatus | "all")}>
          <TabsList className="rounded-sm bg-white/[0.04]">
            <TabsTrigger value="active" className="rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">Active</TabsTrigger>
            <TabsTrigger value="completed" className="rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">Completed</TabsTrigger>
            {isAdmin && (
              <>
                <TabsTrigger value="paused" className="rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">Paused</TabsTrigger>
                <TabsTrigger value="private" className="rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">Private</TabsTrigger>
                <TabsTrigger value="all" className="rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">All</TabsTrigger>
              </>
            )}
          </TabsList>
        </Tabs>
      </div>

      {isLoading ? (
        <div aria-label="Loading campaigns">
          {Array(4)
            .fill(0)
            .map((_, i) => (
              <Skeleton key={i} className="mb-px h-24 rounded-none" />
            ))}
        </div>
      ) : isError ? (
        <ErrorState
          title="Couldn't load campaigns"
          message="The campaign list couldn't be loaded. Check your connection and try again."
          onRetry={() => void refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={AlertCircle}
          title="No campaigns found"
          description={searchQuery || hasActiveFilters ? "Try adjusting your filters" : "Check back later for new campaigns"}
          variant="gradient"
          action={
            searchQuery || hasActiveFilters
              ? {
                  label: "Clear Filters",
                  onClick: () => {
                    setSearchQuery("");
                    setFilters({ platforms: [], minRate: 0, maxRate: 500, minViews: 0 });
                  },
                }
              : undefined
          }
        />
      ) : (
        <div className="border-t border-border/60">
          <p className="py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Showing {rows.length} campaign{rows.length === 1 ? "" : "s"} · sorted by highest rate
          </p>
          {rows.map((campaign, i) => (
            <MarketRow key={campaign.id} campaign={campaign} index={i} isDemo={false} defaultOpen={i === 0} />
          ))}
        </div>
      )}

      <CampaignFiltersModal open={showFilters} onOpenChange={setShowFilters} onApply={setFilters} currentFilters={filters} />
    </AppLayout>
  );
};

export default Campaigns;
