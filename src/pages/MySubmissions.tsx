import { AppLayout } from "@/components/app/AppLayout";
import { useMySubmissions, useReprocessSubmission, type Submission, type SubmitStage } from "@/hooks/useSubmissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { formatCompactNumber } from "@/lib/formatNumber";
import {
  ChevronRight,
  Film,
  Eye,
  DollarSign,
  CheckCircle,
  XCircle,
  Clock,
  RefreshCw,
} from "lucide-react";

interface StalledSubmission {
  id: string;
  clip_url: string;
  platform: "tiktok" | "instagram" | "youtube";
}

interface CampaignGroup {
  campaign_id: string;
  campaign_name: string;
  campaign_status: string;
  approved_count: number;
  rejected_count: number;
  pending_count: number;
  total_views: number;
  total_earnings: number;
  total_clips: number;
  // Zeroed pending rows (views=0, earnings=0) whose first processing
  // failed — reprocessable in place instead of re-inserting (H-12).
  stalled: StalledSubmission[];
}

const MySubmissions = () => {
  const { data: submissions, isLoading, isError, refetch } = useMySubmissions();
  const reprocess = useReprocessSubmission();
  const { toast } = useToast();
  const [reprocessingCampaign, setReprocessingCampaign] = useState<string | null>(null);
  // B-CRIT-01: live reprocess progress — stage + elapsed seconds — so
  // the button never sits on a frozen "Reprocessing..." again. The
  // underlying mutation is bounded (see useReprocessSubmission), so this
  // always resolves with a success or a clear error toast.
  const [reprocessProgress, setReprocessProgress] = useState<{ stage: SubmitStage; done: number; total: number; startedAt: number } | null>(null);
  const [reprocessElapsed, setReprocessElapsed] = useState(0);

  useEffect(() => {
    if (!reprocessProgress) return;
    const startedAt = reprocessProgress.startedAt;
    setReprocessElapsed(0);
    const timer = window.setInterval(() => {
      setReprocessElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [reprocessProgress]);

  // Board My Submissions panel: All / In Review / Approved / Rejected.
  // Groups hold mixed statuses, so a tab keeps the groups that have at
  // least one clip in that state; the counts are clip counts.
  const [tabFilter, setTabFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  // Reprocess every stalled clip in a campaign group, one at a time, and
  // report how many succeeded instead of failing silently.
  const handleReprocessStalled = async (campaign: CampaignGroup) => {
    if (reprocessingCampaign || campaign.stalled.length === 0) return;
    setReprocessingCampaign(campaign.campaign_id);
    setReprocessProgress({ stage: "fetching_views", done: 0, total: campaign.stalled.length, startedAt: Date.now() });
    let succeeded = 0;
    let lastError: unknown = null;
    for (let i = 0; i < campaign.stalled.length; i++) {
      const sub = campaign.stalled[i];
      try {
        await reprocess.mutateAsync({
          submission_id: sub.id,
          clip_url: sub.clip_url,
          platform: sub.platform,
          onStage: (stage) =>
            setReprocessProgress((prev) => (prev ? { ...prev, stage, done: i } : prev)),
        });
        succeeded += 1;
        setReprocessProgress((prev) => (prev ? { ...prev, done: i + 1 } : prev));
      } catch (error) {
        lastError = error;
      }
    }
    setReprocessingCampaign(null);
    setReprocessProgress(null);
    if (succeeded === campaign.stalled.length) {
      toast({ title: "Clips reprocessed", description: `${succeeded} stalled clip${succeeded === 1 ? "" : "s"} processed successfully.` });
    } else if (succeeded > 0) {
      toast({ title: "Partially reprocessed", description: `${succeeded} of ${campaign.stalled.length} clips processed.`, variant: "destructive" });
    } else {
      toast({ title: "Reprocessing failed", description: lastError instanceof Error ? lastError.message : "Could not reprocess the stalled clips.", variant: "destructive" });
    }
  };

  const campaignGroups = useMemo(() => {
    if (!submissions) return [];
    const grouped = new Map<string, CampaignGroup>();

    submissions.forEach((sub: Omit<Submission, "admin_notes">) => {
      const cid = sub.campaign_id;
      const cname = sub.campaign?.name || "Unknown Campaign";
      const cstatus = sub.campaign?.status || "active";

      if (!grouped.has(cid)) {
        grouped.set(cid, {
          campaign_id: cid,
          campaign_name: cname,
          campaign_status: cstatus,
          approved_count: 0,
          rejected_count: 0,
          pending_count: 0,
          total_views: 0,
          total_earnings: 0,
          total_clips: 0,
          stalled: [],
        });
      }

      const entry = grouped.get(cid)!;
      entry.total_clips += 1;
      entry.total_views += Number(sub.views || 0);
      entry.total_earnings += Number(sub.earnings || 0);

      if (sub.status === "approved" || sub.status === "paid") entry.approved_count += 1;
      else if (sub.status === "rejected") entry.rejected_count += 1;
      else if (sub.status === "pending") {
        entry.pending_count += 1;
        if (Number(sub.views || 0) === 0 && Number(sub.earnings || 0) === 0) {
          entry.stalled.push({ id: sub.id, clip_url: sub.clip_url, platform: sub.platform });
        }
      }
    });

    return Array.from(grouped.values()).sort((a, b) => b.total_earnings - a.total_earnings);
  }, [submissions]);

  const tabCounts = {
    all: campaignGroups.reduce((n, g) => n + g.total_clips, 0),
    pending: campaignGroups.reduce((n, g) => n + g.pending_count, 0),
    approved: campaignGroups.reduce((n, g) => n + g.approved_count, 0),
    rejected: campaignGroups.reduce((n, g) => n + g.rejected_count, 0),
  };
  const visibleGroups = campaignGroups.filter((g) =>
    tabFilter === "all"
      ? true
      : tabFilter === "pending" ? g.pending_count > 0
      : tabFilter === "approved" ? g.approved_count > 0
      : g.rejected_count > 0
  );

  const formatNumber = (num: number) => formatCompactNumber(num);

  const totalViews = campaignGroups.reduce((n, g) => n + g.total_views, 0);
  const totalEarnings = campaignGroups.reduce((n, g) => n + g.total_earnings, 0);

  return (
    <AppLayout atmosphere="bg-glow-dashboard">
      <div className="page-enter">
        <header className="page-header">
          <h1 className="page-header-title">My Submissions</h1>
          <p className="page-header-sub">
            {isLoading
              ? "Loading your clips…"
              : campaignGroups.length === 0
                ? "Every clip you submit shows up here, grouped by campaign, with its review status."
                : `${tabCounts.all} clip${tabCounts.all === 1 ? "" : "s"} across ${campaignGroups.length} campaign${campaignGroups.length === 1 ? "" : "s"} · ${formatNumber(totalViews)} views · $${totalEarnings.toFixed(2)} earned.`}
          </p>
        </header>

        {/* Status tabs — board My Submissions panel, live clip counts */}
        {!isLoading && campaignGroups.length > 0 && (
        <div className="mb-5 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filter submissions by status">
          {([
            { id: "all", label: "All" },
            { id: "pending", label: "In Review" },
            { id: "approved", label: "Approved" },
            { id: "rejected", label: "Rejected" },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={tabFilter === tab.id}
              onClick={() => setTabFilter(tab.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition-all duration-200 border ${
                tabFilter === tab.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-elevated text-muted-foreground border-line hover:text-foreground hover:border-line-highlight"
              }`}
            >
              {tab.label} ({tabCounts[tab.id]})
            </button>
          ))}
        </div>
        )}

        {isError ? (
          <ErrorState
            title="Couldn't load your submissions"
            message="Your clips couldn't be loaded. Check your connection and try again."
            onRetry={() => void refetch()}
          />
        ) : isLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
          </div>
        ) : campaignGroups.length === 0 ? (
          <div className="empty-state">
            <Film className="h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">No submissions yet</p>
            <p className="empty-state-copy">Pick a campaign, post your clip on TikTok, Instagram or YouTube, then paste the link on the campaign page. Your clips and their review status will live here.</p>
            <Button asChild className="mt-2 bg-gradient-primary hover:opacity-90 rounded-xl">
              <Link to="/campaigns">Browse Campaigns</Link>
            </Button>
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="empty-state">
            <Film className="h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">Nothing in this status</p>
            <p className="empty-state-copy">No clips in this group match the selected tab. Try another status above.</p>
            <Button variant="outline" onClick={() => setTabFilter("all")} className="mt-2 rounded-xl border-line-highlight">
              Show all clips
            </Button>
          </div>
        ) : (
          <div className="space-y-3 stagger-enter">
            {visibleGroups.map((campaign) => (
              <div key={campaign.campaign_id} className="space-y-2">
              <Link
                to={`/my-submissions/${campaign.campaign_id}`}
                className="block p-4 sm:p-5 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
              >
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="font-display font-bold">{campaign.campaign_name}</h4>
                    <span className={`text-xs capitalize ${
                      campaign.campaign_status === "active" ? "text-emerald-400" :
                      campaign.campaign_status === "completed" ? "text-muted-foreground" :
                      "text-yellow-400"
                    }`}>
                      {campaign.campaign_status}
                    </span>
                  </div>
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                </div>

                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="status status-success">
                    <CheckCircle className="h-4 w-4" /> {campaign.approved_count} approved
                  </span>
                  {campaign.rejected_count > 0 && (
                    <span className="status status-error">
                      <XCircle className="h-4 w-4" /> {campaign.rejected_count} rejected
                    </span>
                  )}
                  {campaign.pending_count > 0 && (
                    <span className="status status-warning">
                      <Clock className="h-4 w-4" /> {campaign.pending_count} in review
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-1 tabular-nums">
                    <Eye className="h-4 w-4 text-muted-foreground" />
                    {formatNumber(campaign.total_views)}
                  </span>
                  <span className="flex items-center gap-1 rounded-lg bg-platinum/10 px-2 py-1 text-platinum font-display font-bold tabular-nums">
                    <DollarSign className="h-4 w-4" />
                    ${campaign.total_earnings.toFixed(2)}
                  </span>
                </div>
              </Link>
              {campaign.stalled.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleReprocessStalled(campaign)}
                  disabled={reprocessingCampaign === campaign.campaign_id}
                  className="w-full rounded-xl border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/10 whitespace-normal h-auto min-h-9 py-2 text-center leading-snug"
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1 ${reprocessingCampaign === campaign.campaign_id ? "animate-spin" : ""}`} />
                  {reprocessingCampaign === campaign.campaign_id && reprocessProgress
                    ? `Reprocessing… ${reprocessProgress.stage === "fetching_views" ? "fetching views" : "processing"} clip ${Math.min(reprocessProgress.done + 1, reprocessProgress.total)} of ${reprocessProgress.total} · ${reprocessElapsed}s`
                    : reprocessingCampaign === campaign.campaign_id
                    ? "Reprocessing..."
                    : `Reprocess ${campaign.stalled.length} stalled clip${campaign.stalled.length === 1 ? "" : "s"}`}
                </Button>
              )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default MySubmissions;
