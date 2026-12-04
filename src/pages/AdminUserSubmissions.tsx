import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { useUserProfile, useUserSubmissions } from "@/hooks/useAdminUsers";
import { useCampaign } from "@/hooks/useCampaigns";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/ErrorState";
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
  const navigate = useNavigate();

  const { data: user, isLoading: userLoading, isError: userError, refetch: refetchUser } = useUserProfile(userId || "");
  const { data: submissions, isLoading: submissionsLoading, isError: submissionsError, refetch } = useUserSubmissions(userId || "", campaignId);
  const { data: campaign } = useCampaign(campaignId || "");
  
  const [processing, setProcessing] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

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
      toast({ title: "Could not refresh views", description: mapErrorToUserMessage(error), variant: "destructive" });
    } finally {
      setRefreshing(null);
    }
  };

  const handleApprove = async (id: string, views: number) => {
    if (views <= 0) {
      toast({ title: "No views available", description: "Please refresh views first before approving", variant: "destructive" });
      return;
    }
    setProcessing(id);
    try {
      const { data, error } = await supabase.functions.invoke("calculate-earnings", { body: { submission_id: id, verified_views: views } });
      if (error) throw error;
      if (data?.error) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      toast({ title: "Submission approved!", description: `Earnings calculated: $${data.earnings}` });
      refetch();
    } catch (error: unknown) {
      logError("AdminUserSubmissions:handleApprove", error);
      toast({ title: "Error", description: mapErrorToUserMessage(error), variant: "destructive" });
    } finally {
      setProcessing(null);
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
        return <span className="status status-success"><span className="status-dot" />{status}</span>;
      case "rejected":
        return <span className="status status-error"><span className="status-dot" />{status}</span>;
      default:
        return <span className="status status-warning"><span className="status-dot" />{status}</span>;
    }
  };

  if (userLoading) {
    return <AppLayout title="User Submissions"><Skeleton className="h-96 rounded-2xl" /></AppLayout>;
  }

  if (userError) {
    return (
      <AppLayout title="User Submissions">
        <ErrorState
          title="Couldn't load this user"
          message="The user's profile couldn't be loaded. Check your connection and try again."
          onRetry={() => void refetchUser()}
        />
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout title="User Not Found">
        <div className="empty-state page-enter">
          <AlertCircle className="h-12 w-12 text-ink-muted" />
          <h3 className="empty-state-title">User not found</h3>
          <p className="empty-state-copy">This user may have been deleted, or the link is out of date.</p>
          <Button asChild>
            <Link to="/admin/submissions">Back to submissions</Link>
          </Button>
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
        <div className="p-4 sm:p-6 rounded-2xl bg-elevated border border-line mb-6">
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
          
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4 pt-4 border-t border-line-subtle">
            <div className="text-center min-w-0">
              <div className="text-lg sm:text-2xl font-display font-bold truncate">{submissions?.length || 0}</div>
              <div className="text-xs sm:text-sm text-muted-foreground">Clips</div>
            </div>
            <div className="text-center min-w-0">
              <div className="text-lg sm:text-2xl font-display font-bold truncate flex items-center justify-center gap-1">
                <Eye className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground" />
                {formatNumber(totalViews)}
              </div>
              <div className="text-xs sm:text-sm text-muted-foreground">Total Views</div>
            </div>
            <div className="text-center min-w-0">
              <div className="text-lg sm:text-2xl font-display font-bold text-primary truncate flex items-center justify-center gap-1">
                <DollarSign className="h-4 w-4 sm:h-5 sm:w-5" />
                {totalEarnings.toFixed(2)}
              </div>
              <div className="text-xs sm:text-sm text-muted-foreground">Earnings</div>
            </div>
          </div>
        </div>

        {/* Submissions List */}
        <h3 className="text-lg font-display font-bold mb-4">Clips</h3>

        {submissionsError ? (
          <ErrorState
            title="Couldn't load submissions"
            message="This user's clips couldn't be loaded. Check your connection and try again."
            onRetry={() => void refetch()}
          />
        ) : submissionsLoading ? (
          <div className="space-y-4">
            {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
          </div>
        ) : submissions?.length === 0 ? (
          <EmptyState
            icon={Eye}
            title="No submissions for this campaign"
            description="This creator hasn't submitted any clips to this campaign yet."
            action={{ label: "Back to participants", onClick: () => navigate(`/admin/submissions/${campaignId}`) }}
          />
        ) : (
          <div className="space-y-4 stagger-enter">
            {submissions?.map((sub: {
              id: string;
              clip_url: string;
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
              
              return (
                <div key={sub.id} className="p-4 sm:p-5 rounded-2xl bg-elevated border border-line hover:border-line-highlight transition-all duration-300">
                  <div className="flex items-start justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                      <span className={`p-1.5 sm:p-2 rounded-xl flex-shrink-0 ${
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

                  {/* Stats Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 p-3 sm:p-4 rounded-xl bg-raised border border-line-subtle mb-4">
                    <div className="text-center min-w-0">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold">
                        <Eye className="h-4 w-4 text-muted-foreground" />
                        {currentViews.toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Views</div>
                    </div>
                    <div className="text-center min-w-0">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold">
                        <Heart className="h-4 w-4 text-red-400" />
                        {Number(sub.likes || 0).toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Likes</div>
                    </div>
                    <div className="text-center min-w-0">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold">
                        <MessageCircle className="h-4 w-4 text-blue-400" />
                        {Number(sub.comments || 0).toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Comments</div>
                    </div>
                    <div className="text-center min-w-0">
                      <div className="flex items-center justify-center gap-1 text-sm sm:text-lg font-display font-bold text-primary">
                        <DollarSign className="h-4 w-4" />
                        {Number(sub.earnings || 0).toFixed(2)}
                      </div>
                      <div className="text-xs text-muted-foreground">Earnings</div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {sub.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          className="bg-emerald-500 hover:bg-emerald-600 rounded-xl btn-shimmer text-xs sm:text-sm"
                          onClick={() => handleApprove(sub.id, currentViews)}
                          disabled={processing === sub.id}
                        >
                          <CheckCircle className="h-3.5 w-3.5 mr-1" />
                          {processing === sub.id ? "..." : "Approve"}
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
                        className="rounded-xl border-line text-xs sm:text-sm"
                        onClick={() => handleRefreshViews(sub.id)}
                        disabled={refreshing === sub.id}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 mr-1 ${refreshing === sub.id ? "animate-spin" : ""}`} />
                        Refresh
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
