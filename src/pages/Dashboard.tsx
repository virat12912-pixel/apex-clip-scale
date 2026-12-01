import { useRef } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import { useEntrance } from "@/lib/motion";
import { 
  DollarSign, Eye, Film, TrendingUp, ArrowUpRight, ArrowRight,
  Clock, CheckCircle, AlertCircle, Activity, Target
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { isClipperRole, isClientRole, isAdminRole, isBrandRole, canLaunchCampaigns } from "@/lib/roles";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCreatorStats, useBrandStats } from "@/hooks/useStats";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useMySubmissions } from "@/hooks/useSubmissions";
import { useCreatorAnalytics } from "@/hooks/useCampaignAnalytics";
import { Skeleton } from "@/components/ui/skeleton";
import { ExecutiveKPICard } from "@/components/dashboard/ExecutiveKPICard";
import { ViewsChart } from "@/components/dashboard/ViewsChart";
import { ClipperTierBadge } from "@/components/dashboard/ClipperTierBadge";
import { CampaignHealthBadge } from "@/components/dashboard/CampaignHealthBadge";
import { CampaignExportButton } from "@/components/campaigns/CampaignExportButton";
import { ElevatedCard, ElevatedCardContent, ElevatedCardHeader, ElevatedCardTitle } from "@/components/ui/elevated-card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionDivider } from "@/components/ui/section-divider";
import { ClientBalanceSection } from "@/components/dashboard/ClientBalanceSection";

