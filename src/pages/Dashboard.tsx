import { AppLayout } from "@/components/app/AppLayout";
import {
  DollarSign, Eye, Film, TrendingUp, ArrowUpRight, ArrowRight,
  Clock, CheckCircle, AlertCircle, Activity, Target, Smartphone, Camera, Play,
  Wallet, FileText, Link2, ListChecks, Search
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { isClipperRole, isClientRole, isAdminRole, isBrandRole, canLaunchCampaigns } from "@/lib/roles";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCreatorStats, useBrandStats } from "@/hooks/useStats";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useMySubmissions } from "@/hooks/useSubmissions";
import { useMySocialAccounts } from "@/hooks/useSocialAccounts";
import { useCreatorAnalytics } from "@/hooks/useCampaignAnalytics";
import { Skeleton } from "@/components/ui/skeleton";
import { ExecutiveKPICard } from "@/components/dashboard/ExecutiveKPICard";
import { ViewsChart } from "@/components/dashboard/ViewsChart";
import { ClipperTierBadge } from "@/components/dashboard/ClipperTierBadge";
import { CampaignHealthBadge } from "@/components/dashboard/CampaignHealthBadge";
import { CampaignExportButton } from "@/components/campaigns/CampaignExportButton";
import { SectionDivider } from "@/components/ui/section-divider";
import { ClientBalanceSection } from "@/components/dashboard/ClientBalanceSection";

const platformIcons: Record<string, React.ReactNode> = {
  tiktok: <Smartphone className="h-5 w-5" />,
  instagram: <Camera className="h-5 w-5" />,
  youtube: <Play className="h-5 w-5" />,
};

const statusPill = (status: string) => {
  if (status === "approved" || status === "paid")
    return <span className="status status-success"><span className="status-dot" />{status === "paid" ? "Paid" : "Approved"}</span>;
  if (status === "rejected")
    return <span className="status status-error"><span className="status-dot" />Rejected</span>;
  return <span className="status status-warning"><span className="status-dot" />In review</span>;
};

