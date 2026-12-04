import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useUserProfile, useUserSubmissions } from "@/hooks/useAdminUsers";
import { useCampaign } from "@/hooks/useCampaigns";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { formatCompactNumber, formatCompactMoney } from "@/lib/formatNumber";
import { REFRESH_VIEWS_TIMEOUT_MS } from "@/lib/timeouts";
import { approveWithViews, type ApproveStage } from "@/lib/approveWithViews";
import { 
  ChevronRight, ExternalLink, Eye, Heart, MessageCircle, DollarSign,
  CheckCircle, XCircle, RefreshCw, Smartphone, Camera, Play, AlertCircle
} from "lucide-react";

const platformIcons: Record<string, React.ReactNode> = {
  tiktok: <Smartphone className="h-4 w-4" />,
  instagram: <Camera className="h-4 w-4" />,
  youtube: <Play className="h-4 w-4" />,
};

const AdminUserSubmissions = () => {
  const { campaignId, userId } = useParams<{ campaignId: string; userId: string }>();
  const { toast } = useToast();
  
  const { data: user, isLoading: userLoading, isError: userError, refetch: refetchUser } = useUserProfile(userId || "");
  const { data: submissions, isLoading: submissionsLoading, isError: submissionsError, refetch } = useUserSubmissions(userId || "", campaignId);
  const { data: campaign } = useCampaign(campaignId || "");

  // EARNING CAP: this creator's approved|paid earnings in this campaign.
  // Once they reach the cap, their pending clips are automatically capped
  // — the admin can no longer review/approve them (the accounting RPC
  // blocks the approve server-side too). Reject stays available: cleanup
  // must always be possible.
  const creatorCampaignEarnings = submissions
    ?.filter((s) => s.status === "approved" || s.status === "paid")
    .reduce((sum, s) => sum + Number(s.earnings || 0), 0) ?? 0;
  const creatorCapped =
    campaign?.earning_cap != null && creatorCampaignEarnings >= Number(campaign.earning_cap);
  
  const [processing, setProcessing] = useState<string | null>(null);
  // Auto-refresh on approve: which clip is mid-approve and which stage
  // it is in, so the button shows "Fetching views… Ns" instead of
  // spinning silently for 60–90s (B-ADMIN-03, same fix as Refresh).
  const [approveStage, setApproveStage] = useState<{ id: string; stage: ApproveStage } | null>(null);
  const [approveElapsed, setApproveElapsed] = useState(0);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  // B-ADMIN-03: elapsed time for the per-clip refresh (same slow fetch
  // as the global refresh — the button used to spin silently for 60–90s).
  const [refreshElapsed, setRefreshElapsed] = useState(0);
  // FRAUD-5: prior rejections for resubmitted clips, keyed by clip_key.
  // The reviewing admin must see the rejection history before approving
  // a resubmission, so it is shown by default on flagged rows below.
  const [rejectionHistory, setRejectionHistory] = useState<Record<string, { id: string; created_at: string; rejection_reason: string | null }[]>>({});

  useEffect(() => {
    if (!approveStage) return;
    const startedAt = Date.now();
    setApproveElapsed(0);
    const timer = window.setInterval(() => {
      setApproveElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [approveStage]);

  useEffect(() => {
    if (!refreshing) return;
    const startedAt = Date.now();
    setRefreshElapsed(0);
    const timer = window.setInterval(() => {
      setRefreshElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [refreshing]);

  // FRAUD-5: load the rejection history for any clip flagged as a
  // resubmission of a previously rejected video (same canonical clip_key).
  useEffect(() => {
    const flaggedKeys = [...new Set(
      (submissions as { clip_key?: string | null; has_prior_rejection?: boolean }[] | undefined ?? [])
        .filter((s) => s.has_prior_rejection && s.clip_key)
        .map((s) => s.clip_key as string),
    )];
    if (!userId || flaggedKeys.length === 0) return;
    let cancelled = false;
    supabase
      .from("submissions")
      .select("id, clip_key, rejection_reason, created_at")
      .eq("creator_id", userId)
      .eq("status", "rejected")
      .in("clip_key", flaggedKeys)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const byKey: Record<string, { id: string; created_at: string; rejection_reason: string | null }[]> = {};
        for (const row of data as { id: string; clip_key: string | null; rejection_reason: string | null; created_at: string }[]) {
          if (!row.clip_key) continue;
          (byKey[row.clip_key] ??= []).push({ id: row.id, created_at: row.created_at, rejection_reason: row.rejection_reason });
        }
        setRejectionHistory(byKey);
      });
    return () => { cancelled = true; };
  }, [submissions, userId]);

  const formatNumber = (num: number) => formatCompactNumber(num);

  // H-11: refresh through the refresh-views Edge Function
  // (accounting_clip "refresh"), which re-fetches metrics, recomputes
  // earnings (capped for approved clips), and never leaves a pending row
  // half-processed (views set, earnings untouched). Works for TikTok,
  // Instagram AND YouTube — the old "only TikTok and Instagram" rejection
  // is gone. Errors are surfaced, not swallowed.
  const handleRefreshViews = async (id: string) => {
    setRefreshing(id);
    try {
      const { data, error } = await supabase.functions.invoke("refresh-views", {
        body: { submission_id: id },
        // B-ADMIN-03: bounded like the global refresh — a slow fetch
        // reports a timeout with a retry instead of spinning forever.
        timeout: REFRESH_VIEWS_TIMEOUT_MS,
      });
      if (error) throw new Error((data as { error?: string } | null)?.error || error.message);
      if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
      const views = Number((data as { verified_views?: number } | null)?.verified_views ?? 0);
      const earnings = Number((data as { earnings?: number } | null)?.earnings ?? 0);
      toast({
        title: "Stats updated",
        description: views > 0
          ? `${views.toLocaleString()} views${earnings > 0 ? `, $${earnings.toFixed(2)} earnings` : ""}`
          : "Views refreshed",
      });
      refetch();
    } catch (error: unknown) {
      logError("AdminUserSubmissions:handleRefreshViews", error);
      const timedOut =
        error instanceof Error && /abort|timeout|timed out/i.test(`${error.name} ${error.message}`);
      toast({
        title: timedOut ? "Refresh timed out" : "Could not refresh views",
        description: timedOut
          ? `The refresh did not finish within ${Math.round(REFRESH_VIEWS_TIMEOUT_MS / 1000)}s. Please try again.`
          : mapErrorToUserMessage(error),
        variant: "destructive",
      });
    } finally {
      setRefreshing(null);
    }
  };

  // Auto-refresh on approve (Ramon, 2026-12-04): a clip with no verified
  // views is no longer hard-blocked. approveWithViews refreshes the views
  // first (same refresh-views ladder as the manual Refresh button) and
  // then approves with the refreshed views. If the refresh fails, the
  // approval never runs — the clip stays pending and the admin gets a
  // clear "could not fetch views, try again" message, never a silent
  // 0-view approval. The helper's messages are already user-facing, so
  // they are toasted verbatim (mapErrorToUserMessage would flatten them
  // to a generic "An error occurred").
  const handleApprove = async (id: string, views: number) => {
    setProcessing(id);
    setApproveStage({ id, stage: views > 0 ? "approving" : "fetching_views" });
    try {
      const result = await approveWithViews(id, views, {
        onStage: (stage) => setApproveStage({ id, stage }),
      });
      // Partial accept (earning cap / per-video max): the counted views
      // are the views actually paid for — show them when they differ
      // from the verified views, so the admin sees the cap binding.
      const countedNote =
        result.countedViews < result.verifiedViews
          ? ` (${result.countedViews.toLocaleString()} of ${result.verifiedViews.toLocaleString()} views counted — cap reached)`
          : result.refreshed
            ? ` (${result.verifiedViews.toLocaleString()} views fetched)`
            : "";
      toast({
        title: "Submission approved!",
        description: `Earnings calculated: $${result.earnings.toFixed(2)}${countedNote}`,
      });
      refetch();
    } catch (error: unknown) {
      logError("AdminUserSubmissions:handleApprove", error);
      toast({
        title: "Could not approve",
        description: error instanceof Error ? error.message : "Failed to approve submission",
        variant: "destructive",
      });
    } finally {
      setProcessing(null);
      setApproveStage(null);
    }
  };

  const handleReject = async (id: string, hasEarnings: boolean) => {
    setProcessing(id);
    try {
      const { data, error } = await supabase.functions.invoke("reject-submission", { body: { submission_id: id } });
      if (error) throw error;
      if (data?.error) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      const reversedAmount = parseFloat(data?.reversed_earnings || "0");
      if (reversedAmount > 0) {
        toast({ title: "Submission rejected", description: `$${reversedAmount.toFixed(2)} earnings reversed` });
      } else {
        toast({ title: "Submission rejected" });
      }
      refetch();
    } catch (error: unknown) {
      logError("AdminUserSubmissions:handleReject", error);
      toast({ title: "Error", description: mapErrorToUserMessage(error), variant: "destructive" });
    } finally {
      setProcessing(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "approved":
      case "paid":
        return <span className="px-2 py-1 rounded-lg text-xs bg-emerald-500/10 text-emerald-400 backdrop-blur-sm">{status}</span>;
      case "rejected":
        return <span className="px-2 py-1 rounded-lg text-xs bg-red-500/10 text-red-400 backdrop-blur-sm">{status}</span>;
      default:
        return <span className="px-2 py-1 rounded-lg text-xs bg-amber-500/10 text-amber-400 backdrop-blur-sm">{status}</span>;
    }
  };

  if (userLoading) {
    return <AppLayout title="User Submissions"><Skeleton className="h-96 rounded-2xl" /></AppLayout>;
  }

  // F-05: a failed fetch renders an error — a missing user and a failed
  // fetch are different things, and only the error gets a retry.
  if (userError || submissionsError) {
    return (
      <AppLayout title="User Submissions">
        <ErrorState
          title="Couldn't load these submissions"
          message="This user's profile or clips couldn't be loaded. Check your connection and try again."
          onRetry={() => { void refetchUser(); void refetch(); }}
        />
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout title="User Not Found">
        <div className="text-center py-16 page-enter">
          <AlertCircle className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
          <h3 className="text-lg font-display font-bold mb-2">User not found</h3>
        </div>
      </AppLayout>
    );
  }

  const totalViews = submissions?.reduce((sum, s) => sum + Number(s.views || 0), 0) || 0;
  const totalEarnings = submissions?.reduce((sum, s) => sum + Number(s.earnings || 0), 0) || 0;

  return (
    <AppLayout title={`${user.full_name || "User"}'s Submissions`}>
      <div className="max-w-4xl mx-auto page-enter">
        {/* Breadcrumb */}
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-muted-foreground mb-6 flex-wrap">
          <Link to="/admin/submissions" className="hover:text-foreground transition-colors">Campaigns</Link>
          <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4 flex-shrink-0" />
          <Link to={`/admin/submissions/${campaignId}`} className="hover:text-foreground transition-colors truncate max-w-[120px] sm:max-w-none">
            {campaign?.name}
          </Link>
          <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4 flex-shrink-0" />
          <span className="text-foreground font-display truncate max-w-[120px] sm:max-w-none">{user.full_name || user.email}</span>
        </div>

        {/* User Header */}
        <div className="p-4 sm:p-6 rounded-2xl bg-card/50 border border-border/30 mb-6">
          <div className="flex items-center gap-3 sm:gap-4 mb-4">
            <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-xl bg-gradient-primary glow-primary-sm flex items-center justify-center text-lg sm:text-xl font-bold text-primary-foreground overflow-hidden flex-shrink-0">
              {user.avatar_url ? (
                <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
              ) : (
                user.full_name?.charAt(0) || "?"
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-display font-bold truncate">{user.full_name || "Anonymous"}</h2>
              <p className="text-sm text-muted-foreground truncate">{user.email}</p>
            </div>
          </div>
          
          {/* P1-3: min-w-0 + truncate on every cell and compact money for
              earnings so no figure can wrap or clip in a ~100px column on a
              phone. The $ sign is in the text now, so the $ icon is dropped. */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4 pt-4 border-t border-border/30">
            <div className="text-center min-w-0">
              <div className="text-lg sm:text-2xl font-display font-bold truncate">{submissions?.length || 0}</div>
              <div className="text-xs sm:text-sm text-muted-foreground">Clips</div>
            </div>
            <div className="text-center min-w-0">
              <div className="text-lg sm:text-2xl font-display font-bold flex items-center justify-center gap-1 min-w-0">
                <Eye className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground shrink-0" />
                <span className="truncate">{formatNumber(totalViews)}</span>
              </div>
              <div className="text-xs sm:text-sm text-muted-foreground">Total Views</div>
            </div>
            <div className="text-center min-w-0">
              <div className="text-lg sm:text-2xl font-display font-bold text-primary truncate">{formatCompactMoney(totalEarnings)}</div>
              <div className="text-xs sm:text-sm text-muted-foreground">Earnings</div>
            </div>
          </div>
        </div>

        {/* Submissions List */}
        <h3 className="text-lg font-display font-bold mb-4">Clips</h3>

        {submissionsLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
          </div>
        ) : submissions?.length === 0 ? (
          <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
            No submissions for this campaign
          </div>
        ) : (
          <div className="space-y-4 stagger-enter">
            {submissions?.map((sub: {
              id: string;
              clip_url: string;
              clip_key: string | null;
              resubmission_count: number;
              has_prior_rejection: boolean;
              metrics_flagged: boolean;
              rejection_reason: string | null;
              platform: string;
              views: number | null;
              likes: number | null;
              comments: number | null;
              earnings: number | null;
              submitted_views: number | null;
              status: string;
              created_at: string;
            }) => {
              const currentViews = Number(sub.views) || Number(sub.submitted_views) || 0;
              const priorRejections = sub.clip_key ? (rejectionHistory[sub.clip_key] ?? []) : [];
              
              return (
                <div key={sub.id} className="p-4 sm:p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 transition-all duration-300">
                  <div className="flex items-start justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                      <span className={`p-1.5 sm:p-2 rounded-xl flex-shrink-0 ${
                        sub.status === "pending" 
                          ? "bg-amber-500/10 text-amber-400"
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
                          className="text-primary hover:underline flex items-center gap-1 font-display font-bold text-sm sm:text-base"
                        >
                          <ExternalLink className="h-3.5 w-3.5 flex-shrink-0" />
                          View Clip
                        </a>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-[200px] sm:max-w-md">
                          {sub.clip_url}
                        </p>
                      </div>
                    </div>
                    {getStatusBadge(sub.status)}
                  </div>

                  {/* FRAUD-5: resubmission flag — a clip resubmitted after a
                      prior rejection of the same video is flagged, not
                      blocked. FRAUD-8: a >3x views jump on refresh flags
                      the clip for review. Both badges sit next to the
                      status so the reviewer cannot miss them. */}
                  {(sub.resubmission_count > 0 || sub.has_prior_rejection || sub.metrics_flagged) && (
                    <div className="flex flex-wrap gap-2 mb-4">
                      {sub.resubmission_count > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/10 text-amber-400 text-xs font-semibold">
                          <AlertCircle className="h-3 w-3" />
                          Resubmitted ×{sub.resubmission_count}
                        </span>
                      )}
                      {sub.has_prior_rejection && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-red-500/10 text-red-400 text-xs font-semibold">
                          <AlertCircle className="h-3 w-3" />
                          Previously rejected
                        </span>
                      )}
                      {sub.metrics_flagged && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500/10 text-amber-400 text-xs font-semibold">
                          <AlertCircle className="h-3 w-3" />
                          Metrics spike — review before approving
                        </span>
                      )}
                    </div>
                  )}

                  {/* FRAUD-5: the rejection history is shown by default on
                      flagged rows — the reviewing admin must see why this
                      video was rejected before, not discover it after
                      approving. */}
                  {sub.has_prior_rejection && priorRejections.length > 0 && (
                    <div className="mb-4 p-3 rounded-xl bg-red-500/5 border border-red-500/20">
                      <p className="text-xs font-semibold text-red-400 mb-2">Prior rejections of this video</p>
                      <ul className="space-y-1.5">
                        {priorRejections.map((prev) => (
                          <li key={prev.id} className="text-xs text-muted-foreground">
                            {new Date(prev.created_at).toLocaleDateString()} at {new Date(prev.created_at).toLocaleTimeString()}
                            {prev.rejection_reason ? ` — ${prev.rejection_reason}` : " — no reason recorded"}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Stats Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 p-3 sm:p-4 rounded-xl bg-secondary/20 border border-border/15 mb-4">
                    <div className="text-center">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold">
                        <Eye className="h-4 w-4 text-muted-foreground" />
                        {currentViews.toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Views</div>
                    </div>
                    <div className="text-center">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold">
                        <Heart className="h-4 w-4 text-red-400" />
                        {Number(sub.likes || 0).toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Likes</div>
                    </div>
                    <div className="text-center">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold">
                        <MessageCircle className="h-4 w-4 text-muted-foreground" />
                        {Number(sub.comments || 0).toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Comments</div>
                    </div>
                    <div className="text-center">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold text-primary">
                        <DollarSign className="h-4 w-4" />
                        {Number(sub.earnings || 0).toFixed(2)}
                      </div>
                      <div className="text-xs text-muted-foreground">Earnings</div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {sub.status === "pending" && creatorCapped && (
                      <div className="w-full p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm">
                        <p className="font-medium text-amber-400">Capped — cannot be approved</p>
                        <p className="text-muted-foreground text-xs mt-1">
                          This creator has reached the ${Number(campaign?.earning_cap).toFixed(2)} earning cap for this campaign (${creatorCampaignEarnings.toFixed(2)} earned). Pending clips are blocked from review.
                        </p>
                      </div>
                    )}
                    {sub.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          className="bg-emerald-500 hover:bg-emerald-600 rounded-xl btn-shimmer text-xs sm:text-sm"
                          onClick={() => handleApprove(sub.id, currentViews)}
                          disabled={processing === sub.id || creatorCapped}
                        >
                          <CheckCircle className="h-3.5 w-3.5 mr-1" />
                          {creatorCapped
                            ? "Capped"
                            : processing === sub.id
                            ? approveStage?.stage === "fetching_views"
                              ? `Fetching views… ${approveElapsed}s`
                              : "Approving…"
                            : "Approve"}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          className="rounded-xl text-xs sm:text-sm"
                          onClick={() => handleReject(sub.id, Number(sub.earnings || 0) > 0)}
                          disabled={processing === sub.id}
                        >
                          <XCircle className="h-3.5 w-3.5 mr-1" />
                          {processing === sub.id ? "..." : "Reject"}
                        </Button>
                      </>
                    )}
                    
                    {sub.status === "approved" && (
                      <Button
                        size="sm"
                        variant="destructive"
                        className="rounded-xl text-xs sm:text-sm"
                        onClick={() => handleReject(sub.id, Number(sub.earnings || 0) > 0)}
                        disabled={processing === sub.id}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1" />
                        {processing === sub.id ? "..." : "Reject & Reverse"}
                      </Button>
                    )}
                    
                    {(sub.platform === "tiktok" || sub.platform === "instagram" || sub.platform === "youtube") && sub.status !== "rejected" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-xl border-border/30 text-xs sm:text-sm"
                        onClick={() => handleRefreshViews(sub.id)}
                        disabled={refreshing === sub.id}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 mr-1 ${refreshing === sub.id ? "animate-spin" : ""}`} />
                        {refreshing === sub.id ? `Refreshing… ${refreshElapsed}s` : "Refresh"}
                      </Button>
                    )}
                  </div>

                  <div className="text-xs text-muted-foreground mt-3">
                    Submitted {new Date(sub.created_at).toLocaleDateString()} at {new Date(sub.created_at).toLocaleTimeString()}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminUserSubmissions;