const Dashboard = () => {
  const navigate = useNavigate();
  const { profile, role, user, roleLoaded } = useAuth();
  const { data: creatorStats, isLoading: creatorLoading, isError: creatorError, refetch: refetchCreatorStats } = useCreatorStats();
  const { data: brandStats, isLoading: brandLoading, isError: brandError, refetch: refetchBrandStats } = useBrandStats();
  // H-31: the brand view's "Your Campaigns" list is scoped to the signed-in
  // brand's own campaigns; creators keep browsing all active campaigns.
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useCampaigns({
    status: "active",
    createdBy: role === "brand" ? user?.id : undefined,
  });
  const { data: submissions, isLoading: submissionsLoading, isError: submissionsError, refetch: refetchSubmissions } = useMySubmissions();
  const { data: analyticsData } = useCreatorAnalytics(30);

  // v4: staggered blur-rise entrance on the dashboard content.
  const dashRef = useRef<HTMLDivElement>(null);
  useEntrance(dashRef, [creatorLoading, brandLoading]);

  // H-21: never render KPIs until the role is resolved — otherwise the
  // first frame flashes the wrong (brand) KPIs to creators/clippers.
  // Client roles get their own dashboard; admins get the admin dashboard.
  if (!roleLoaded) {
    return (
      <AppLayout title="Dashboard">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {Array(4).fill(0).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-2xl" />
          ))}
        </div>
      </AppLayout>
    );
  }

  if (isClientRole(role)) {
    return <Navigate to="/client" replace />;
  }

  if (isAdminRole(role)) {
    return <Navigate to="/admin" replace />;
  }

  const isCreatorView = isClipperRole(role);
  const isLoading = isCreatorView ? creatorLoading : brandLoading;
  // F-11: only the ROLE-APPROPRIATE stats query may block the dashboard.
  // The old OR of both errors meant a brand user saw a full-page error
  // when the (never-rendered) creator-stats query failed, and vice versa.
  const statsError = isCreatorView ? creatorError : brandError;
  const hasLoadError = statsError || campaignsError || submissionsError;

  // H-29: a failed fetch renders an error state with retry — never the
  // empty state ("No active campaigns") as if there were simply no data.
  if (hasLoadError) {
    return (
      <AppLayout title="Dashboard">
        <ErrorState
          title="Couldn't load your dashboard"
          message="Your stats, campaigns and activity couldn't be loaded. Check your connection and try again."
          onRetry={() => {
            if (isCreatorView) void refetchCreatorStats();
            else void refetchBrandStats();
            void refetchCampaigns();
            void refetchSubmissions();
          }}
        />
      </AppLayout>
    );
  }

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

  const recentSubmissions = submissions?.slice(0, 4) || [];
  const activeCampaigns = campaigns?.slice(0, 3) || [];

  const cpv = brandStats?.totalViews && brandStats.totalViews > 0 
    ? (brandStats.spentBudget / brandStats.totalViews * 1000).toFixed(2)
    : "0.00";

  return (
    <AppLayout title="Dashboard">
      <div ref={dashRef}>
      {/* Welcome banner */}
      <div data-enter className="relative mb-8 p-5 sm:p-8 rounded-sm bg-card/50 backdrop-blur-sm border border-border/60 overflow-hidden">

        {/* Animated background blobs */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-primary/8 rounded-full blur-[100px] -translate-y-1/2 translate-x-1/3 animate-pulse-glow" />
        <div className="absolute bottom-0 left-0 w-60 h-60 bg-primary/5 rounded-full blur-[80px] translate-y-1/2 -translate-x-1/4" />
        <div className="absolute top-1/2 left-1/2 w-40 h-40 bg-primary/3 rounded-full blur-[60px] -translate-x-1/2 -translate-y-1/2" />
        
        <div className="relative">
          <div className="flex items-center gap-3 mb-3 flex-wrap">
            <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight">
              Welcome back, <span className="text-primary">{profile?.full_name?.split(" ")[0] || "there"}</span>
            </h2>
            {isCreatorView && (
              <ClipperTierBadge tier={profile?.clipper_tier || "standard"} size="sm" />
            )}
          </div>
          <p className="text-muted-foreground/70 mb-6 text-base sm:text-lg">
            {isCreatorView
              ? `You have ${submissions?.filter(s => s.status === "pending").length || 0} pending submissions.`
              : `You have ${campaigns?.length || 0} active campaigns running.`
            }
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild className="bg-primary hover:bg-primary/90 text-primary-foreground h-10 sm:h-11 px-4 sm:px-6 rounded-sm text-sm font-mono uppercase tracking-[0.14em]">
              <Link to="/campaigns">
                Browse Campaigns
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            {canLaunchCampaigns(role) && (
              <Button variant="outline" asChild className="h-10 sm:h-11 px-4 sm:px-6 rounded-xl border-primary/20 hover:border-primary/40 hover:bg-primary/5 text-sm">
                <Link to="/launch">Launch Campaign</Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Executive KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 stagger-enter">
        {isLoading ? (
          Array(4).fill(0).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-2xl" />
          ))
        ) : isCreatorView ? (
          <>
            <ExecutiveKPICard icon={DollarSign} label="Total Earnings" value={`$${(creatorStats?.totalEarnings || 0).toFixed(2)}`} subValue={`$${(creatorStats?.pendingBalance || 0).toFixed(2)} pending`} variant="success" />
            <ExecutiveKPICard icon={Eye} label="Total Views" value={formatNumber(creatorStats?.totalViews || 0)} variant="primary" />
            <ExecutiveKPICard icon={Film} label="Clips Submitted" value={creatorStats?.totalClips?.toString() || "0"} subValue={`${creatorStats?.approvedClips || 0} approved`} variant="default" />
            <ExecutiveKPICard icon={Target} label="Approval Rate" value={`${creatorStats?.totalClips ? ((creatorStats?.approvedClips || 0) / creatorStats.totalClips * 100).toFixed(0) : 0}%`} variant="default" />
          </>
        ) : (
          <>
            <ExecutiveKPICard icon={Activity} label="Active Campaigns" value={brandStats?.activeCampaigns?.toString() || "0"} subValue={`${brandStats?.totalCampaigns || 0} total campaigns`} variant="primary" />
            <ExecutiveKPICard icon={DollarSign} label="Total Spent" value={`$${(brandStats?.spentBudget || 0).toFixed(2)}`} subValue={`$${(brandStats?.totalBudget || 0).toFixed(0)} total budget`} variant="warning" />
            <ExecutiveKPICard icon={Eye} label="Total Views" value={formatNumber(brandStats?.totalViews || 0)} variant="success" />
            <ExecutiveKPICard icon={TrendingUp} label="CPV (Cost per 1K Views)" value={`$${cpv}`} variant="default" />
          </>
        )}
      </div>

      {/* Analytics Chart */}
      {isCreatorView && analyticsData && analyticsData.length > 0 && (
        <div className="mb-8">
          <ViewsChart data={analyticsData} title="Your Performance (Last 30 Days)" showEarnings={true} />
        </div>
      )}

      {/* Client Balance Section - for brands/admins */}
      {isBrandRole(role) && (
        <>
          <SectionDivider variant="gradient" size="md" />
          <div className="mb-2">
            <h2 className="text-xl font-display font-bold tracking-tight mb-1">Client Balance</h2>
            <p className="text-sm text-muted-foreground/60">Manage your campaign funding balance</p>
          </div>
          <ClientBalanceSection />
        </>
      )}

      <SectionDivider variant="gradient" size="md" />

      {/* Main content grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Active campaigns */}
        <ElevatedCard variant="elevated" className="lg:col-span-2 rounded-2xl">
          <ElevatedCardHeader>
            <div className="flex items-center justify-between">
              <ElevatedCardTitle className="section-header font-display">
                {isCreatorView ? "Available Campaigns" : "Your Campaigns"}
              </ElevatedCardTitle>
              <Button variant="ghost" size="sm" asChild className="group text-primary/80 hover:text-primary">
                <Link to="/campaigns">
                  View all
                  <ArrowUpRight className="ml-1 h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </Link>
              </Button>
            </div>
          </ElevatedCardHeader>
          <ElevatedCardContent>
            {campaignsLoading ? (
              <div className="space-y-4">
                {Array(3).fill(0).map((_, i) => (
                  <Skeleton key={i} className="h-28 rounded-xl" />
                ))}
              </div>
            ) : activeCampaigns.length === 0 ? (
              <EmptyState icon={AlertCircle} title="No active campaigns" description="Check back later for new campaign opportunities" variant="gradient" action={{ label: "Browse Campaigns", onClick: () => navigate("/campaigns") }} />
            ) : (
              <div className="space-y-3 stagger-enter">
                {activeCampaigns.map((campaign) => (
                  <div key={campaign.id} className="p-4 rounded-xl bg-secondary/30 hover:bg-secondary/50 transition-all duration-300 border border-transparent hover:border-primary/15 group">
                    <div className="flex items-start justify-between mb-3">
                      <Link to={`/campaigns/${campaign.id}`} className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="font-semibold group-hover:text-primary transition-colors duration-200">{campaign.name}</h4>
                          {(campaign.health_status) && (
                            <CampaignHealthBadge status={campaign.health_status} size="sm" />
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground/70">
                          ${campaign.rate_value} per {formatNumber(campaign.rate_unit)} views
                        </p>
                      </Link>
                      <div className="flex items-center gap-2">
                        {(!isCreatorView) && (
                          <CampaignExportButton campaignId={campaign.id} campaignName={campaign.name} variant="ghost" size="sm" />
                        )}
                        <div className="text-right">
                          <div className="font-display font-bold text-primary">${Number(campaign.total_budget).toFixed(0)}</div>
                          <div className="text-xs text-muted-foreground/50">budget</div>
                        </div>
                      </div>
                    </div>

                    {/* Progress bar with glow */}
                    <div className="relative h-1.5 bg-background/80 rounded-full overflow-hidden">
                      <div 
                        className="absolute inset-y-0 left-0 bg-gradient-primary rounded-full transition-all duration-500"
                        style={{ width: `${Math.min((Number(campaign.spent_budget) / Number(campaign.total_budget)) * 100, 100)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 text-xs text-muted-foreground/50 text-right">
                      ${Number(campaign.spent_budget).toFixed(0)} spent ({((Number(campaign.spent_budget) / Number(campaign.total_budget)) * 100).toFixed(0)}%)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ElevatedCardContent>
        </ElevatedCard>

        {/* Recent activity */}
        <ElevatedCard variant="spotlight" className="rounded-2xl">
          <ElevatedCardHeader>
            <ElevatedCardTitle className="section-header font-display">Recent Activity</ElevatedCardTitle>
          </ElevatedCardHeader>
          <ElevatedCardContent>
            {submissionsLoading ? (
              <div className="space-y-4">
                {Array(4).fill(0).map((_, i) => (
                  <Skeleton key={i} className="h-16 rounded-xl" />
                ))}
              </div>
            ) : recentSubmissions.length === 0 ? (
              <EmptyState icon={Film} title="No submissions yet" description="Start by submitting your first clip to a campaign" variant="minimal" action={{ label: "Browse Campaigns", onClick: () => navigate("/campaigns") }} />
            ) : (
              <div className="space-y-3 stagger-enter">
                {recentSubmissions.map((submission) => (
                  <div key={submission.id} className="flex items-start gap-3 p-3 rounded-xl bg-secondary/20 hover:bg-secondary/40 transition-all duration-200 group">
                    <div className={`p-2 rounded-lg transition-all duration-200 group-hover:scale-110 ${
                      submission.status === "approved" || submission.status === "paid"
                        ? "bg-emerald-500/10 text-emerald-400"
                        : submission.status === "rejected"
                        ? "bg-red-500/10 text-red-400"
                        : "bg-primary/10 text-primary"
                    }`}>
                      {submission.status === "approved" || submission.status === "paid" ? (
                        <CheckCircle className="h-4 w-4" />
                      ) : submission.status === "rejected" ? (
                        <AlertCircle className="h-4 w-4" />
                      ) : (
                        <Clock className="h-4 w-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm capitalize">{submission.status}</p>
                      <p className="text-xs text-muted-foreground/60 truncate">
                        {submission.campaign?.name || "Campaign"}
                      </p>
                    </div>
                    <div className="text-right">
                      {(submission.status === "approved" || submission.status === "paid") && (
                        <p className="text-sm font-bold text-emerald-400">+${Number(submission.earnings).toFixed(2)}</p>
                      )}
                      <span className="text-xs text-muted-foreground/50 whitespace-nowrap">
                        {new Date(submission.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ElevatedCardContent>
        </ElevatedCard>
      </div>
      </div>
    </AppLayout>
  );
};

export default Dashboard;