const Dashboard = () => {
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
  const { data: socialAccounts, isLoading: socialLoading } = useMySocialAccounts();
  const { data: analyticsData } = useCreatorAnalytics(30);

  // H-21: never render KPIs until the role is resolved — otherwise the
  // first frame flashes the wrong (brand) KPIs to creators/clippers.
  // Client roles get their own dashboard; admins get the admin dashboard.
  if (!roleLoaded) {
    return (
      <AppLayout atmosphere="bg-glow-dashboard">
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
  const hasLoadError = creatorError || brandError || campaignsError || submissionsError;

  // H-29: a failed fetch renders an error state with retry — never the
  // empty state ("No active campaigns") as if there were simply no data.
  if (hasLoadError) {
    return (
      <AppLayout atmosphere="bg-glow-dashboard">
        <ErrorState
          title="Couldn't load your dashboard"
          message="Your stats, campaigns and activity couldn't be loaded. Check your connection and try again."
          onRetry={() => {
            void refetchCreatorStats();
            void refetchBrandStats();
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
  const pendingCount = submissions?.filter((s) => s.status === "pending").length || 0;
  const approvedCount = submissions?.filter((s) => s.status === "approved" || s.status === "paid").length || 0;
  const rejectedCount = submissions?.filter((s) => s.status === "rejected").length || 0;

  const cpv = brandStats?.totalViews && brandStats.totalViews > 0
    ? (brandStats.spentBudget / brandStats.totalViews * 1000).toFixed(2)
    : "0.00";

  // Setup checklist (creators only): each step is derived from live data,
  // and the card disappears once everything is done.
  const hasVerifiedAccount = (socialAccounts || []).some((a) => a.verified);
  const hasLinkedAccount = (socialAccounts || []).length > 0;
  const hasPayoutDetails =
    (profile?.payout_method === "paypal" && !!profile?.payout_email) ||
    (profile?.payout_method === "usdc_solana" && !!profile?.solana_wallet_address);
  const hasFirstClip = (submissions || []).length > 0;
  const checklist = isCreatorView ? [
    {
      done: hasVerifiedAccount,
      title: "Verify a social account",
      copy: hasVerifiedAccount
        ? "Done — your account is verified and clips from it count."
        : hasLinkedAccount
          ? "Account linked. Add the verification code to your bio, then verify it."
          : "Link TikTok, Instagram or YouTube and verify it in your bio — clips only count from verified accounts.",
      to: "/social-accounts",
      action: hasVerifiedAccount ? undefined : "Link an account",
    },
    {
      done: hasPayoutDetails,
      title: "Add payout details",
      copy: hasPayoutDetails
        ? "Done — payouts have somewhere to go."
        : "Add your PayPal email or Solana wallet so approved earnings can be paid out.",
      to: "/profile",
      action: hasPayoutDetails ? undefined : "Add payout details",
    },
    {
      done: hasFirstClip,
      title: "Submit your first clip",
      copy: hasFirstClip
        ? "Done — your first clip is in."
        : "Pick a campaign, post your clip, then paste the link here to start earning.",
      to: "/campaigns",
      action: hasFirstClip ? undefined : "Browse campaigns",
    },
  ] : [];
  const openChecklistItems = checklist.filter((item) => !item.done);

  const quickActions = isCreatorView ? [
    { icon: Search, label: "Browse campaigns", copy: "Find a campaign to clip for", to: "/campaigns" },
    { icon: FileText, label: "My submissions", copy: "Check clip reviews and earnings", to: "/my-submissions" },
    { icon: Wallet, label: "Earnings", copy: "Balances, payouts and history", to: "/earnings" },
    { icon: Link2, label: "Social accounts", copy: "Link and verify your profiles", to: "/social-accounts" },
  ] : [
    { icon: Search, label: "Browse campaigns", copy: "See live campaigns", to: "/campaigns" },
    { icon: TrendingUp, label: "Launch a campaign", copy: "Create a new campaign", to: "/launch" },
  ];

  return (
    <AppLayout atmosphere="bg-glow-dashboard">
      {/* Welcome + contextual header */}
      <header className="page-header">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="page-header-title">
            Welcome back, {profile?.full_name?.split(" ")[0] || "there"}
          </h1>
          {isCreatorView && (
            <ClipperTierBadge tier={profile?.clipper_tier || "standard"} size="sm" />
          )}
        </div>
        <p className="page-header-sub">
          {isCreatorView
            ? `${pendingCount} clip${pendingCount === 1 ? "" : "s"} in review · $${(creatorStats?.totalEarnings || 0).toFixed(2)} earned so far.`
            : `${campaigns?.length || 0} active campaign${(campaigns?.length || 0) === 1 ? "" : "s"} running · $${(brandStats?.spentBudget || 0).toFixed(2)} spent.`
          }
        </p>
        <div className="page-header-actions">
          <Button asChild className="bg-gradient-primary hover:opacity-90 btn-shimmer h-10 sm:h-11 px-4 sm:px-6 rounded-xl text-sm">
            <Link to="/campaigns">
              Browse Campaigns
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
          {canLaunchCampaigns(role) && (
            <Button variant="outline" asChild className="h-10 sm:h-11 px-4 sm:px-6 rounded-xl border-line-highlight hover:border-primary/40 hover:bg-white/5 text-sm">
              <Link to="/launch">Launch Campaign</Link>
            </Button>
          )}
        </div>
      </header>

      {/* Setup checklist — only while something is still open, and only
          once the social-accounts + submissions queries have resolved, so
          a slow query never briefly shows a step as open (Stage 9). */}
      {openChecklistItems.length > 0 && !socialLoading && !submissionsLoading && (
        <section aria-label="Setup checklist" className="data-panel mb-6">
          <div className="data-panel-header">
            <span className="data-panel-title flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-primary" />
              Get set up — {checklist.length - openChecklistItems.length} of {checklist.length} done
            </span>
          </div>
          <div className="data-panel-body space-y-3">
            {checklist.map((item) => (
              <div key={item.title} className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${item.done ? "bg-emerald-500/15 text-emerald-400" : "bg-secondary text-muted-foreground"}`}>
                  {item.done ? <CheckCircle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="text-sm text-muted-foreground">{item.copy}</p>
                </div>
                {item.action && (
                  <Button variant="outline" size="sm" asChild className="shrink-0 rounded-lg border-line-highlight">
                    <Link to={item.to}>{item.action}</Link>
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Executive KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6 stagger-enter">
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

      {/* Submission status — where every clip stands */}
      {isCreatorView && !isLoading && (submissions || []).length > 0 && (
        <div className="data-panel mb-6">
          <div className="grid grid-cols-3 divide-x divide-[var(--line-subtle)]">
            <div className="metric px-4 py-4 sm:px-5">
              <span className="metric-value metric-value--sm text-yellow-400">{pendingCount}</span>
              <span className="metric-label">In review</span>
            </div>
            <div className="metric px-4 py-4 sm:px-5">
              <span className="metric-value metric-value--sm text-emerald-400">{approvedCount}</span>
              <span className="metric-label">Approved</span>
            </div>
            <div className="metric px-4 py-4 sm:px-5">
              <span className="metric-value metric-value--sm text-red-400">{rejectedCount}</span>
              <span className="metric-label">Rejected</span>
            </div>
          </div>
        </div>
      )}

      {/* Analytics Chart */}
      {isCreatorView && analyticsData && analyticsData.length > 0 && (
        <div className="mb-6">
          <ViewsChart data={analyticsData} title="Your Performance (Last 30 Days)" showEarnings={true} />
        </div>
      )}

      {/* Client Balance Section - for brands/admins */}
      {isBrandRole(role) && (
        <>
          <SectionDivider variant="gradient" size="md" />
          <div className="mb-2">
            <h2 className="type-section-title mb-1">Client Balance</h2>
            <p className="text-sm text-muted-foreground">Manage your campaign funding balance</p>
          </div>
          <ClientBalanceSection />
        </>
      )}

      <SectionDivider variant="gradient" size="md" />

      {/* Main content grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Active campaigns */}
        <div className="data-panel lg:col-span-2 self-start">
          <div className="data-panel-header">
            <span className="data-panel-title text-base">
              {isCreatorView ? "Available Campaigns" : "Your Campaigns"}
            </span>
            <Button variant="ghost" size="sm" asChild className="group text-primary/80 hover:text-primary">
              <Link to="/campaigns">
                View all
                <ArrowUpRight className="ml-1 h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </Button>
          </div>
          <div className="data-panel-body">
            {campaignsLoading ? (
              <div className="space-y-4">
                {Array(3).fill(0).map((_, i) => (
                  <Skeleton key={i} className="h-28 rounded-xl" />
                ))}
              </div>
            ) : activeCampaigns.length === 0 ? (
              <div className="empty-state">
                <AlertCircle className="h-8 w-8 text-ink-muted" />
                <p className="empty-state-title">No active campaigns right now</p>
                <p className="empty-state-copy">New campaigns open regularly. Check the browse page — it lists every live campaign with its rate and rules.</p>
                <Button asChild className="mt-2 bg-gradient-primary hover:opacity-90 rounded-xl">
                  <Link to="/campaigns">Browse Campaigns</Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-3 stagger-enter">
                {activeCampaigns.map((campaign) => (
                  <div key={campaign.id} className="p-4 rounded-xl bg-secondary/30 hover:bg-secondary/50 transition-all duration-300 border border-transparent hover:border-line-highlight group">
                    <div className="flex items-start justify-between mb-3">
                      <Link to={`/campaigns/${campaign.id}`} className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="font-semibold group-hover:text-primary transition-colors duration-200 truncate">{campaign.name}</h4>
                          {(campaign.health_status) && (
                            <CampaignHealthBadge status={campaign.health_status} size="sm" />
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          ${campaign.rate_value} per {formatNumber(campaign.rate_unit)} views
                        </p>
                      </Link>
                      <div className="flex items-center gap-2">
                        {(!isCreatorView) && (
                          <CampaignExportButton campaignId={campaign.id} campaignName={campaign.name} variant="ghost" size="sm" />
                        )}
                        <div className="text-right">
                          <div className="font-display font-bold text-primary">${Number(campaign.total_budget).toFixed(0)}</div>
                          <div className="text-xs text-ink-muted">budget</div>
                        </div>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="relative h-1.5 bg-background/80 rounded-full overflow-hidden">
                      <div
                        className="absolute inset-y-0 left-0 bg-gradient-primary rounded-full transition-all duration-500"
                        style={{ width: `${Math.min((Number(campaign.spent_budget) / Number(campaign.total_budget)) * 100, 100)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 text-xs text-ink-muted text-right">
                      ${Number(campaign.spent_budget).toFixed(0)} spent ({((Number(campaign.spent_budget) / Number(campaign.total_budget)) * 100).toFixed(0)}%)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right column: earnings summary, recent clips, quick actions */}
        <div className="space-y-6 self-start">
          {isCreatorView && (
            <div className="data-panel">
              <div className="data-panel-header">
                <span className="data-panel-title">Your money</span>
                <Button variant="ghost" size="sm" asChild className="text-primary/80 hover:text-primary">
                  <Link to="/earnings">View earnings</Link>
                </Button>
              </div>
              <div className="data-panel-body space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-muted-foreground">Total earned</span>
                  <span className="font-display font-bold text-lg tabular-nums">${(creatorStats?.totalEarnings || 0).toFixed(2)}</span>
                </div>
                <div className="flex items-baseline justify-between border-t border-[var(--line-subtle)] pt-3">
                  <span className="text-sm text-muted-foreground">Still in review</span>
                  <span className="font-display font-bold tabular-nums">${(creatorStats?.pendingBalance || 0).toFixed(2)}</span>
                </div>
                <p className="text-xs text-ink-muted">Pending clips are estimates until they are approved — they never inflate the total.</p>
              </div>
            </div>
          )}

          {/* Recent clips */}
          <div className="data-panel">
            <div className="data-panel-header">
              <span className="data-panel-title">Recent clips</span>
              <Button variant="ghost" size="sm" asChild className="group text-primary/80 hover:text-primary">
                <Link to="/my-submissions">
                  View all
                  <ArrowUpRight className="ml-1 h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </Link>
              </Button>
            </div>
            <div className="data-panel-body">
              {submissionsLoading ? (
                <div className="space-y-4">
                  {Array(4).fill(0).map((_, i) => (
                    <Skeleton key={i} className="h-16 rounded-xl" />
                  ))}
                </div>
              ) : recentSubmissions.length === 0 ? (
                <div className="empty-state">
                  <Film className="h-8 w-8 text-ink-muted" />
                  <p className="empty-state-title">No clips yet</p>
                  <p className="empty-state-copy">Submit your first clip to a campaign and it will show up here with its views, earnings and review status.</p>
                  <Button asChild className="mt-2 bg-gradient-primary hover:opacity-90 rounded-xl">
                    <Link to="/campaigns">Browse Campaigns</Link>
                  </Button>
                </div>
              ) : (
                <div className="space-y-3 stagger-enter">
                  {recentSubmissions.map((submission) => (
                    <a
                      key={submission.id}
                      href={submission.clip_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-3 p-3 rounded-xl bg-secondary/20 hover:bg-secondary/40 transition-all duration-200 group"
                    >
                      <span className={`p-2.5 rounded-xl shrink-0 ${
                        submission.status === "approved" || submission.status === "paid"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : submission.status === "rejected"
                          ? "bg-red-500/10 text-red-400"
                          : "bg-primary/10 text-primary"
                      }`}>
                        {platformIcons[submission.platform] || <Film className="h-5 w-5" />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-medium text-sm truncate">{submission.campaign?.name || "Campaign"}</span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {Number(submission.views || 0).toLocaleString()} views
                          {(submission.status === "approved" || submission.status === "paid") && (
                            <> · +${Number(submission.earnings).toFixed(2)}</>
                          )}
                          {" · "}{new Date(submission.created_at).toLocaleDateString()}
                        </span>
                      </span>
                      {statusPill(submission.status)}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Quick actions */}
          <div className="data-panel">
            <div className="data-panel-header">
              <span className="data-panel-title">Quick actions</span>
            </div>
            <div className="data-panel-body space-y-1">
              {quickActions.map((action) => (
                <Link key={action.label} to={action.to} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5 transition-colors group">
                  <span className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                    <action.icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold group-hover:text-primary transition-colors">{action.label}</span>
                    <span className="block text-xs text-muted-foreground truncate">{action.copy}</span>
                  </span>
                  <ArrowUpRight className="ml-auto h-4 w-4 text-ink-muted shrink-0" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};

export default Dashboard;
