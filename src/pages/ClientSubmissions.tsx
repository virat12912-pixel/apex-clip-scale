import { Link } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { CampaignImage } from "@/components/campaigns/CampaignImage";
import { useMyAssignedCampaigns } from "@/hooks/useCampaignAssignments";
import { useCampaignSubmissions } from "@/hooks/useSubmissions";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/empty-state";
import { ChevronRight, Film, Clock, CheckCircle } from "lucide-react";
import { useMemo } from "react";
import type { Database } from "@/integrations/supabase/types";

const ClientSubmissions = () => {
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useMyAssignedCampaigns();

  return (
    <AppLayout title="Manage Submissions">
      <div className="page-enter">
        <p className="text-muted-foreground mb-6">Select a campaign to review submissions</p>

        {campaignsError ? (
          <ErrorState
              title="Couldn't load campaigns"
              message="Your assigned campaigns couldn't be loaded. Check your connection and try again."
              onRetry={() => void refetchCampaigns()}
            />
        ) : campaignsLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
          </div>
        ) : !campaigns?.length ? (
          <EmptyState
            icon={Film}
            title="No campaigns assigned"
            description="No campaigns have been assigned to you yet. An Amplify admin assigns campaigns to your brand account — usually within one business day of approval. Once assigned, new submissions will show up here for review."
            variant="gradient"
          />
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
      className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
    >
      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
        <div className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0">
          {/* U-HIGH-01: failed banner images fall back to a placeholder
              instead of a broken thumbnail. */}
          <CampaignImage imageUrl={campaign.image_url} name={campaign.name} className="w-12 h-12" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display font-bold truncate">{campaign.name}</h3>
          <p className="text-sm text-muted-foreground">{stats.total} submissions</p>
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
        <span className={`px-3 py-1 rounded-lg text-xs capitalize backdrop-blur-sm ${
          campaign.status === "active" ? "bg-emerald-500/10 text-emerald-400" :
          campaign.status === "paused" ? "bg-yellow-500/10 text-yellow-400" :
          "bg-secondary text-muted-foreground"
        }`}>
          {campaign.status}
        </span>
        <ChevronRight className="h-5 w-5 text-muted-foreground" />
      </div>
    </Link>
  );
}

export default ClientSubmissions;
