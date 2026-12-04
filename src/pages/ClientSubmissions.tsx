import { Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useMyAssignedCampaigns } from "@/hooks/useCampaignAssignments";
import { useCampaignSubmissions } from "@/hooks/useSubmissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ChevronRight, Film, Clock, CheckCircle } from "lucide-react";
import { useMemo } from "react";
import type { Database } from "@/integrations/supabase/types";

const ClientSubmissions = () => {
  const { data: campaigns, isLoading: campaignsLoading } = useMyAssignedCampaigns();
  const navigate = useNavigate();

  return (
    <AppLayout title="Manage Submissions" atmosphere="bg-glow-dashboard">
      <div className="page-enter">
        <div className="page-header">
          <p className="type-eyebrow">Review queue</p>
          <h1 className="page-header-title">Manage Submissions</h1>
          <p className="page-header-sub">Select a campaign to review its clips — approve the ones that performed, reject the ones that did not.</p>
        </div>

        {campaignsLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
          </div>
        ) : !campaigns?.length ? (
          <div className="empty-state">
            <Film className="h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">No campaigns assigned</p>
            <p className="empty-state-copy">
              Your account has no campaigns to review yet. Ask your account manager for an assignment, or browse live campaigns in the meantime.
            </p>
            <Button onClick={() => navigate("/campaigns")} variant="outline" size="sm" className="mt-2 rounded-xl border-line">
              Browse campaigns
            </Button>
          </div>
        ) : (
          <div className="space-y-3 stagger-enter">
            {campaigns.map((campaign) => (
              <CampaignRow key={campaign.id} campaign={campaign} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

function CampaignRow({ campaign }: { campaign: Database["public"]["Tables"]["campaigns"]["Row"] }) {
  const { data: submissions } = useCampaignSubmissions(campaign.id);

  const stats = useMemo(() => {
    if (!submissions) return { pending: 0, approved: 0, total: 0 };
    let pending = 0, approved = 0;
    submissions.forEach((s) => {
      if (s.status === "pending") pending++;
      if (s.status === "approved" || s.status === "paid") approved++;
    });
    return { pending, approved, total: submissions.length };
  }, [submissions]);

  return (
    <Link
      to={`/client/submissions/${campaign.id}`}
      className="campaign-card flex items-center justify-between gap-4 p-5"
    >
      <div className="flex items-center gap-4 min-w-0">
        {campaign.image_url ? (
          <img src={campaign.image_url} alt="" className="w-12 h-12 rounded-xl object-cover flex-shrink-0" />
        ) : (
          <div className="w-12 h-12 rounded-xl bg-gradient-primary glow-primary-sm flex items-center justify-center text-lg font-bold text-primary-foreground flex-shrink-0">
            {campaign.name.charAt(0)}
          </div>
        )}
        <div className="min-w-0">
          <h3 className="font-display font-bold truncate">{campaign.name}</h3>
          <p className="text-sm text-ink-muted">{stats.total} submission{stats.total !== 1 ? "s" : ""}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
        {stats.pending > 0 && (
          <span className="status status-warning">
            <Clock className="h-3 w-3" />
            {stats.pending} pending
          </span>
        )}
        {stats.approved > 0 && (
          <span className="status status-success">
            <CheckCircle className="h-3 w-3" />
            {stats.approved} approved
          </span>
        )}
        <span className={`status ${
          campaign.status === "active" ? "status-success" :
          campaign.status === "paused" ? "status-warning" :
          "status-neutral"
        }`}>
          <span className="status-dot" />
          <span className="capitalize">{campaign.status}</span>
        </span>
        <ChevronRight className="h-5 w-5 text-ink-muted" />
      </div>
    </Link>
  );
}

export default ClientSubmissions;
