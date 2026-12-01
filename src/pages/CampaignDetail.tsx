import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { CampaignLeaderboard } from "@/components/campaigns/CampaignLeaderboard";
import { CampaignExportButton } from "@/components/campaigns/CampaignExportButton";
import { FinalSubmissionForm } from "@/components/campaigns/FinalSubmissionForm";
import { useFinalSubmission } from "@/hooks/useFinalSubmissions";
import { useCampaignAnalytics } from "@/hooks/useCampaignAnalytics";
import { ViewsChart } from "@/components/dashboard/ViewsChart";
import { 
  ArrowLeft,
  DollarSign, 
  Eye, 
  Users,
  CheckCircle,
  XCircle,
  AlertCircle,
  Plus,
  X,
  ExternalLink,
  Pause,
  Trash2,
  Smartphone,
  Camera,
  Play,
  Trophy,
  BarChart3
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useCampaign, useUpdateCampaign } from "@/hooks/useCampaigns";
import { useCreateSubmission, useCampaignSubmissions } from "@/hooks/useSubmissions";
import { useDeleteCampaign } from "@/hooks/useCampaignActions";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { useAuth } from "@/hooks/useAuth";
import { useMySocialAccounts } from "@/hooks/useSocialAccounts";
import { Database } from "@/integrations/supabase/types";
import { validateClipUrl, SocialPlatform } from "@/lib/urlValidation";
import { formatCompact, formatMoney, formatRate, payForViews, timeLeft } from "@/lib/demoMarket";
import { tweenNumber } from "@/lib/motion";

type PlatformType = Database["public"]["Enums"]["platform_type"];

const platformIcons: Record<string, React.ReactNode> = {
  tiktok: <Smartphone className="h-4 w-4" />,
  instagram: <Camera className="h-4 w-4" />,
  youtube: <Play className="h-4 w-4" />,
};

const CampaignDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { role, user } = useAuth();
  const { data: socialAccounts } = useMySocialAccounts();
  const { data: campaign, isLoading, isError: campaignError, refetch } = useCampaign(id || "");
  const { data: submissions } = useCampaignSubmissions(id || "");
  const { data: finalSubmission, isLoading: isFinalSubmissionLoading } = useFinalSubmission(id || "");
  const { data: analyticsData } = useCampaignAnalytics(id, 30);
  const createSubmission = useCreateSubmission();
  const updateCampaign = useUpdateCampaign();
  const deleteCampaign = useDeleteCampaign();

  const [clipUrls, setClipUrls] = useState<string[]>([""]);
  const [urlErrors, setUrlErrors] = useState<(string | null)[]>([null]);
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformType>("tiktok");
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  // F-20: per-clip progress while submitting, and the per-clip outcome
  // list afterwards (one bad clip no longer fails the whole batch).
  const [submitProgress, setSubmitProgress] = useState<{ done: number; total: number } | null>(null);
  const [submitResults, setSubmitResults] = useState<import("@/hooks/useSubmissions").ClipSubmitResult[] | null>(null);

  // H-24: default the platform to the campaign's first platform once it
  // loads — hardcoding TikTok validated YouTube-only campaigns against
  // TikTok rules. Only set on first load per campaign so a user's own
  // platform choice isn't reset by refetches.
  const platformInitForRef = useRef<string | null>(null);
  useEffect(() => {
    if (campaign && platformInitForRef.current !== campaign.id) {
      platformInitForRef.current = campaign.id;
      if (campaign.platforms?.length) {
        setSelectedPlatform(campaign.platforms[0]);
      }
    }
  }, [campaign]);

  // v4: the headline rate counts up when the campaign loads.
  const rateRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (campaign && rateRef.current) {
      tweenNumber(rateRef.current, Number(campaign.rate_value), (n) => `$${n.toFixed(2)}`);
    }
  }, [campaign]);

  const hasPlatforms = (campaign?.platforms?.length ?? 0) > 0;

  // F-07: verification is required for EVERY platform, including
  // YouTube — useCreateSubmission rejects unverified YouTube clips after
  // the (slow) view fetch. The UI now says so up front.
  const isVerificationRequired = selectedPlatform === "tiktok" || selectedPlatform === "instagram" || selectedPlatform === "youtube";
  const hasVerifiedSocialAccount = !isVerificationRequired
    ? true
    : (socialAccounts?.some((a) => a.platform === selectedPlatform && a.verified) ?? false);

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

  const addClipUrl = () => {
    setClipUrls([...clipUrls, ""]);
    setUrlErrors([...urlErrors, null]);
  };

  const removeClipUrl = (index: number) => {
    setClipUrls(clipUrls.filter((_, i) => i !== index));
    setUrlErrors(urlErrors.filter((_, i) => i !== index));
  };

  const updateClipUrl = (index: number, value: string) => {
    const newUrls = [...clipUrls];
    newUrls[index] = value;
    setClipUrls(newUrls);
    
    const newErrors = [...urlErrors];
    if (value.trim()) {
      newErrors[index] = validateClipUrl(value, selectedPlatform as SocialPlatform);
    } else {
      newErrors[index] = null;
    }
    setUrlErrors(newErrors);
  };

  const handleSubmit = async () => {
    const validUrls = clipUrls.filter(url => url.trim() !== "");

    if (isVerificationRequired && !hasVerifiedSocialAccount) {
      toast({
        title: "Verification required",
        description: `Please verify your ${selectedPlatform} account before submitting clips.`,
        variant: "destructive",
      });
      return;
    }
    
    if (validUrls.length === 0) {
      toast({
        title: "No clips to submit",
        description: "Please add at least one clip URL",
        variant: "destructive",
      });
      return;
    }

    const validationErrors = validUrls.map(url => validateClipUrl(url, selectedPlatform as SocialPlatform));
    const hasErrors = validationErrors.some(error => error !== null);
    
    if (hasErrors) {
      toast({
        title: "Invalid URLs",
        description: "Please fix the invalid URLs before submitting",
        variant: "destructive",
      });
      return;
    }

    if (!agreeToTerms) {
      toast({
        title: "Agreement required",
        description: "Please agree to the campaign requirements",
        variant: "destructive",
      });
      return;
    }

    setSubmitResults(null);
    setSubmitProgress({ done: 0, total: validUrls.length });
    try {
      const result = await createSubmission.mutateAsync({
        submissions: validUrls.map(url => ({
          campaign_id: id!,
          clip_url: url.trim(),
          platform: selectedPlatform,
        })),
        verifiedAccounts: (socialAccounts || []).map(a => ({
          platform: a.platform,
          username: a.username,
          verified: a.verified,
        })),
        onProgress: (done, total) => setSubmitProgress({ done, total }),
      });

      // F-20: show the per-clip outcome — submitted / failed (with the
      // reason) / saved-but-unprocessed — instead of one blanket toast.
      setSubmitResults(result.results);
      const okCount = result.results.filter((r) => r.status === "submitted").length;
      const failCount = result.results.length - okCount;
      toast({
        title: failCount === 0 ? "Clips submitted!" : `${okCount} clip(s) submitted, ${failCount} need attention`,
        description: failCount === 0
          ? `${okCount} clip(s) submitted successfully`
          : "See the per-clip status below — fix the failed clips and resubmit only those.",
        variant: failCount === 0 ? "default" : "destructive",
      });

      setClipUrls([""]);
      setAgreeToTerms(false);
      refetch();
    } catch (error: unknown) {
      toast({
        title: "Submission failed",
        description: error instanceof Error ? error.message : "Something went wrong",
        variant: "destructive",
      });
    } finally {
      setSubmitProgress(null);
    }
  };

  const handleStatusChange = async (status: "active" | "paused" | "completed") => {
    try {
      await updateCampaign.mutateAsync({ id: id!, status });
      toast({ title: `Campaign ${status}` });
      refetch();
    } catch (error: unknown) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Something went wrong", variant: "destructive" });
    }
  };

  // F-17: review actions on the campaign page itself — brands/admins no
  // longer have to leave the campaign to review clips. Same server paths
  // as AdminUserSubmissions (calculate-earnings / reject-submission).
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const handleReviewApprove = async (submissionId: string, views: number) => {
    if (views <= 0) {
      toast({ title: "No views available", description: "Refresh the clip's views first before approving.", variant: "destructive" });
      return;
    }
    setReviewingId(submissionId);
    try {
      const { data, error } = await supabase.functions.invoke("calculate-earnings", { body: { submission_id: submissionId, verified_views: views } });
      if (error) throw error;
      if (data?.error) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      toast({ title: "Submission approved!", description: `Earnings calculated: $${data.earnings}` });
      refetch();
    } catch (error: unknown) {
      logError("CampaignDetail:handleReviewApprove", error);
      toast({ title: "Error", description: mapErrorToUserMessage(error), variant: "destructive" });
    } finally {
      setReviewingId(null);
    }
  };

  const handleReviewReject = async (submissionId: string) => {
    if (!rejectReason.trim()) {
      toast({ title: "Reason required", description: "Please provide a reason for rejection.", variant: "destructive" });
      return;
    }
    setReviewingId(submissionId);
    try {
      const { data, error } = await supabase.functions.invoke("reject-submission", { body: { submission_id: submissionId, reason: rejectReason.trim() } });
      if (error) throw error;
      if (data?.error) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      const reversedAmount = parseFloat(data?.reversed_earnings || "0");
      toast({ title: "Submission rejected", description: reversedAmount > 0 ? `$${reversedAmount.toFixed(2)} earnings reversed` : undefined });
      setRejectTarget(null);
      setRejectReason("");
      refetch();
    } catch (error: unknown) {
      logError("CampaignDetail:handleReviewReject", error);
      toast({ title: "Error", description: "Failed to reject submission", variant: "destructive" });
    } finally {
      setReviewingId(null);
    }
  };

  // F-28: campaign delete reports per-batch progress in the dialog.
  const [deleteProgress, setDeleteProgress] = useState<{ deleted: number; total: number } | null>(null);
  const handleDelete = async () => {
    setDeleteProgress({ deleted: 0, total: 0 });
    try {
      await deleteCampaign.mutateAsync({ id: id!, onProgress: (deleted, total) => setDeleteProgress({ deleted, total }) });
      toast({ title: "Campaign deleted" });
      navigate("/campaigns");
    } catch (error: unknown) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Something went wrong", variant: "destructive" });
    } finally {
      setDeleteProgress(null);
    }
  };

  if (isLoading) {
    return (
      <AppLayout title="Campaign Details">
        <Skeleton className="h-96" />
      </AppLayout>
    );
  }

  // F-12: a fetch/RLS/network failure is NOT "Campaign not found" —
  // it gets the real error state with a retry; only a successful fetch
  // that returns no row renders "not found".
  if (campaignError) {
    return (
      <AppLayout title="Campaign Details">
        <ErrorState
          title="Couldn't load this campaign"
          message="The campaign couldn't be loaded — this may be a connection problem or a permissions issue, not a missing campaign."
          onRetry={() => void refetch()}
        />
      </AppLayout>
    );
  }

  if (!campaign) {
    return (
      <AppLayout title="Campaign Not Found">
        <div className="text-center py-16">
          <AlertCircle className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
          <h3 className="text-lg font-semibold mb-2">Campaign not found</h3>
          <Button asChild>
            <Link to="/campaigns">Browse Campaigns</Link>
          </Button>
        </div>
      </AppLayout>
    );
  }

  const isActive = campaign.status === "active";
  const budgetRemaining = Number(campaign.total_budget) - Number(campaign.spent_budget);
  const budgetUsagePercent = Math.min((Number(campaign.spent_budget) / Number(campaign.total_budget)) * 100, 100);
  const displayBudgetUsagePercent = budgetUsagePercent > 0 && budgetUsagePercent < 1 ? 1 : budgetUsagePercent;
  const isBudgetExhausted = budgetRemaining <= 0;
  const isOwner = user?.id === campaign.created_by;
  const canManage = isOwner || role === "admin";
  const trackedViews = submissions?.reduce((sum, s) => sum + Number(s.views || 0), 0) || 0;
  const isCreatorOrClipper = role === "creator" || role === "clipper";
  const isCompletedCreatorView = isCreatorOrClipper && campaign.status === "completed";
  const isFinalSubmissionApproved = finalSubmission?.status === "approved" || finalSubmission?.status === "paid";
  const hasFinalSubmission = !!finalSubmission;
  // Check if this creator has any submissions in this campaign
  const hasSubmittedClips = submissions?.some((s) => s.creator_id === user?.id) ?? false;
  // Show form only if campaign completed AND no final submission exists yet AND creator has submitted clips
  const shouldShowFinalSubmissionOnly = isCompletedCreatorView && !hasFinalSubmission && hasSubmittedClips;
  // Show locked submission view if submitted but not yet approved (or rejected)
  const shouldShowLockedView = isCompletedCreatorView && hasFinalSubmission && !isFinalSubmissionApproved;

  if (isCompletedCreatorView && isFinalSubmissionLoading) {
    return (
      <AppLayout title={campaign.name}>
        <Skeleton className="h-80" />
      </AppLayout>
    );
  }

  if (shouldShowFinalSubmissionOnly) {
    return (
      <AppLayout title={campaign.name}>
        <div className="mb-6">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate("/campaigns")}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaigns
          </Button>
        </div>

        <div className="max-w-3xl">
          <FinalSubmissionForm
            campaignId={id || ""}
            campaignStatus={campaign.status}
            trackedViews={trackedViews}
          />
        </div>
      </AppLayout>
    );
  }

  // Show locked view (submitted/under_review/rejected) with status banner
  if (shouldShowLockedView) {
    return (
      <AppLayout title={campaign.name}>
        <div className="mb-6">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate("/campaigns")}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaigns
          </Button>
        </div>

        <div className="max-w-3xl">
          <FinalSubmissionForm
            campaignId={id || ""}
            campaignStatus={campaign.status}
            trackedViews={trackedViews}
          />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title={campaign.name}>
      {/* Back + manage */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/campaigns")}
          className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to market
        </Button>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <CampaignExportButton
              campaignId={campaign.id}
              campaignName={campaign.name}
              size="sm"
            />
            {campaign.status === "active" && (
              <Button size="sm" variant="outline" onClick={() => handleStatusChange("paused")} className="rounded-sm">
                <Pause className="h-4 w-4 mr-1" />
                Pause
              </Button>
            )}
            {campaign.status === "paused" && (
              <Button size="sm" variant="outline" onClick={() => handleStatusChange("active")} className="rounded-sm">
                <Play className="h-4 w-4 mr-1" />
                Resume
              </Button>
            )}
            {campaign.status === "completed" && role === "admin" && (
              <Button size="sm" variant="outline" onClick={() => handleStatusChange("active")} className="rounded-sm">
                <Play className="h-4 w-4 mr-1" />
                Reactivate
              </Button>
            )}
            {(campaign.status === "active" || campaign.status === "paused") && (
              <Button size="sm" variant="outline" onClick={() => handleStatusChange("completed")} className="rounded-sm">
                <CheckCircle className="h-4 w-4 mr-1" />
                End Campaign
              </Button>
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="destructive" className="rounded-sm">
                  <Trash2 className="h-4 w-4 mr-1" />
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete Campaign?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This action cannot be undone. All submissions will also be deleted.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  {deleteProgress && deleteProgress.total > 0 && (
                    <p className="text-xs text-muted-foreground mt-2">
                      Deleting clips… {deleteProgress.deleted} of {deleteProgress.total}
                    </p>
                  )}
                  <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive/90">
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
      </div>

      {/* Rate band — the campaign as a market row, blown up */}
      <div className="mb-6 border-y border-border/60 py-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-primary">
              <span className={`v4-live-dot inline-block h-2 w-2 rounded-full ${isActive ? "bg-primary" : "bg-amber-400"}`} />
              {isActive ? "Live" : campaign.status} · {timeLeft(campaign)}
              {campaign.niche && <span className="text-muted-foreground">· {campaign.niche}</span>}
            </p>
            <h1 className="mt-3 font-display text-4xl font-semibold uppercase leading-[0.95] tracking-wide text-foreground sm:text-5xl">
              {campaign.name}
            </h1>
            {campaign.platforms && campaign.platforms.length > 0 && (
              <div className="mt-4 flex gap-2">
                {campaign.platforms.map((platform) => (
                  <span
                    key={platform}
                    className="flex items-center gap-2 rounded-sm border border-border bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground"
                  >
                    {platformIcons[platform]} {platform}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="text-left sm:text-right">
            <span ref={rateRef} className="v4-nums block font-display text-6xl font-semibold leading-none text-primary sm:text-7xl">
              ${Number(campaign.rate_value).toFixed(2)}
            </span>
            <span className="mt-2 block font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              per {formatCompact(campaign.rate_unit)} verified views
            </span>
          </div>
        </div>

        <div className="mt-7 flex justify-between font-mono text-xs text-muted-foreground">
          <span>
            <span className="v4-nums text-foreground">{formatMoney(Number(campaign.spent_budget))}</span> spent
          </span>
          <span>
            <span className="v4-nums text-primary">{formatMoney(budgetRemaining)}</span> left of{" "}
            <span className="v4-nums text-foreground">{formatMoney(Number(campaign.total_budget))}</span>
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full transition-all duration-700 ${isBudgetExhausted ? "bg-red-500" : "bg-primary"}`}
            style={{ width: `${displayBudgetUsagePercent}%` }}
          />
        </div>
      </div>

      {/* Paused / budget-exhausted notices */}
      {isCreatorOrClipper && campaign.status === "paused" && (
        <div className="mb-6 flex items-center gap-3 rounded-sm border border-amber-500/30 bg-amber-500/10 p-4">
          <Pause className="h-6 w-6 shrink-0 text-amber-400" />
          <div>
            <h3 className="font-display text-lg font-semibold uppercase tracking-wide text-amber-400">Campaign Paused</h3>
            <p className="text-sm text-muted-foreground">
              This campaign is currently paused and not accepting new submissions.
            </p>
          </div>
        </div>
      )}
      {isCreatorOrClipper && isBudgetExhausted && campaign.status !== "completed" && (
        <div className="mb-6 flex items-center gap-3 rounded-sm border border-amber-500/30 bg-amber-500/10 p-4">
          <AlertCircle className="h-6 w-6 shrink-0 text-amber-400" />
          <div>
            <h3 className="font-display text-lg font-semibold uppercase tracking-wide text-amber-400">Budget Exhausted</h3>
            <p className="text-sm text-muted-foreground">
              This campaign has reached its budget limit and is no longer accepting submissions.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          {/* Brief */}
          <section className="rounded-sm border border-border/60 bg-card/40 p-6">
            <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">The brief</p>
            <p className="text-[15px] leading-relaxed text-foreground/85">
              {campaign.description || "No description provided"}
            </p>
            {campaign.requirements && (
              <div className="mt-5 border-t border-border/40 pt-5">
                <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">Requirements</p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {campaign.requirements}
                </p>
              </div>
            )}
            {campaign.required_hashtags?.length ? (
              <p className="mt-4 font-mono text-xs text-muted-foreground">
                Required tags: <span className="text-foreground">{campaign.required_hashtags.join(" ")}</span>
              </p>
            ) : null}
          </section>

          {/* Tabs: submit / leaderboard / analytics */}
          <Tabs defaultValue={isActive ? "submit" : "leaderboard"} className="w-full">
            <TabsList className={`mb-4 grid w-full rounded-sm bg-white/[0.04] ${isActive && !canManage ? "grid-cols-2" : isActive && canManage ? "grid-cols-3" : canManage ? "grid-cols-2" : "grid-cols-1"}`}>
              {isActive && (
                <TabsTrigger value="submit" className="flex items-center gap-2 rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">
                  <Plus className="h-4 w-4" />
                  Submit Clips
                </TabsTrigger>
              )}
              <TabsTrigger value="leaderboard" className="flex items-center gap-2 rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">
                <Trophy className="h-4 w-4" />
                Leaderboard
              </TabsTrigger>
              {canManage && (
                <TabsTrigger value="analytics" className="flex items-center gap-2 rounded-sm font-mono text-[11px] uppercase tracking-[0.14em]">
                  <BarChart3 className="h-4 w-4" />
                  Analytics
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="submit" className="space-y-6">
              {isCreatorOrClipper && isActive && !isBudgetExhausted && !hasPlatforms && (
                <div className="flex items-center gap-3 rounded-sm border border-border/60 bg-white/[0.03] p-5">
                  <AlertCircle className="h-6 w-6 shrink-0 text-muted-foreground" />
                  <div>
                    <h3 className="font-semibold">Submissions unavailable</h3>
                    <p className="text-sm text-muted-foreground">
                      This campaign has no platforms configured, so clips can&apos;t be submitted yet. Please check back later or contact the campaign owner.
                    </p>
                  </div>
                </div>
              )}

              {isCreatorOrClipper && isActive && !isBudgetExhausted && hasPlatforms && (
                <div className="rounded-sm border border-border/60 bg-card/40 p-6">
                  <h3 className="mb-4 font-display text-xl font-semibold uppercase tracking-wide">Submit Your Clips</h3>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Platform</Label>
                      <div className="flex flex-wrap gap-2">
                        {campaign.platforms?.map((platform) => (
                          <button
                            key={platform}
                            onClick={() => setSelectedPlatform(platform)}
                            className={`flex items-center gap-2 rounded-sm px-4 py-2 font-mono text-[11px] uppercase tracking-[0.14em] transition-all ${
                              selectedPlatform === platform
                                ? "bg-primary text-primary-foreground"
                                : "bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
                            }`}
                          >
                            {platformIcons[platform]} {platform}
                          </button>
                        ))}
                      </div>
                    </div>

                    {isVerificationRequired && !hasVerifiedSocialAccount && (
                      <div className="rounded-sm border border-destructive/30 bg-destructive/10 p-4">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                          <div>
                            <p className="text-sm font-medium text-destructive">Verification Required</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              You must verify your {selectedPlatform} account before submitting clips to this campaign.
                            </p>
                            <Button asChild size="sm" variant="outline" className="mt-3 rounded-sm">
                              <Link to="/social-accounts">Verify {selectedPlatform} Account</Link>
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Clip URLs</Label>
                      {clipUrls.map((url, index) => (
                        <div key={index} className="space-y-1">
                          <div className="flex gap-2">
                            <Input
                              placeholder={`https://${selectedPlatform}.com/...`}
                              value={url}
                              onChange={(e) => updateClipUrl(index, e.target.value)}
                              className={`rounded-sm bg-white/[0.03] ${urlErrors[index] ? "border-red-500" : "border-border"}`}
                            />
                            {clipUrls.length > 1 && (
                              <Button variant="ghost" size="icon" onClick={() => removeClipUrl(index)}>
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                          {urlErrors[index] && (
                            <p className="pl-1 text-xs text-red-500">{urlErrors[index]}</p>
                          )}
                        </div>
                      ))}
                      <Button variant="outline" size="sm" onClick={addClipUrl} className="rounded-sm">
                        <Plus className="mr-2 h-4 w-4" />
                        Add Another
                      </Button>
                    </div>

                    <div className="flex items-start gap-3 rounded-sm bg-white/[0.03] p-4">
                      <Checkbox
                        id="agree"
                        checked={agreeToTerms}
                        onCheckedChange={(checked) => setAgreeToTerms(checked === true)}
                      />
                      <label htmlFor="agree" className="cursor-pointer text-sm text-muted-foreground">
                        I confirm that my clips meet all campaign requirements and I agree to the terms
                      </label>
                    </div>

                    <Button
                      onClick={handleSubmit}
                      disabled={createSubmission.isPending || !agreeToTerms || (isVerificationRequired && !hasVerifiedSocialAccount)}
                      className="h-12 w-full rounded-sm bg-primary font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary-foreground hover:bg-primary/90"
                    >
                      {isVerificationRequired && !hasVerifiedSocialAccount
                        ? "Verification Required"
                        : createSubmission.isPending
                        ? submitProgress
                          ? `Checking clip ${submitProgress.done} of ${submitProgress.total}...`
                          : "Submitting..."
                        : "Submit Clips"}
                    </Button>

                    {submitResults && submitResults.length > 0 && (
                      <div className="space-y-2 pt-2">
                        {submitResults.map((r) => (
                          <div
                            key={r.clip_url}
                            className={`rounded-sm border p-3 text-sm ${
                              r.status === "submitted"
                                ? "border-emerald-500/20 bg-emerald-500/5"
                                : "border-destructive/20 bg-destructive/5"
                            }`}
                          >
                            <p className="truncate font-medium">{r.clip_url}</p>
                            <p className={r.status === "submitted" ? "mt-0.5 text-xs text-emerald-400" : "mt-0.5 text-xs text-destructive"}>
                              {r.status === "submitted"
                                ? "Submitted"
                                : r.status === "processing_failed"
                                ? "Saved but not processed — reprocess from My Submissions"
                                : "Failed"}
                              {r.error ? `: ${r.error}` : ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {(role === "brand" || role === "admin" || role === "platform_admin") && submissions && submissions.length > 0 && (
                <div className="rounded-sm border border-border/60 bg-card/40 p-6">
                  <h3 className="mb-4 font-display text-xl font-semibold uppercase tracking-wide">
                    Submissions ({submissions.length})
                  </h3>
                  <div className="space-y-3">
                    {submissions.map((sub) => (
                      <div key={sub.id} className="flex flex-col gap-2 rounded-sm bg-white/[0.03] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className={`rounded-sm p-2 ${
                              sub.status === "approved" || sub.status === "paid"
                                ? "bg-emerald-500/10 text-emerald-400"
                                : sub.status === "rejected"
                                ? "bg-red-500/10 text-red-400"
                                : "bg-primary/10 text-primary"
                            }`}>
                              {sub.status === "approved" || sub.status === "paid" ? (
                                <CheckCircle className="h-4 w-4" />
                              ) : (
                                <AlertCircle className="h-4 w-4" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{sub.creator_profile?.full_name || "Creator"}</p>
                              <p className="text-xs text-muted-foreground">
                                {formatNumber(sub.views)} views
                                {sub.status === "pending" && Number(sub.earnings || 0) > 0
                                  ? ` · $${Number(sub.earnings).toFixed(2)} estimated (pending)`
                                  : Number(sub.earnings || 0) > 0
                                  ? ` · $${Number(sub.earnings).toFixed(2)}`
                                  : ""}
                              </p>
                            </div>
                            <span className="flex items-center gap-1 rounded-sm bg-white/[0.05] px-2 py-1 text-xs capitalize">
                              {platformIcons[sub.platform]}
                              {sub.platform}
                            </span>
                          </div>
                          <a
                            href={sub.clip_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex shrink-0 items-center gap-1 text-sm text-primary hover:underline"
                          >
                            View <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        {sub.status === "pending" && (
                          <div className="flex flex-wrap items-center gap-2 pl-11">
                            <Button
                              size="sm"
                              onClick={() => void handleReviewApprove(sub.id, Number(sub.views || 0))}
                              disabled={reviewingId === sub.id}
                              className="rounded-sm bg-emerald-600 text-xs hover:bg-emerald-700"
                            >
                              <CheckCircle className="mr-1 h-3.5 w-3.5" />
                              {reviewingId === sub.id ? "..." : "Approve"}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => { setRejectTarget(sub.id); setRejectReason(""); }}
                              disabled={reviewingId === sub.id}
                              className="rounded-sm text-xs"
                            >
                              <XCircle className="mr-1 h-3.5 w-3.5" /> Reject
                            </Button>
                            {rejectTarget === sub.id && (
                              <span className="flex flex-1 items-center gap-2">
                                <Input
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="Reason for rejection (required)"
                                  className="h-8 rounded-sm bg-white/[0.03] text-xs"
                                />
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => void handleReviewReject(sub.id)}
                                  disabled={reviewingId === sub.id || !rejectReason.trim()}
                                  className="rounded-sm text-xs"
                                >
                                  Confirm
                                </Button>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="leaderboard">
              <CampaignLeaderboard campaignId={id || ""} />
            </TabsContent>

            {canManage && (
              <TabsContent value="analytics" className="space-y-6">
                {analyticsData && analyticsData.length > 0 ? (
                  <ViewsChart
                    data={analyticsData}
                    title="Campaign Performance (Last 30 Days)"
                    showEarnings={true}
                  />
                ) : (
                  <div className="rounded-sm border border-border/60 bg-card/40 p-6 text-center">
                    <BarChart3 className="mx-auto mb-4 h-12 w-12 text-muted-foreground opacity-50" />
                    <p className="text-muted-foreground">No analytics data available yet</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Analytics will appear once submissions start coming in
                    </p>
                  </div>
                )}
              </TabsContent>
            )}
          </Tabs>
        </div>

        {/* Right rail — pay maths + stats */}
        <aside className="space-y-6">
          <div className="rounded-sm border border-primary/30 bg-primary/[0.06] p-6">
            <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
              What it pays — {formatRate(campaign)}
            </p>
            <div className="space-y-2 font-mono text-sm">
              <p className="flex justify-between gap-4">
                <span className="text-muted-foreground">100K verified views</span>
                <span className="v4-nums text-primary">{formatMoney(payForViews(campaign, 100_000))}</span>
              </p>
              <p className="flex justify-between gap-4">
                <span className="text-muted-foreground">1M verified views</span>
                <span className="v4-nums text-primary">{formatMoney(payForViews(campaign, 1_000_000))}</span>
              </p>
              <p className="flex justify-between gap-4">
                <span className="text-muted-foreground">Min. views to count</span>
                <span className="v4-nums text-foreground">{formatNumber(campaign.min_views)}</span>
              </p>
              {campaign.max_earnings_per_post && (
                <p className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Max per clip</span>
                  <span className="v4-nums text-foreground">{formatMoney(campaign.max_earnings_per_post)}</span>
                </p>
              )}
              {campaign.min_payout_views ? (
                <p className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Min. payout views</span>
                  <span className="v4-nums text-foreground">{formatNumber(campaign.min_payout_views)}</span>
                </p>
              ) : null}
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              Only views after submission count. Submitted → Checked → Decided,
              re-checked around the clock. Platform data, not screenshots.
            </p>
          </div>

          <div className="rounded-sm border border-border/60 bg-card/40 p-6">
            <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">Campaign stats</p>
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="rounded-sm bg-primary/10 p-2">
                  <Eye className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Tracked views</div>
                  <div className="v4-nums font-semibold">{formatNumber(trackedViews)}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="rounded-sm bg-primary/10 p-2">
                  <Users className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Submissions</div>
                  <div className="v4-nums font-semibold">{submissions?.length || 0}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="rounded-sm bg-primary/10 p-2">
                  <DollarSign className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Rate</div>
                  <div className="v4-nums font-semibold">
                    ${campaign.rate_value} / {formatCompact(campaign.rate_unit)} views
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </AppLayout>
  );
};

export default CampaignDetail;
