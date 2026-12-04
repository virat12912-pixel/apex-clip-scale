import { Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useAllSubmissions } from "@/hooks/useSubmissions";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronRight, Film, Clock, CheckCircle } from "lucide-react";
import { useMemo } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";

const AdminSubmissions = () => {
  const navigate = useNavigate();
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useCampaigns();
  const { data: submissions } = useAllSubmissions();

  const campaignStats = useMemo(() => {
    if (!submissions || !campaigns) return new Map();
    
    const stats = new Map<string, { pending: number; approved: number; total: number }>();
    
    submissions.forEach(sub => {
      const existing = stats.get(sub.campaign_id) || { pending: 0, approved: 0, total: 0 };
      existing.total += 1;
      if (sub.status === "pending") existing.pending += 1;
      if (sub.status === "approved" || sub.status === "paid") existing.approved += 1;
      stats.set(sub.campaign_id, existing);
    });
    
    return stats;
  }, [submissions, campaigns]);

  return (
    <AppLayout title="Manage Submissions">
      <div className="page-enter">
        <div className="page-header">
          <h1 className="page-header-title font-display">Manage Submissions</h1>
          <p className="page-header-sub">Select a campaign to review its creators' clips.</p>
        </div>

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
          <EmptyState
            icon={Film}
            title="No campaigns found"
            description="There are no campaigns with submissions to review yet."
            action={{ label: "Launch a campaign", onClick: () => navigate("/launch") }}
          />
        ) : (
          <div className="space-y-3 stagger-enter">
            {campaigns?.map((campaign) => {
              const stats = campaignStats.get(campaign.id) || { pending: 0, approved: 0, total: 0 };
              
              return (
                <Link
                  key={campaign.id}
                  to={`/admin/submissions/${campaign.id}`}
                  className="flex items-center justify-between p-5 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-4">
                    {campaign.image_url ? (
                      <img src={campaign.image_url} alt="" className="w-12 h-12 rounded-xl object-cover" />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-gradient-primary glow-primary-sm flex items-center justify-center text-lg font-bold text-primary-foreground">
                        {campaign.name.charAt(0)}
                      </div>
                    )}
                    <div>
                      <h3 className="font-display font-bold">{campaign.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {stats.total} submissions
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {stats.pending > 0 && (
                      <span className="status status-warning">
                        <span className="status-dot" />
                        <Clock className="h-3 w-3" />
                        {stats.pending} pending
                      </span>
                    )}
                    {stats.approved > 0 && (
                      <span className="status status-success">
                        <span className="status-dot" />
                        <CheckCircle className="h-3 w-3" />
                        {stats.approved} approved
                      </span>
                    )}
                    <span className={`status capitalize ${
                      campaign.status === "active" ? "status-success" :
                      campaign.status === "paused" ? "status-warning" :
                      "status-neutral"
                    }`}>
                      <span className="status-dot" />
                      {campaign.status}
                    </span>
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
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
