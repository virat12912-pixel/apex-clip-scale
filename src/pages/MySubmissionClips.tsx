import { useParams, Link } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useMySubmissions, useDeleteSubmission } from "@/hooks/useSubmissions";
import { useCampaign } from "@/hooks/useCampaigns";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { useMemo, useState } from "react";
// Radix toast (P1-6): Sonner was removed from the app — `sonner.tsx`
// is deleted and `toast` comes from the Radix `use-toast` module.
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import {
  ChevronRight,
  ExternalLink,
  Eye,
  Heart,
  MessageCircle,
  DollarSign,
  Smartphone,
  Camera,
  Play,
  Film,
  Trash2,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const platformIcons: Record<string, React.ReactNode> = {
  tiktok: <Smartphone className="h-5 w-5" />,
  instagram: <Camera className="h-5 w-5" />,
  youtube: <Play className="h-5 w-5" />,
};

const platformLabels: Record<string, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
};

const MySubmissionClips = () => {
  const { campaignId } = useParams<{ campaignId: string }>();
  const { data: allSubmissions, isLoading, isError, refetch } = useMySubmissions();
  const { data: campaign, isError: campaignError, refetch: refetchCampaign } = useCampaign(campaignId || "");
  const deleteSubmission = useDeleteSubmission();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [tabFilter, setTabFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  const submissions = useMemo(() => {
    if (!allSubmissions || !campaignId) return [];
    return allSubmissions.filter((s) => s.campaign_id === campaignId);
  }, [allSubmissions, campaignId]);

  // Live clip counts per status tab.
  const tabCounts = {
    all: submissions.length,
    pending: submissions.filter((s) => s.status === "pending").length,
    approved: submissions.filter((s) => s.status === "approved" || s.status === "paid").length,
    rejected: submissions.filter((s) => s.status === "rejected").length,
  };
  const visibleSubmissions = submissions.filter((s) =>
    tabFilter === "all"
      ? true
      : tabFilter === "pending" ? s.status === "pending"
      : tabFilter === "approved" ? s.status === "approved" || s.status === "paid"
      : s.status === "rejected"
  );
  const totalViews = submissions.reduce((n, s) => n + Number(s.views || 0), 0);
  const totalEarnings = submissions.reduce((n, s) => n + Number(s.earnings || 0), 0);

  const getStatusBadge = (status: string) => {
    if (status === "approved" || status === "paid")
      return <span className="status status-success"><span className="status-dot" />{status === "paid" ? "Paid" : "Approved"}</span>;
    if (status === "rejected")
      return <span className="status status-error"><span className="status-dot" />Rejected</span>;
    return <span className="status status-warning"><span className="status-dot" />In review</span>;
  };

  const handleDelete = () => {
    if (!deleteId) return;
    deleteSubmission.mutate(deleteId, {
      onSuccess: () => {
        toast({ title: "Clip removed" });
        setDeleteId(null);
      },
      onError: () => {
        toast({ title: "Failed to remove clip", variant: "destructive" });
        setDeleteId(null);
      },
    });
  };

  return (
    <AppLayout atmosphere="bg-glow-dashboard">
      <div className="max-w-4xl mx-auto page-enter">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
          <Link to="/my-submissions" className="hover:text-foreground transition-colors">My Submissions</Link>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground font-display">{campaign?.name || "Campaign"}</span>
        </nav>

        <header className="page-header">
          <h1 className="page-header-title">{campaign?.name || "Submissions"}</h1>
          <p className="page-header-sub">
            {isLoading
              ? "Loading your clips…"
              : submissions.length === 0
                ? "Clips you submit to this campaign will appear here."
                : `${submissions.length} clip${submissions.length === 1 ? "" : "s"} · ${totalViews.toLocaleString()} views · $${totalEarnings.toFixed(2)} earned.`}
          </p>
          <div className="page-header-actions">
            <Button variant="outline" asChild className="rounded-xl border-line-highlight">
              <Link to={`/campaigns/${campaignId}`}>Submit another clip</Link>
            </Button>
          </div>
        </header>

        {/* Status tabs with live counts */}
        {!isLoading && submissions.length > 0 && (
          <div className="mb-5 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filter clips by status">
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
                    : "bg-elevated text-muted-foreground border-line hover:text-foreground hover:border-line-highlight"
                }`}
              >
                {tab.label} ({tabCounts[tab.id]})
              </button>
            ))}
          </div>
        )}

        {isError || campaignError ? (
          <ErrorState
            title="Couldn't load your clips"
            message="Your clips for this campaign couldn't be loaded — this may be a connection problem, not an empty campaign."
            onRetry={() => { void refetch(); void refetchCampaign(); }}
          />
        ) : isLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
          </div>
        ) : submissions.length === 0 ? (
          <div className="empty-state">
            <Film className="h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">No clips for this campaign yet</p>
            <p className="empty-state-copy">You have not submitted any clips to {campaign?.name || "this campaign"}. Post your clip, then paste its link on the campaign page.</p>
            <Button asChild className="mt-2 bg-gradient-primary hover:opacity-90 rounded-xl">
              <Link to={`/campaigns/${campaignId}`}>Go to campaign</Link>
            </Button>
          </div>
        ) : visibleSubmissions.length === 0 ? (
          <div className="empty-state">
            <Film className="h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">Nothing in this status</p>
            <p className="empty-state-copy">No clips in this campaign match the selected tab. Try another status above.</p>
            <Button variant="outline" onClick={() => setTabFilter("all")} className="mt-2 rounded-xl border-line-highlight">
              Show all clips
            </Button>
          </div>
        ) : (
          <div className="space-y-4 stagger-enter">
            {visibleSubmissions.map((sub) => (
              <article key={sub.id} className="p-4 sm:p-5 rounded-2xl bg-elevated border border-line hover:border-line-highlight transition-all duration-300">
                <div className="flex items-start justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Platform tile — submissions carry no thumbnail image,
                        so the platform mark stands in for the clip visual. */}
                    <span className={`p-3 rounded-xl flex-shrink-0 ${
                      sub.status === "pending"
                        ? "bg-yellow-500/10 text-yellow-400"
                        : sub.status === "approved" || sub.status === "paid"
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-red-500/10 text-red-400"
                    }`}>
                      {platformIcons[sub.platform]}
                    </span>
                    <div className="min-w-0">
                      <a
                        href={sub.clip_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline flex items-center gap-1.5 font-display font-bold text-sm sm:text-base"
                      >
                        <ExternalLink className="h-3.5 w-3.5 flex-shrink-0" />
                        Clip on {platformLabels[sub.platform] || sub.platform}
                      </a>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-[200px] sm:max-w-md">
                        {sub.clip_url}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {getStatusBadge(sub.status)}
                    <button
                      onClick={() => setDeleteId(sub.id)}
                      aria-label={`Remove clip on ${platformLabels[sub.platform] || sub.platform}`}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                      title="Remove clip"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Stats Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 p-3 sm:p-4 rounded-xl bg-secondary/20 border border-border/15">
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold tabular-nums">
                      <Eye className="h-4 w-4 text-muted-foreground" />
                      {Number(sub.views || 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-muted-foreground">Views</div>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold tabular-nums">
                      <Heart className="h-4 w-4 text-red-400" />
                      {Number(sub.likes || 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-muted-foreground">Likes</div>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold tabular-nums">
                      <MessageCircle className="h-4 w-4 text-blue-400" />
                      {Number(sub.comments || 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-muted-foreground">Comments</div>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold text-primary tabular-nums">
                      <DollarSign className="h-4 w-4" />
                      {Number(sub.earnings || 0).toFixed(2)}
                    </div>
                    <div className="text-xs text-muted-foreground">Earnings</div>
                  </div>
                </div>

                <div className="text-xs text-muted-foreground mt-3">
                  Submitted {new Date(sub.created_at).toLocaleDateString()} at {new Date(sub.created_at).toLocaleTimeString()}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this clip?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove this submission. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteSubmission.isPending ? "Removing..." : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
};

export default MySubmissionClips;
