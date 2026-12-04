import { useParams, Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useCampaign } from "@/hooks/useCampaigns";
import { useCampaignParticipants } from "@/hooks/useAdminUsers";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
import { 
  ChevronRight, 
  Users, 
  Eye, 
  DollarSign,
  CheckCircle,
  XCircle,
  Clock
} from "lucide-react";

const AdminCampaignSubmissions = () => {
  const { campaignId } = useParams<{ campaignId: string }>();
  const navigate = useNavigate();
  const { data: campaign, isLoading: campaignLoading, isError: campaignError, refetch: refetchCampaign } = useCampaign(campaignId || "");
  const { data: participants, isLoading: participantsLoading, isError: participantsError, refetch: refetchParticipants } = useCampaignParticipants(campaignId || "");

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

  if (campaignLoading) {
    return (
      <AppLayout title="Campaign Submissions">
        <Skeleton className="h-96 rounded-2xl" />
      </AppLayout>
    );
  }

  if (campaignError) {
    return (
      <AppLayout title="Campaign Submissions">
        <ErrorState
          title="Couldn't load this campaign"
          message="The campaign details couldn't be loaded. Check your connection and try again."
          onRetry={() => void refetchCampaign()}
        />
      </AppLayout>
    );
  }

  return (
    <AppLayout title={campaign?.name || "Campaign Submissions"}>
      <div className="page-enter">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-6">
          <Link to="/admin/submissions" className="hover:text-foreground transition-colors">Campaigns</Link>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground font-display">{campaign?.name}</span>
        </div>

        {/* Campaign Stats */}
        {campaign && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6 stagger-enter">
            <div className="p-4 rounded-2xl bg-elevated border border-line hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
              <div className="text-sm text-muted-foreground">Total Budget</div>
              <div className="text-xl font-display font-bold">${Number(campaign.total_budget).toFixed(0)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-elevated border border-line hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
              <div className="text-sm text-muted-foreground">Spent</div>
              <div className="text-xl font-display font-bold text-primary">${Number(campaign.spent_budget).toFixed(2)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-elevated border border-line col-span-2 sm:col-span-1">
              <div className="text-sm text-muted-foreground">Status</div>
              <div className={`text-xl font-display font-bold capitalize ${
                campaign.status === "active" ? "text-emerald-400" :
                campaign.status === "paused" ? "text-yellow-400" :
                "text-muted-foreground"
              }`}>
                {campaign.status}
              </div>
            </div>
          </div>
        )}

        {/* Participants */}
        <h3 className="text-lg font-display font-bold mb-4 flex items-center gap-2">
          <Users className="h-5 w-5" />
          Participants ({participants?.length || 0})
        </h3>

        {participantsError ? (
          <ErrorState
            title="Couldn't load participants"
            message="This campaign's participants couldn't be loaded. Check your connection and try again."
            onRetry={() => void refetchParticipants()}
          />
        ) : participantsLoading ? (
          <div className="space-y-4">
            {Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
          </div>
        ) : participants?.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No participants in this campaign"
            description="No creators have submitted clips to this campaign yet."
            action={{ label: "Back to campaigns", onClick: () => navigate("/admin/submissions") }}
          />
        ) : (
          <div className="space-y-3 stagger-enter">
            {participants?.map((participant) => (
              <Link
                key={participant.creator_id}
                to={`/admin/submissions/${campaignId}/user/${participant.creator_id}`}
                className="block p-4 sm:p-5 rounded-2xl bg-elevated border border-line hover:border-line-highlight hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
              >
                <div className="flex items-center gap-3 sm:gap-4">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-primary glow-primary-sm flex items-center justify-center text-base sm:text-lg font-bold text-primary-foreground overflow-hidden flex-shrink-0">
                    {participant.avatar_url ? (
                      <img src={participant.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      participant.full_name?.charAt(0) || "?"
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-display font-bold truncate">{participant.full_name || "Anonymous"}</h3>
                    <p className="text-sm text-muted-foreground truncate">{participant.email}</p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-muted-foreground flex-shrink-0 hidden sm:block" />
                </div>

                <div className="mt-3 pt-3 border-t border-line-subtle flex flex-wrap items-center gap-3 text-sm">
                  <span className="flex items-center gap-1 text-emerald-400" title="Approved">
                    <CheckCircle className="h-4 w-4" />
                    {participant.approved_count || 0}
                  </span>
                  <span className="flex items-center gap-1 text-red-400" title="Rejected">
                    <XCircle className="h-4 w-4" />
                    {participant.rejected_count || 0}
                  </span>
                  <span className="flex items-center gap-1 text-yellow-400" title="Pending">
                    <Clock className="h-4 w-4" />
                    {participant.pending_count || 0}
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <Eye className="h-4 w-4 text-muted-foreground" />
                    {formatNumber(participant.total_views)}
                  </span>
                  <span className="flex items-center gap-1 text-primary font-display font-bold">
                    <DollarSign className="h-4 w-4" />
                    ${participant.total_earnings.toFixed(2)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminCampaignSubmissions;
