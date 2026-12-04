import { useParams, Link } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useCampaign } from "@/hooks/useCampaigns";
import { useClientCampaignParticipants } from "@/hooks/useClientSubmissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  ChevronRight,
  Users,
  Eye,
  DollarSign,
  CheckCircle,
  XCircle,
  Clock,
} from "lucide-react";

const ClientCampaignSubmissions = () => {
  const { campaignId } = useParams<{ campaignId: string }>();
  const { data: campaign, isLoading: campaignLoading } = useCampaign(campaignId || "");
  const { data: participants, isLoading: participantsLoading } = useClientCampaignParticipants(campaignId || "");

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

  if (campaignLoading) {
    return (
      <AppLayout title="Campaign Submissions" atmosphere="bg-glow-dashboard">
        <Skeleton className="h-96 rounded-2xl" />
      </AppLayout>
    );
  }

  return (
    <AppLayout title={campaign?.name || "Campaign Submissions"} atmosphere="bg-glow-dashboard">
      <div className="page-enter">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-6 overflow-x-auto">
          <Link to="/client/submissions" className="hover:text-foreground transition-colors whitespace-nowrap">Campaigns</Link>
          <ChevronRight className="h-4 w-4 flex-shrink-0" />
          <span className="text-foreground font-display truncate">{campaign?.name}</span>
        </div>

        {/* Campaign Stats */}
        {campaign && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 stagger-enter">
            <div className="data-panel">
              <div className="data-panel-body">
                <div className="metric">
                  <span className="metric-label">Total Budget</span>
                  <span className="metric-value metric-value--sm">${Number(campaign.total_budget).toFixed(0)}</span>
                </div>
              </div>
            </div>
            <div className="data-panel">
              <div className="data-panel-body">
                <div className="metric">
                  <span className="metric-label">Spent</span>
                  <span className="metric-value metric-value--sm">${Number(campaign.spent_budget).toFixed(2)}</span>
                </div>
              </div>
            </div>
            <div className="data-panel">
              <div className="data-panel-body">
                <div className="metric">
                  <span className="metric-label">Status</span>
                  <span className={`metric-value metric-value--sm capitalize ${
                    campaign.status === "active" ? "text-emerald-400" :
                    campaign.status === "paused" ? "text-yellow-400" :
                    "text-ink-muted"
                  }`}>
                    {campaign.status}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Participants */}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="type-eyebrow">Creator activity</p>
            <h3 className="type-section-title mt-1 flex items-center gap-2">
              <Users className="h-5 w-5 text-ink-muted" />
              Participants ({participants?.length || 0})
            </h3>
          </div>
          {campaignId && (
            <Button asChild variant="outline" size="sm" className="rounded-xl border-line">
              <Link to={`/campaigns/${campaignId}`}>View campaign</Link>
            </Button>
          )}
        </div>

        {participantsLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
          </div>
        ) : participants?.length === 0 ? (
          <div className="empty-state">
            <Users className="h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">No participants in this campaign</p>
            <p className="empty-state-copy">
              No creators have submitted clips yet. Once they do, each creator shows up here with their clips, views and earnings.
            </p>
            {campaignId && (
              <Button asChild variant="outline" size="sm" className="mt-2 rounded-xl border-line">
                <Link to={`/campaigns/${campaignId}`}>View campaign</Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-3 stagger-enter">
            {participants?.map((participant) => (
              <Link
                key={participant.creator_id}
                to={`/client/submissions/${campaignId}/user/${participant.creator_id}`}
                className="campaign-card block p-4 sm:p-5"
              >
                <div className="flex items-center gap-3 mb-3 sm:mb-0">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-primary glow-primary-sm flex items-center justify-center text-base sm:text-lg font-bold text-primary-foreground overflow-hidden flex-shrink-0">
                    {participant.avatar_url ? (
                      <img src={participant.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      participant.full_name?.charAt(0) || "?"
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display font-bold truncate">{participant.full_name || "Anonymous"}</h3>
                    <p className="text-sm text-ink-muted truncate">{participant.email}</p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-ink-muted flex-shrink-0 hidden sm:block" />
                </div>

                <div className="flex items-center justify-between mt-3 pt-3 border-t border-line-subtle sm:border-0 sm:pt-0 sm:mt-0">
                  <div className="flex items-center gap-3 text-sm">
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
                  </div>

                  <div className="text-right">
                    <div className="flex items-center justify-end gap-1 text-sm">
                      <Eye className="h-4 w-4 text-ink-muted" />
                      <span className="font-medium">{formatNumber(participant.total_views)}</span>
                    </div>
                    <div className="flex items-center justify-end gap-1 text-sm text-primary">
                      <DollarSign className="h-4 w-4" />
                      <span className="font-display font-bold">${participant.total_earnings.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default ClientCampaignSubmissions;
