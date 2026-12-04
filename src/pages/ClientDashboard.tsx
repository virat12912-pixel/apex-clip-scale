import { AppLayout } from "@/components/app/AppLayout";
import { useAuth } from "@/hooks/useAuth";
import { useMyAssignedCampaigns } from "@/hooks/useCampaignAssignments";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
import { AlertCircle } from "lucide-react";
import { useState } from "react";
import { ClientCampaignWorkspace } from "@/components/client/ClientCampaignWorkspace";

const ClientDashboard = () => {
  const { profile } = useAuth();
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useMyAssignedCampaigns();
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  const activeCampaignId = selectedCampaignId || campaigns?.[0]?.id || null;

  return (
    <AppLayout title="Client Dashboard">
      {/* Welcome */}
      <div className="relative mb-8 p-5 sm:p-8 rounded-2xl bg-card/50 backdrop-blur-sm border border-primary/10 overflow-hidden">
        <div className="absolute top-0 right-0 w-56 h-56 sm:w-80 sm:h-80 bg-primary/8 rounded-full blur-[100px] -translate-y-1/2 translate-x-1/3 animate-pulse-glow" />
        <div className="relative">
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight mb-2">
            Welcome, <span className="text-gradient">{profile?.full_name?.split(" ")[0] || "there"}</span>
          </h2>
          <p className="text-muted-foreground/70 text-base sm:text-lg">
            Your campaign performance at a glance.
          </p>
        </div>
      </div>

      {campaignsError ? (
        <ErrorState
          title="Couldn't load campaigns"
          message="Your assigned campaigns couldn't be loaded. Check your connection and try again."
          onRetry={() => void refetchCampaigns()}
        />
      ) : campaignsLoading ? (
        <div className="space-y-4">
          {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
        </div>
      ) : !campaigns?.length ? (
        <EmptyState
          icon={AlertCircle}
          title="No campaigns assigned"
          description="Your brand application was approved — you're in. An Amplify admin will assign your first campaign, usually within one business day. Once assigned, it will appear here with its clips, views, and payout settings. There's nothing you need to do right now — just check back here, and your account manager will reach out if they need anything from you."
          variant="gradient"
        />
      ) : (
        <>
          {campaigns.length > 1 && (
            <div className="flex gap-2 mb-6 flex-wrap">
              {campaigns.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCampaignId(c.id)}
                  className={`px-4 py-2 min-h-[44px] rounded-xl text-sm font-medium transition-all duration-200 border ${
                    activeCampaignId === c.id
                      ? "bg-primary/10 text-primary border-primary/30"
                      : "bg-card/50 text-muted-foreground border-border/30 hover:bg-card/80"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {activeCampaignId && <ClientCampaignWorkspace campaignId={activeCampaignId} campaigns={campaigns} />}
        </>
      )}
    </AppLayout>
  );
};

export default ClientDashboard;
