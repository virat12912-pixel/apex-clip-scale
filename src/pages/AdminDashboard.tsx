import { AppLayout } from "@/components/app/AppLayout";
import { useAdminStats, useAdminDashboardStats } from "@/hooks/useStats";
import { usePlatformAnalytics } from "@/hooks/useCampaignAnalytics";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { 
  DollarSign, 
  Eye, 
  Film, 
  Users, 
  Clock, 
  TrendingUp,
  AlertCircle,
  CheckCircle,
  Building2,
  Wallet,
  ArrowRight,
  Activity,
  Download,
  RefreshCw,
  ShieldCheck
} from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ExecutiveKPICard } from "@/components/dashboard/ExecutiveKPICard";
import { ViewsChart } from "@/components/dashboard/ViewsChart";
import { CampaignHealthBadge } from "@/components/dashboard/CampaignHealthBadge";
import { downloadCSV, generatePlatformAnalyticsCSV } from "@/lib/exportUtils";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import { ErrorState } from "@/components/ui/ErrorState";
import { formatCompactNumber } from "@/lib/formatNumber";
import { REFRESH_VIEWS_TIMEOUT_MS } from "@/lib/timeouts";

// B-ADMIN-03: the global views refresh takes 60–90s server-side. The
// button used to sit disabled with a spinning icon and no other
// feedback. It now shows stage + elapsed time and is bounded: if the
// call has not returned in 120s the UI reports a timeout with a retry
// instead of spinning forever. (Making the fetch itself faster is a
// separate backend job; this is the UI feedback.)

