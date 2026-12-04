import { Link } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useCampaigns } from "@/hooks/useCampaigns";
import { CampaignImage } from "@/components/campaigns/CampaignImage";
import { useAdminSubmissionCounts } from "@/hooks/useStats";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { ChevronRight, Film, Clock, CheckCircle } from "lucide-react";
import { useMemo } from "react";

const AdminSubmissions = () => {
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useCampaigns();
  // I-DB-04: per-campaign counts come from the server-side RPC, not
  // from fetching every submission row.
  const { data: counts } = useAdminSubmissionCounts();

  const campaignStats = useMemo(() => {
    const stats = new Map<string, { pending: number; approved: number; total: number }>();
    (counts || []).forEach((c) => {
      stats.set(c.campaign_id, { pending: c.pending, approved: c.approved, total: c.total });
    });
    return stats;
  }, [counts]);

  return (
    <AppLayout title="Manage Submissions">
      <div className="page-enter">
        <p className="text-muted-foreground mb-6">Select a campaign to review submissions</p>
        
        {campaignsError ? (
          <ErrorState
              title="Couldn't load campaigns"
              message="The campaign list couldn't be loaded. Check your connection and try again."
              onRetry={() => void refetchCampaigns()}
            />
        ) : campaignsLoading ? (
          <div className="space-y-4">
            {Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
          </div>
        ) : campaigns?.length === 0 ? (
          <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
            <Film className="h-10 w-10 mx-auto mb-2 opacity-50" />
            <p className="font-display">No campaigns found</p>
          </div>
        ) : (
          <div className="space-y-3 stagger-enter">
            {campaigns?.map((campaign) => {
              const stats = campaignStats.get(campaign.id) || { pending: 0, approved: 0, total: 0 };
              
              return (
                <Link
                  key={campaign.id}
                  to={`/admin/submissions/${campaign.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0">
                      {/* B-LOW-01: failed banner images fall back to a placeholder. */}
                      <CampaignImage imageUrl={campaign.image_url} name={campaign.name} className="w-12 h-12" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-bold truncate">{campaign.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {stats.total} submissions
                      </p>
                      {/* U-LOW-01: same-name campaigns (different ids)
                          disambiguate by creation date. */}
                      <p className="text-xs text-muted-foreground/80">
                        Created {campaign.created_at ? new Date(campaign.created_at).toLocaleDateString() : "—"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:gap-4 flex-wrap">
                    {stats.pending > 0 && (
                      <span className="px-3 py-1 rounded-lg text-xs bg-yellow-500/10 text-yellow-400 backdrop-blur-sm flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {stats.pending} pending
                      </span>
                    )}
                    {stats.approved > 0 && (
                      <span className="px-3 py-1 rounded-lg text-xs bg-emerald-500/10 text-emerald-400 backdrop-blur-sm flex items-center gap-1">
                        <CheckCircle className="h-3 w-3" />
                        {stats.approved} approved
                      </span>
                    )}
                    {/* I-DB-03: legacy over-budget spend is flagged visibly —
                        no money was clawed back and no wallet was changed;
                        honor vs reconcile is a business decision. */}
                    {Number(campaign.spent_budget) > Number(campaign.total_budget) && (
                      <span className="px-3 py-1 rounded-lg text-xs bg-destructive/10 text-destructive backdrop-blur-sm font-semibold">
                        Over budget (legacy)
                      </span>
                    )}
                    <span className={`px-3 py-1 rounded-lg text-xs capitalize backdrop-blur-sm ${
                      campaign.status === "active" ? "bg-emerald-500/10 text-emerald-400" :
                      campaign.status === "paused" ? "bg-yellow-500/10 text-yellow-400" :
                      "bg-secondary text-muted-foreground"
                    }`}>
                      {campaign.status}
                    </span>
                    <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminSubmissions;
