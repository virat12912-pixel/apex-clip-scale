/**
 * Browse Campaigns — the signed-in feed. Same DiscoverFeed as the
 * home page, inside the app layout, with admin status tabs on top.
 */
import { useState } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCampaigns, type CampaignStatus } from "@/hooks/useCampaigns";
import { useAuth } from "@/hooks/useAuth";
import { DiscoverFeed } from "@/components/campaigns/DiscoverFeed";
import { DEMO_CAMPAIGNS, DEMO_MODE } from "@/lib/demo";

const Campaigns = () => {
  const { role } = useAuth();
  const isAdmin = role === "admin";

  const [statusFilter, setStatusFilter] = useState<CampaignStatus | "all">("active");

  // In the public demo preview there is no backend, so the page reads
  // the labelled demo campaigns instead of querying Supabase.
  const { data: liveCampaigns, isLoading, isError, refetch } = useCampaigns({
    status: statusFilter,
    enabled: !DEMO_MODE,
  });

  const sourceCampaigns = DEMO_MODE ? DEMO_CAMPAIGNS : (liveCampaigns ?? []);

  const headerExtra = (
    <div className="mb-6">
      <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as CampaignStatus | "all")}>
        <TabsList className="border border-white/10 bg-white/[0.04]">
          <TabsTrigger value="active" className="data-[state=active]:bg-white data-[state=active]:text-black">
            Active
          </TabsTrigger>
          <TabsTrigger value="completed" className="data-[state=active]:bg-white data-[state=active]:text-black">
            Completed
          </TabsTrigger>
          {isAdmin && (
            <>
              <TabsTrigger value="paused" className="data-[state=active]:bg-white data-[state=active]:text-black">
                Paused
              </TabsTrigger>
              <TabsTrigger value="private" className="data-[state=active]:bg-white data-[state=active]:text-black">
                Private
              </TabsTrigger>
              <TabsTrigger value="all" className="data-[state=active]:bg-white data-[state=active]:text-black">
                All
              </TabsTrigger>
            </>
          )}
        </TabsList>
      </Tabs>
    </div>
  );

  return (
    <AppLayout title="Browse Campaigns">
      <DiscoverFeed
        campaigns={sourceCampaigns}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        demoBanner={DEMO_MODE}
        headerExtra={headerExtra}
      />
    </AppLayout>
  );
};

export default Campaigns;
