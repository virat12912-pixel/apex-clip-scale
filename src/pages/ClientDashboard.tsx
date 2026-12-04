import { Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useAuth } from "@/hooks/useAuth";
import { useMyAssignedCampaigns } from "@/hooks/useCampaignAssignments";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { AlertCircle, ChevronRight, FileText, Settings, User, Users } from "lucide-react";
import { useState } from "react";
import { ClientCampaignWorkspace } from "@/components/client/ClientCampaignWorkspace";
import { ClientBalanceSection } from "@/components/dashboard/ClientBalanceSection";

/** Foundation section head for the dashboard-level sections (billing, settings). */
function DashSectionHead({ n, eyebrow, title, copy }: { n: string; eyebrow: string; title: string; copy?: string }) {
  return (
    <div className="mb-5">
      <p className="type-eyebrow">{n} · {eyebrow}</p>
      <h2 className="type-section-title mt-1">{title}</h2>
      {copy && <p className="type-caption text-ink-muted mt-1 max-w-2xl">{copy}</p>}
    </div>
  );
}

const ClientDashboard = () => {
  const { profile } = useAuth();
  const { data: campaigns, isLoading: campaignsLoading } = useMyAssignedCampaigns();
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const navigate = useNavigate();

  const activeCampaignId = selectedCampaignId || campaigns?.[0]?.id || null;

  return (
    <AppLayout title="Client Dashboard" atmosphere="bg-glow-dashboard">
      {/* Welcome — brushed-metal banner */}
      <div className="relative mb-8 p-6 sm:p-8 rounded-2xl bg-glow-dashboard border border-line effect-metal-frame texture-brushed overflow-hidden">
        <div className="relative">
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight mb-2">
            Welcome, <span className="text-gradient">{profile?.full_name?.split(" ")[0] || "there"}</span>
          </h2>
          <p className="text-muted-foreground text-base sm:text-lg">
            Your campaign performance at a glance.
          </p>
        </div>
      </div>

      {campaignsLoading ? (
        <div className="space-y-4">
          {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
        </div>
      ) : !campaigns?.length ? (
        <EmptyState
          icon={AlertCircle}
          title="No campaigns assigned"
          description="Your account hasn't been assigned any campaigns yet. Contact your account manager for setup, or browse live campaigns in the meantime."
          variant="gradient"
          action={{ label: "Browse campaigns", onClick: () => navigate("/campaigns") }}
        />
      ) : (
        <>
          {campaigns.length > 1 && (
            <div className="flex gap-2 mb-6 flex-wrap" role="tablist" aria-label="Campaigns">
              {campaigns.map((c) => (
                <button
                  key={c.id}
                  role="tab"
                  aria-selected={activeCampaignId === c.id}
                  onClick={() => setSelectedCampaignId(c.id)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 border ${
                    activeCampaignId === c.id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-elevated text-ink-secondary border-line hover:border-line-highlight hover:text-ink"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          <h2 className="section-header font-display text-lg font-bold mb-4">Campaign Performance</h2>
          {activeCampaignId && <ClientCampaignWorkspace campaignId={activeCampaignId} campaigns={campaigns} />}
        </>
      )}

      {/* ─── 09 · Billing and payouts ─── */}
      <section className="mt-12">
        <DashSectionHead
          n="09"
          eyebrow="Billing and payouts"
          title="Balance & top-ups"
          copy="Your account balance funds every campaign. Top-up requests go to an admin for approval."
        />
        <ClientBalanceSection />
      </section>

      {/* ─── 10 · Settings ─── */}
      <section className="mt-12">
        <DashSectionHead
          n="10"
          eyebrow="Settings"
          title="Workspace settings"
          copy="Account, profile and connected social accounts for this brand workspace."
        />
        <div className="data-panel">
          <div className="data-panel-body data-panel-body--flush">
            <div className="divide-y divide-line-subtle">
              <Link to="/settings" className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors">
                <span className="p-2 rounded-lg bg-raised text-ink-secondary">
                  <Settings className="h-4 w-4" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">Settings</span>
                  <span className="block text-xs text-ink-muted">Notifications, security and preferences</span>
                </span>
                <ChevronRight className="h-5 w-5 text-ink-muted flex-shrink-0" />
              </Link>
              <Link to="/profile" className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors">
                <span className="p-2 rounded-lg bg-raised text-ink-secondary">
                  <User className="h-4 w-4" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">Profile</span>
                  <span className="block text-xs text-ink-muted">Display name, handle and bio</span>
                </span>
                <ChevronRight className="h-5 w-5 text-ink-muted flex-shrink-0" />
              </Link>
              <Link to="/social-accounts" className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors">
                <span className="p-2 rounded-lg bg-raised text-ink-secondary">
                  <Users className="h-4 w-4" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">Connected accounts</span>
                  <span className="block text-xs text-ink-muted">Verify the social accounts your clips post from</span>
                </span>
                <ChevronRight className="h-5 w-5 text-ink-muted flex-shrink-0" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Manage submissions shortcut */}
      <div className="mt-8">
        <Button asChild variant="outline" className="rounded-xl border-line">
          <Link to="/client/submissions">
            <FileText className="h-4 w-4 mr-2" />
            Manage submissions
          </Link>
        </Button>
      </div>
    </AppLayout>
  );
};

export default ClientDashboard;
