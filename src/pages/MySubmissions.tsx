import { AppLayout } from "@/components/app/AppLayout";
import { useMySubmissions, useReprocessSubmission, type Submission } from "@/hooks/useSubmissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/ui/empty-state";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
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
  const { data: submissions, isLoading } = useMySubmissions();
  const reprocess = useReprocessSubmission();
  const { toast } = useToast();
  const [reprocessingCampaign, setReprocessingCampaign] = useState<string | null>(null);
  // Board My Submissions panel: All / In Review / Approved / Rejected.
  // Groups hold mixed statuses, so a tab keeps the groups that have at
  // least one clip in that state; the counts are clip counts.
  const [tabFilter, setTabFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  // Reprocess every stalled clip in a campaign group, one at a time, and
  // report how many succeeded instead of failing silently.
  const handleReprocessStalled = async (campaign: CampaignGroup) => {
    if (reprocessingCampaign || campaign.stalled.length === 0) return;
    setReprocessingCampaign(campaign.campaign_id);
    let succeeded = 0;
    let lastError: unknown = null;
    for (const sub of campaign.stalled) {
      try {
        await reprocess.mutateAsync({
          submission_id: sub.id,
          clip_url: sub.clip_url,
          platform: sub.platform,
        });
        succeeded += 1;
      } catch (error) {
        lastError = error;
      }
    }
    setReprocessingCampaign(null);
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

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

  return (
    <AppLayout title="My Submissions">
      <div className="page-enter">
        {/* Campaign List */}
        <h3 className="text-lg font-display font-bold mb-4 flex items-center gap-2">
          <Film className="h-5 w-5 text-primary" />
          Campaigns ({campaignGroups.length})
        </h3>

        {/* Status tabs — board My Submissions panel */}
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
                  : "bg-matte text-muted-foreground border-border/30 hover:text-foreground hover:border-platinum/30"
              }`}
            >
              {tab.label} ({tabCounts[tab.id]})
            </button>
          ))}
        </div>
        )}

        {isLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
          </div>
        ) : campaignGroups.length === 0 ? (
          <EmptyState
            icon={Film}
            title="No submissions yet"
            description="Submit clips to campaigns to see them here"
            variant="gradient"
            action={{ label: "Browse Campaigns", onClick: () => window.location.href = "/campaigns" }}
          />
        ) : (
          <div className="space-y-3 stagger-enter">
            {visibleGroups.map((campaign) => (
              <div key={campaign.campaign_id} className="space-y-2">
              <Link
                to={`/my-submissions/${campaign.campaign_id}`}
                className="block p-4 sm:p-5 rounded-2xl bg-matte border border-steel effect-metal-frame hover:border-platinum/30 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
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
                  <span className="flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-400">
                    <CheckCircle className="h-4 w-4" /> {campaign.approved_count} approved
                  </span>
                  {campaign.rejected_count > 0 && (
                    <span className="flex items-center gap-1 rounded-lg bg-red-500/10 px-2 py-1 text-xs font-semibold text-red-400">
                      <XCircle className="h-4 w-4" /> {campaign.rejected_count} rejected
                    </span>
                  )}
                  {campaign.pending_count > 0 && (
                    <span className="flex items-center gap-1 rounded-lg bg-yellow-500/10 px-2 py-1 text-xs font-semibold text-yellow-400">
                      <Clock className="h-4 w-4" /> {campaign.pending_count} in review
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-1">
                    <Eye className="h-4 w-4 text-muted-foreground" />
                    {formatNumber(campaign.total_views)}
                  </span>
                  <span className="flex items-center gap-1 rounded-lg bg-platinum/10 px-2 py-1 text-platinum font-display font-bold">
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
                  className="w-full rounded-xl border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/10"
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1 ${reprocessingCampaign === campaign.campaign_id ? "animate-spin" : ""}`} />
                  {reprocessingCampaign === campaign.campaign_id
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