// I-DB-04: the dashboard aggregates used to come from four unbounded
// client-side fetches (all submissions / payouts / wallets / campaigns).
// They now come from the admin_dashboard_stats() RPC; only the
// per-campaign list for the refresh picker is still fetched directly
// (107 rows, bounded by the picker).
const useAllCampaigns = () => {
  return useQuery({
    queryKey: ["all-campaigns-admin"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("campaigns")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
};

const AdminDashboard = () => {
  const { toast } = useToast();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshElapsed, setRefreshElapsed] = useState(0);
  // F-NEW-01: the button used to invoke update-all-views with NO body,
  // and the function now requires a scope — every click 400d. The admin
  // picks one campaign (or resumes a partial run); the result comes back
  // from the persisted job_runs row, not just the toast.
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [lastRun, setLastRun] = useState<{
    id: string;
    status: string;
    total: number;
    processed: number;
    updated: number;
    skipped: number;
    errors: number;
    resume_run_id: string | null;
    campaign_id: string | null;
  } | null>(null);
  const [isCompleting, setIsCompleting] = useState(false);

  useEffect(() => {
    if (!isRefreshing) return;
    const startedAt = Date.now();
    setRefreshElapsed(0);
    const timer = window.setInterval(() => {
      setRefreshElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRefreshing]);
  const { data: stats, isLoading: statsLoading, isError: statsError, refetch: refetchStats } = useAdminStats();
  const { data: dash, isLoading: dashLoading, isError: dashError, refetch: refetchDash } = useAdminDashboardStats();
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useAllCampaigns();
  const { data: analyticsData } = usePlatformAnalytics(30);
  // Run history for the refresh worker (job_runs, admin-only RLS).
  const { data: runHistory, refetch: refetchRunHistory } = useQuery({
    queryKey: ["job-runs", "update-all-views"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("job_runs")
        .select("id, kind, scope, campaign_id, triggered_by, status, started_at, finished_at, total, processed, updated, skipped, errors")
        .eq("kind", "update-all-views")
        .order("started_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data;
    },
  });
  const { data: deadLetterCount } = useQuery({
    queryKey: ["dead-letters-open-count"],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("dead_letters")
        .select("id", { count: "exact", head: true })
        .eq("status", "open");
      if (error) throw error;
      return count ?? 0;
    },
  });

  const isLoading = statsLoading || dashLoading;
  const hasLoadError = statsError || dashError || campaignsError;

  // All figures below come from the server-side RPC (admin_dashboard_stats).
  const pendingPayoutsCount = dash?.pending_payouts ?? 0;
  const totalPendingPayoutAmount = Number(dash?.pending_payout_amount ?? 0);
  const totalPaidOut = Number(dash?.total_paid_out ?? 0);

  const pendingSubmissionsCount = dash?.pending_submissions ?? 0;
  const approvedSubmissionsCount = dash?.approved_submissions ?? 0;
  const totalSubmissionsCount = dash?.total_submissions ?? 0;
  // H-3: headline totals count approved|paid only — the RPC sums
  // approved|paid submissions server-side, matching useStats/Earnings.
  const totalViews = Number(dash?.total_views_approved ?? 0);
  const totalEarningsGenerated = Number(dash?.total_earnings_approved ?? 0);

  const pendingBrandAppsCount = dash?.pending_brand_apps ?? 0;

  const healthyCampaigns = dash?.healthy_campaigns ?? 0;
  const needsAttentionCampaigns = dash?.needs_attention_campaigns ?? 0;
  const underperformingCampaigns = dash?.underperforming_campaigns ?? 0;

  const recentPendingSubmissions = dash?.recent_pending_submissions ?? [];
  const recentPendingPayouts = dash?.recent_pending_payouts ?? [];

  const handleRefreshViews = async (resumeRunId?: string) => {
    const campaignId = selectedCampaignId || campaigns?.find((c) => c.status === "active")?.id || "";
    if (!campaignId && !resumeRunId) {
      toast({ title: "Pick a campaign first", description: "View refresh runs one campaign at a time.", variant: "destructive" });
      return;
    }
    setIsRefreshing(true);
    try {
      const { data, error } = await supabase.functions.invoke("update-all-views", {
        body: resumeRunId ? { campaign_id: campaignId, resume_run_id: resumeRunId } : { campaign_id: campaignId },
        timeout: REFRESH_VIEWS_TIMEOUT_MS,
      });
      if (error) throw error;
      const run = (data ?? {}) as {
        run_id?: string; status?: string; total?: number; processed?: number;
        updated?: number; skipped?: number; errors?: number;
        resume_run_id?: string | null; campaign_id?: string | null; error?: string;
      };
      if (run.error) throw new Error(run.error);
      setLastRun({
        id: run.run_id ?? "",
        status: run.status ?? "completed",
        total: run.total ?? 0,
        processed: run.processed ?? 0,
        updated: run.updated ?? 0,
        skipped: run.skipped ?? 0,
        errors: run.errors ?? 0,
        resume_run_id: run.resume_run_id ?? null,
        campaign_id: run.campaign_id ?? campaignId,
      });
      void refetchRunHistory();
      if (run.status === "partial") {
        toast({
          title: "Refresh partial — resume available",
          description: `${run.processed ?? 0}/${run.total ?? 0} clips processed, ${run.errors ?? 0} errors. Tap Resume to continue from where it stopped.`,
        });
      } else {
        toast({ title: "Views Refreshed", description: `${run.updated ?? 0} clips updated, ${run.skipped ?? 0} skipped, ${run.errors ?? 0} errors.` });
      }
    } catch (error) {
      console.error("Refresh error:", error);
      const timedOut =
        error instanceof Error && /abort|timeout|timed out/i.test(`${error.name} ${error.message}`);
      toast({
        title: timedOut ? "Refresh timed out" : "Refresh Failed",
        description: timedOut
          ? `The views refresh did not finish within ${Math.round(REFRESH_VIEWS_TIMEOUT_MS / 1000)}s. The run is saved as partial — resume it from the run history below.`
          : "Unable to refresh views. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  // A-ARCH-03 / B-BE-02: manual completion trigger — completes every
  // campaign whose end_date has passed (pending clips auto-reject via
  // the DB trigger). The same RPC also runs on the daily pg_cron
  // schedule and at the end of every completed refresh run.
  const handleCompleteExpired = async () => {
    setIsCompleting(true);
    try {
      const { data, error } = await supabase.rpc("complete_expired_campaigns");
      if (error) throw error;
      const result = (data ?? {}) as { completed_campaigns?: number; auto_rejected_clips?: number };
      toast({
        title: "Expired campaigns completed",
        description: `${result.completed_campaigns ?? 0} campaigns completed, ${result.auto_rejected_clips ?? 0} pending clips auto-rejected.`,
      });
      void refetchCampaigns();
    } catch (error) {
      console.error("Complete expired error:", error);
      toast({ title: "Completion failed", description: "Unable to complete expired campaigns. Please try again.", variant: "destructive" });
    } finally {
      setIsCompleting(false);
    }
  };

  const handleExportAnalytics = () => {
    if (!analyticsData) return;
    const exportData = analyticsData.map(d => ({
      date: d.date,
      totalViews: d.views,
      totalEarnings: d.earnings,
      newSubmissions: d.submissions,
      activeCampaigns: stats?.activeCampaigns || 0,
      pendingPayouts: totalPendingPayoutAmount
    }));
    const csv = generatePlatformAnalyticsCSV(exportData);
    downloadCSV(csv, `platform_analytics_${new Date().toISOString().split('T')[0]}.csv`);
    toast({ title: "Export Complete", description: "Platform analytics report downloaded." });
  };

  const formatNumber = (num: number) => formatCompactNumber(num);

  return (
    <AppLayout title="Platform Admin">
      <div className="page-enter">
        {/* H-29: a failed fetch renders an error state with retry — never
            the empty state ("All caught up!") as if there were no data. */}
        {hasLoadError ? (
          <ErrorState
            title="Couldn't load the admin dashboard"
            message="Platform stats, submissions, payouts or campaigns couldn't be loaded. Check your connection and try again."
            onRetry={() => {
              void refetchStats();
              void refetchDash();
              void refetchCampaigns();
            }}
          />
        ) : (
        <>
        {/* Header Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div className="min-w-0">
            <h2 className="text-2xl font-display font-bold break-words">Platform Overview</h2>
            <p className="text-muted-foreground break-words">Monitor platform health, finances, and operations</p>
          </div>
          {/* MOBILE: the actions column must be allowed to shrink — the
              campaign <select> below sizes itself to its LONGEST option
              (campaign name + status), so without a width cap it forced
              this whole header (and the page) wider than the viewport. */}
          <div className="flex flex-col items-stretch sm:items-end gap-2 min-w-0 w-full sm:w-auto">
            <div className="flex flex-wrap gap-2 items-center min-w-0">
            <select
              aria-label="Campaign to refresh"
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              disabled={isRefreshing}
              className="h-9 rounded-xl border border-border/30 bg-background px-2 text-sm w-full sm:w-auto min-w-0 max-w-full"
            >
              <option value="">Refresh: pick a campaign…</option>
              {(campaigns ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status})
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRefreshViews()}
              disabled={isRefreshing || (campaigns?.length ?? 0) === 0}
              className="rounded-xl border-border/30 hover:border-primary/30"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
              {isRefreshing ? `Refreshing views… ${refreshElapsed}s` : "Refresh Campaign Views"}
            </Button>
            {lastRun?.status === "partial" && lastRun.resume_run_id && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleRefreshViews(lastRun.resume_run_id ?? undefined)}
                disabled={isRefreshing}
                className="rounded-xl border-amber-500/50 hover:border-amber-500"
              >
                Resume run ({lastRun.processed}/{lastRun.total})
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCompleteExpired()}
              disabled={isCompleting}
              className="rounded-xl border-border/30 hover:border-primary/30"
            >
              <CheckCircle className="h-4 w-4 mr-2" />
              {isCompleting ? "Completing…" : "Complete Expired Campaigns"}
            </Button>
            {isRefreshing && (
              <p className="text-xs text-muted-foreground self-center" role="status">
                Refreshing this campaign's submissions from the platform APIs — this can take 60–90s.
              </p>
            )}
          </div>
          {lastRun && (
            <div className="mt-3 p-3 rounded-xl bg-card/50 border border-border/30 text-sm min-w-0 break-words" role="status">
              <span className="font-medium">Last refresh: {lastRun.status}</span>
              {" — "}{lastRun.processed}/{lastRun.total} processed, {lastRun.updated} updated,{" "}
              {lastRun.skipped} skipped, {lastRun.errors} errors.
              {lastRun.status === "partial" && " The remaining clips were NOT refreshed — resume the run to finish them."}
            </div>
          )}
          {(runHistory?.length ?? 0) > 0 && (
            <div className="mt-3 p-3 rounded-xl bg-card/50 border border-border/30 text-sm min-w-0 break-words">
              <p className="font-medium mb-2">
                Recent refresh runs
                {typeof deadLetterCount === "number" && deadLetterCount > 0 && (
                  <span className="text-amber-400 font-normal"> — {deadLetterCount} clip{deadLetterCount === 1 ? "" : "s"} in the dead-letter queue (permanently failing fetches)</span>
                )}
              </p>
              <ul className="space-y-1 text-muted-foreground break-words">
                {runHistory!.slice(0, 5).map((r) => (
                  <li key={r.id} className="break-words">
                    {new Date(r.started_at).toLocaleString()} — {r.triggered_by} — {r.status} —{" "}
                    {r.processed}/{r.total} processed, {r.updated} updated, {r.skipped} skipped, {r.errors} errors
                  </li>
                ))}
              </ul>
            </div>
          )}
            <Button 
              variant="outline" 
              size="sm" 
              onClick={handleExportAnalytics}
              disabled={!analyticsData}
              className="rounded-xl border-border/30 hover:border-primary/30"
            >
              <Download className="h-4 w-4 mr-2" />
              Export Analytics
            </Button>
          </div>
        </div>

        {/* Executive KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 stagger-enter">
          {isLoading ? (
            Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)
          ) : (
            <>
              <ExecutiveKPICard 
                icon={DollarSign}
                label="Total Platform Revenue"
                value={`$${totalEarningsGenerated.toFixed(2)}`}
                subValue={`$${totalPaidOut.toFixed(2)} paid out`}
                variant="success"
              />
              <ExecutiveKPICard 
                icon={Eye}
                label="Total Views Generated"
                value={formatNumber(totalViews)}
                variant="primary"
              />
              <ExecutiveKPICard 
                icon={Wallet}
                label="Pending Payouts"
                value={`$${totalPendingPayoutAmount.toFixed(2)}`}
                subValue={`${pendingPayoutsCount} requests awaiting approval`}
                variant="warning"
              />
              <ExecutiveKPICard 
                icon={Activity}
                label="Active Campaigns"
                value={stats?.activeCampaigns?.toString() || "0"}
                subValue={`${stats?.totalCampaigns || 0} total campaigns`}
                variant="default"
              />
            </>
          )}
        </div>

        {/* Campaign Health Overview */}
        <div className="mb-8">
          <h3 className="text-lg font-display font-bold mb-4">Campaign Health</h3>
          <div className="grid sm:grid-cols-3 gap-4 stagger-enter">
            <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
              <div className="flex items-center gap-3 mb-2">
                <CheckCircle className="h-5 w-5 text-emerald-400" />
                <span className="text-2xl font-display font-bold">{healthyCampaigns}</span>
              </div>
              <p className="text-sm text-muted-foreground">Healthy Campaigns</p>
            </div>
            <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/20 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
              <div className="flex items-center gap-3 mb-2">
                <AlertCircle className="h-5 w-5 text-amber-400" />
                <span className="text-2xl font-display font-bold">{needsAttentionCampaigns}</span>
              </div>
              <p className="text-sm text-muted-foreground">Need Attention</p>
            </div>
            <div className="p-5 rounded-2xl bg-red-500/10 border border-red-500/20 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
              <div className="flex items-center gap-3 mb-2">
                <AlertCircle className="h-5 w-5 text-red-400" />
                <span className="text-2xl font-display font-bold">{underperformingCampaigns}</span>
              </div>
              <p className="text-sm text-muted-foreground">Underperforming</p>
            </div>
          </div>
        </div>

        {/* Platform Analytics Chart */}
        {analyticsData && analyticsData.length > 0 && (
          <div className="mb-8 min-w-0">
            <ViewsChart 
              data={analyticsData} 
              title="Platform Performance (Last 30 Days)"
              showEarnings={true}
            />
          </div>
        )}

        {/* Operational Stats */}
        <div className="mb-8">
          <h3 className="text-lg font-display font-bold mb-4">Operational Metrics</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-enter">
            <StatCard icon={Film} label="Pending Submissions" value={pendingSubmissionsCount.toString()} variant={pendingSubmissionsCount > 0 ? "warning" : "default"} />
            <StatCard icon={Building2} label="Pending Brand Apps" value={pendingBrandAppsCount.toString()} variant={pendingBrandAppsCount > 0 ? "warning" : "default"} />
            <StatCard icon={ShieldCheck} label="Approved Clips" value={approvedSubmissionsCount.toString()} variant="success" />
            <StatCard icon={Users} label="Total Submissions" value={totalSubmissionsCount.toString()} />
          </div>
        </div>

        {/* Quick Actions */}
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 stagger-enter">
          <QuickActionCard to="/admin/submissions" title="Review Submissions" description={`${pendingSubmissionsCount} pending`} icon={Film} highlight={pendingSubmissionsCount > 0} />
          <QuickActionCard to="/admin/payouts" title="Manage Payouts" description={`${pendingPayoutsCount} requests`} icon={Wallet} highlight={pendingPayoutsCount > 0} />
          <QuickActionCard to="/admin/brands" title="Brand Applications" description={`${pendingBrandAppsCount} waiting`} icon={Building2} highlight={pendingBrandAppsCount > 0} />
          <QuickActionCard to="/admin/social-accounts" title="Verify Accounts" description="Review clipper accounts" icon={ShieldCheck} />
        </div>

        {/* Recent Activity — MOBILE: 2 columns at md (768px) squeeze
            the rows into ~250px each whenever the sidebar is docked, so
            long creator emails/usernames overflow the cards (Ramon's
            video). Two columns only from lg, when the content is truly
            wide enough for them. */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="p-4 sm:p-6 rounded-2xl bg-card/50 border border-border/30 min-w-0">
            <div className="flex justify-between items-center gap-2 mb-4">
              <h3 className="font-display font-bold min-w-0 break-words">Recent Submissions</h3>
              <Link to="/admin/submissions" className="text-sm text-primary hover:underline shrink-0">View all</Link>
            </div>
            <div className="space-y-3">
              {isLoading ? (
                Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)
              ) : recentPendingSubmissions.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground">
                  <CheckCircle className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">All caught up!</p>
                </div>
              ) : (
                recentPendingSubmissions.map((sub) => (
                  <div key={sub.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-secondary/30 hover:bg-secondary/50 transition-colors min-w-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        {/* Creator names are often long unbreakable
                            emails/handles — break them, don't let them
                            force the card (and page) wider. */}
                        <p className="text-sm font-medium break-all">{sub.creator_name || "Creator"}</p>
                        <p className="text-xs text-muted-foreground break-words">{sub.campaign_name}</p>
                      </div>
                    </div>
                    <span className="text-xs px-2 py-1 rounded-lg bg-amber-500/10 text-amber-400 backdrop-blur-sm shrink-0 whitespace-nowrap">Pending</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="p-4 sm:p-6 rounded-2xl bg-card/50 border border-border/30 min-w-0">
            <div className="flex justify-between items-center gap-2 mb-4">
              <h3 className="font-display font-bold min-w-0 break-words">Pending Payouts</h3>
              <Link to="/admin/payouts" className="text-sm text-primary hover:underline shrink-0">View all</Link>
            </div>
            <div className="space-y-3">
              {isLoading ? (
                Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)
              ) : recentPendingPayouts.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground">
                  <CheckCircle className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No pending payouts</p>
                </div>
              ) : (
                recentPendingPayouts.map((payout) => (
                  <div key={payout.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-secondary/30 hover:bg-secondary/50 transition-colors min-w-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-all">{payout.creator_name || "Creator"}</p>
                        <p className="text-xs text-muted-foreground break-words">{payout.payout_method}</p>
                      </div>
                    </div>
                    <span className="font-display font-bold text-primary shrink-0 whitespace-nowrap">${Number(payout.amount).toFixed(2)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        </>
        )}
      </div>
    </AppLayout>
  );
};

function StatCard({ 
  icon: Icon, 
  label, 
  value, 
  sublabel,
  variant = "default" 
}: { 
  icon: React.ElementType; 
  label: string; 
  value: string;
  sublabel?: string;
  variant?: "default" | "success" | "warning";
}) {
  const iconBg = {
    default: "bg-primary/10",
    success: "bg-emerald-500/10",
    warning: "bg-amber-500/10",
  }[variant];

  const iconColor = {
    default: "text-primary",
    success: "text-emerald-400",
    warning: "text-amber-400",
  }[variant];

  return (
    <div className="group p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300 min-w-0">
      <div className={`p-2 rounded-xl ${iconBg} w-fit mb-3`}>
        <Icon className={`h-5 w-5 ${iconColor} group-hover:scale-110 transition-all duration-300`} />
      </div>
      <div className="text-2xl font-display font-bold mb-1 break-words">{value}</div>
      <div className="text-sm text-muted-foreground break-words">{label}</div>
      {sublabel && <div className="text-xs text-muted-foreground mt-1 break-words">{sublabel}</div>}
    </div>
  );
}

function QuickActionCard({
  to,
  title,
  description,
  icon: Icon,
  highlight = false,
}: {
  to: string;
  title: string;
  description: string;
  icon: React.ElementType;
  highlight?: boolean;
}) {
  return (
    <Link 
      to={to} 
      className={`group p-5 rounded-2xl bg-card/50 border transition-all duration-300 hover:scale-[1.02] hover:shadow-lg flex items-center justify-between gap-2 min-w-0 ${
        highlight ? "border-amber-500/50 hover:border-amber-500 hover:shadow-amber-500/10" : "border-border/30 hover:border-primary/30"
      }`}
    >
      <div className="flex items-center gap-4 min-w-0">
        <div className={`p-3 rounded-xl shrink-0 ${highlight ? "bg-amber-500/10" : "bg-gradient-primary glow-primary-sm"}`}>
          <Icon className={`h-5 w-5 ${highlight ? "text-amber-400" : "text-primary-foreground"} group-hover:scale-110 transition-all duration-300`} />
        </div>
        <div className="min-w-0">
          <h3 className="font-display font-bold break-words">{title}</h3>
          <p className="text-sm text-muted-foreground break-words">{description}</p>
        </div>
      </div>
      <ArrowRight className="h-5 w-5 text-muted-foreground shrink-0" />
    </Link>
  );
}

export default AdminDashboard;
