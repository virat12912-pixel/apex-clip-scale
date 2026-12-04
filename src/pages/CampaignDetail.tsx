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
  BarChart3,
  Pencil,
  ChevronDown,
  Loader2
} from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { CampaignImage } from "@/components/campaigns/CampaignImage";
import { formatCompactNumber } from "@/lib/formatNumber";
import { approveWithViews, type ApproveStage } from "@/lib/approveWithViews";
import { formatSubmitSummary } from "@/lib/submitMessages";
import { Database } from "@/integrations/supabase/types";
import { validateClipUrl, isValidSocialUrl, SocialPlatform } from "@/lib/urlValidation";

type PlatformType = Database["public"]["Enums"]["platform_type"];

const platformIcons: Record<string, React.ReactNode> = {
  tiktok: <Smartphone className="h-4 w-4" />,
  instagram: <Camera className="h-4 w-4" />,
  youtube: <Play className="h-4 w-4" />,
};

// FIX (2026-12-04): identify a clip link's platform from the URL
// itself, so the submit form can follow a pasted link instead of
// forcing the user to re-paste after switching platforms by hand.
function detectPlatformFromUrl(url: string): SocialPlatform | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (isValidSocialUrl(trimmed, "youtube")) return "youtube";
  if (isValidSocialUrl(trimmed, "instagram")) return "instagram";
  if (isValidSocialUrl(trimmed, "tiktok")) return "tiktok";
  return null;
}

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
  // F-20: per-clip progress while submitting, and the per-clip outcome
  // list afterwards (one bad clip no longer fails the whole batch).
  // FIX (2026-12-04, fix 5): the live stage / elapsed / per-clip
  // progress UI is REMOVED — no status card, no counters, no elapsed
  // seconds on screen. While submitting the button shows only a spinner
  // + "Submitting…"; the per-clip outcome list below still shows the
  // result when it finishes. Progress detail lives in backend logs.
  const [submitResults, setSubmitResults] = useState<import("@/hooks/useSubmissions").ClipSubmitResult[] | null>(null);
  // FIX (2026-12-04, "too much in one page"): the Campaign Rules list
  // is collapsed by default — the info stays one tap away, but it no
  // longer fills the page on load.
  const [rulesOpen, setRulesOpen] = useState(false);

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

  const hasPlatforms = (campaign?.platforms?.length ?? 0) > 0;

  // F-07: verification is required for EVERY platform, including
  // YouTube — useCreateSubmission rejects unverified YouTube clips after
  // the (slow) view fetch. The UI now says so up front.
  const isVerificationRequired = selectedPlatform === "tiktok" || selectedPlatform === "instagram" || selectedPlatform === "youtube";
  const hasVerifiedSocialAccount = !isVerificationRequired
    ? true
    : (socialAccounts?.some((a) => a.platform === selectedPlatform && a.verified) ?? false);

  const formatNumber = (num: number) => formatCompactNumber(num);

  // B-LOW-06: the submit button used to stay visually enabled with an
  // invalid URL (only the toast blocked it). It is now disabled until
  // every entered URL is valid — an empty input row does not count.
  const enteredUrls = clipUrls.filter((url) => url.trim() !== "");
  const hasInvalidUrls =
    enteredUrls.length === 0 ||
    enteredUrls.some((url) => validateClipUrl(url, selectedPlatform as SocialPlatform) !== null);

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

    // FIX (2026-12-04): auto-detect the platform from a pasted URL. A
    // YouTube link pasted while Instagram is selected switches the form
    // to YouTube (when the campaign accepts it) instead of forcing the
    // user to cut and re-paste the link after switching by hand.
    let effectivePlatform = selectedPlatform;
    const detected = detectPlatformFromUrl(value);
    if (detected && detected !== selectedPlatform && campaign?.platforms?.includes(detected)) {
      effectivePlatform = detected;
      setSelectedPlatform(detected);
    }

    const newErrors = [...urlErrors];
    if (value.trim()) {
      newErrors[index] = validateClipUrl(value, effectivePlatform as SocialPlatform);
    } else {
      newErrors[index] = null;
    }
    setUrlErrors(newErrors);
  };

  // FIX (2026-12-04): switching platform keeps the entered URLs and
  // re-validates them for the new platform. The old code only stored
  // errors on keystroke, so after switching from Instagram to YouTube a
  // valid YouTube link still showed the stale "Invalid Instagram URL"
  // error until the user re-typed it.
  const handlePlatformChange = (platform: PlatformType) => {
    setSelectedPlatform(platform);
    setUrlErrors(clipUrls.map((url) => (url.trim() ? validateClipUrl(url, platform as SocialPlatform) : null)));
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

    setSubmitResults(null);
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
        // FIX (2026-12-04, fix 5): no onProgress/onStage callbacks —
        // progress detail stays in backend logs; the user sees only the
        // loading button until the per-clip results land below.
      });

      // F-20: show the per-clip outcome — submitted / failed (with the
      // reason) / saved-but-unprocessed — instead of one blanket toast.
      setSubmitResults(result.results);
      const okCount = result.results.filter((r) => r.status === "submitted").length;
      const failCount = result.results.length - okCount;
      // Correct agreement ("1 needs attention") via the shared helper.
      const summary = formatSubmitSummary(okCount, failCount);
      toast({
        title: summary.title,
        description: summary.description,
        variant: failCount === 0 ? "default" : "destructive",
      });

      setClipUrls([""]);
      refetch();
    } catch (error: unknown) {
      // B-MED-01: never show the raw Postgres duplicate-constraint text.
      toast({
        title: "Submission failed",
        description: mapErrorToUserMessage(error),
        variant: "destructive",
      });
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
  // Auto-refresh on approve: stage + elapsed for the "Fetching views… Ns"
  // progress label on the Approve button (same as AdminUserSubmissions).
  const [approveStage, setApproveStage] = useState<{ id: string; stage: ApproveStage } | null>(null);
  const [approveElapsed, setApproveElapsed] = useState(0);

  useEffect(() => {
    if (!approveStage) return;
    const startedAt = Date.now();
    setApproveElapsed(0);
    const timer = window.setInterval(() => {
      setApproveElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [approveStage]);

  // Auto-refresh on approve (Ramon, 2026-12-04): same flow as
  // AdminUserSubmissions — a 0-view clip refreshes its views first via
  // approveWithViews, then approves with them; a failed refresh never
  // approves. Helper messages are toasted verbatim (see there).
  const handleReviewApprove = async (submissionId: string, views: number) => {
    setReviewingId(submissionId);
    setApproveStage({ id: submissionId, stage: views > 0 ? "approving" : "fetching_views" });
    try {
      const result = await approveWithViews(submissionId, views, {
        onStage: (stage) => setApproveStage({ id: submissionId, stage }),
      });
      toast({
        title: "Submission approved!",
        description: `Earnings calculated: $${result.earnings.toFixed(2)}${result.refreshed ? ` (${result.verifiedViews.toLocaleString()} views fetched)` : ""}`,
      });
      refetch();
    } catch (error: unknown) {
      logError("CampaignDetail:handleReviewApprove", error);
      toast({
        title: "Could not approve",
        description: error instanceof Error ? error.message : "Failed to approve submission",
        variant: "destructive",
      });
    } finally {
      setReviewingId(null);
      setApproveStage(null);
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
        {/* B-LOW-05: a structured skeleton (banner + title + stats +
            form) instead of one big grey block while the campaign loads. */}
        <div className="space-y-6">
          <Skeleton className="h-10 w-40 rounded-xl" />
          <Skeleton className="h-48 rounded-2xl" />
          <div className="grid lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              <Skeleton className="h-64 rounded-2xl" />
              <Skeleton className="h-40 rounded-2xl" />
            </div>
            <div className="space-y-6">
              <Skeleton className="h-48 rounded-2xl" />
              <Skeleton className="h-32 rounded-2xl" />
            </div>
          </div>
        </div>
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
  // EARNING CAP: this creator's approved|paid earnings in this campaign.
  // Once they reach the cap, the submit button is blocked with a clear
  // message (the DB trigger + process-submission enforce it server-side).
  const myCampaignEarnings = submissions
    ?.filter((s) => s.creator_id === user?.id && (s.status === "approved" || s.status === "paid"))
    .reduce((sum, s) => sum + Number(s.earnings || 0), 0) ?? 0;
  const hasReachedEarningCap =
    campaign.earning_cap != null && myCampaignEarnings >= Number(campaign.earning_cap);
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
      {/* Back button */}
      <div className="flex items-center justify-between flex-wrap gap-2 mb-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/campaigns")}
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Campaigns
        </Button>

        {/* Campaign Management for owners/admins */}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {/* B-ADMIN-01: campaign editing lives at
                /admin/edit-campaign/:id (admin only — owners who are not
                admins keep pause/resume/end/delete here). */}
            {(role === "admin" || role === "platform_admin") && (
              <Button size="sm" variant="outline" onClick={() => navigate(`/admin/edit-campaign/${campaign.id}`)}>
                <Pencil className="h-4 w-4 mr-1" />
                Edit
              </Button>
            )}
            <CampaignExportButton 
              campaignId={campaign.id} 
              campaignName={campaign.name}
              size="sm"
            />
            {campaign.status === "active" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("paused")}
              >
                <Pause className="h-4 w-4 mr-1" />
                Pause
              </Button>
            )}
            {campaign.status === "paused" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("active")}
              >
                <Play className="h-4 w-4 mr-1" />
                Resume
              </Button>
            )}
            {campaign.status === "completed" && role === "admin" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("active")}
              >
                <Play className="h-4 w-4 mr-1" />
                Reactivate
              </Button>
            )}
            {(campaign.status === "active" || campaign.status === "paused") && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("completed")}
              >
                <CheckCircle className="h-4 w-4 mr-1" />
                End Campaign
              </Button>
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="destructive">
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

      {/* MOBILE: grid items default to min-width:auto, so one wide child
          (a long unbreakable URL, a nowrap button row) stretches the whole
          track past the viewport — min-w-0 on both columns lets them
          shrink to the viewport instead. */}
      <div className="grid lg:grid-cols-3 gap-8">
        {/* Main content */}
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {/* Header */}
          <div className="p-6 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:shadow-lg transition-all duration-300">
            {/* Campaign Image — FIX (2026-12-04, "too much in one
                page"): shrunk from h-48 so the submit action is visible
                without scrolling past a giant banner. B-LOW-01: a stored
                URL that fails to load renders a placeholder instead of
                a broken grey block. */}
            <div className="w-full h-28 rounded-lg overflow-hidden mb-4">
              <CampaignImage imageUrl={campaign.image_url} name={campaign.name} className="w-full h-full" />
            </div>

            <div className="flex items-start justify-between gap-2 mb-4">
              <div className="min-w-0">
                <h1 className="text-2xl font-display font-bold break-words">{campaign.name}</h1>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                  isActive
                    ? "bg-emerald-500/10 text-emerald-400"
                    : campaign.status === "paused"
                    ? "bg-amber-500/10 text-amber-400"
                    : "bg-secondary text-muted-foreground"
                }`}>
                  {campaign.status}
                </span>
              </div>
            </div>

            {/* Platforms */}
            {campaign.platforms && campaign.platforms.length > 0 && (
              <div className="flex gap-2 mb-4">
                {campaign.platforms.map((platform) => (
                  <span 
                    key={platform}
                    className="px-3 py-1.5 rounded-lg bg-secondary text-sm capitalize flex items-center gap-2"
                  >
                    {platformIcons[platform]} {platform}
                  </span>
                ))}
              </div>
            )}

            {/* FIX (2026-12-04): the Description and Requirements
                sections are removed — they showed an empty description
                and junk requirements text (campaign G: "Requirements: U").
                The Campaign Rules & Guidelines block below still shows
                the real rules. */}

            {/* FIX (2026-12-04, "too much in one page"): the campaign
                rules are collapsed by default — the full list is one tap
                away, but it no longer fills the page on load. The page
                centres on the interactive core: Submit Clips,
                Leaderboard, and the key stats. */}
            <Collapsible open={rulesOpen} onOpenChange={setRulesOpen} className="mt-4">
              <CollapsibleTrigger className="w-full flex items-center justify-between gap-2 p-3 rounded-lg bg-secondary/50 border border-border text-sm font-medium hover:bg-secondary/80 transition-colors">
                <span>Campaign rules</span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${rulesOpen ? "rotate-180" : ""}`} />
              </CollapsibleTrigger>
              <CollapsibleContent>
            <div className="p-4 rounded-lg bg-secondary/50 border border-border mt-2">
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li className="flex gap-2">
                  <span className="text-foreground font-medium shrink-0">Platforms:</span>
                  <span className="capitalize">
                    {campaign.platforms?.length ? campaign.platforms.join(", ") : "Not specified — clips can't be submitted yet"}
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="text-foreground font-medium shrink-0">Minimum views:</span>
                  <span>{formatNumber(campaign.min_views)} views per clip — clips below this earn $0</span>
                </li>
                {campaign.max_earnings_per_post && (
                  <li className="flex gap-2">
                    <span className="text-foreground font-medium shrink-0">Max per post:</span>
                    <span>${Number(campaign.max_earnings_per_post).toFixed(2)} per clip</span>
                  </li>
                )}
                {campaign.earning_cap != null && (
                  <li className="flex gap-2">
                    <span className="text-foreground font-medium shrink-0">Earning cap:</span>
                    <span>${Number(campaign.earning_cap).toFixed(2)} per creator in this campaign — once reached, more views add $0 and no more clips can be submitted</span>
                  </li>
                )}
                {campaign.min_payout_views != null && (
                  <li className="flex gap-2">
                    <span className="text-foreground font-medium shrink-0">Payout threshold:</span>
                    <span>{formatNumber(campaign.min_payout_views)} approved views before a payout can be requested</span>
                  </li>
                )}
                {campaign.required_hashtags && campaign.required_hashtags.length > 0 && (
                  <li className="flex gap-2 min-w-0">
                    <span className="text-foreground font-medium shrink-0">Required in caption:</span>
                    {/* MOBILE ROOT CAUSE: this span is a flex item — its
                        default min-width:auto sizes it to the longest
                        unbreakable token, so a long required link
                        (https://vt.tiktok.com/...) stretched the whole
                        page past the viewport (Ramon's phone, 2026-12-04).
                        min-w-0 lets it shrink and break-all breaks the
                        token itself. */}
                    <span className="min-w-0 break-words">{campaign.required_hashtags.join(", ")}</span>
                  </li>
                )}
                {campaign.required_links && campaign.required_links.length > 0 && (
                  <li className="flex gap-2 min-w-0">
                    <span className="text-foreground font-medium shrink-0">Required bio link:</span>
                    <span className="min-w-0 break-all">{campaign.required_links.join(", ")}</span>
                  </li>
                )}
                <li className="flex gap-2">
                  <span className="text-foreground font-medium shrink-0">Payout rate:</span>
                  <span>${campaign.rate_value} per 1,000 views</span>
                </li>
                {campaign.end_date && (
                  <li className="flex gap-2">
                    <span className="text-foreground font-medium shrink-0">Ends:</span>
                    <span>{new Date(campaign.end_date).toLocaleDateString()}</span>
                  </li>
                )}
              </ul>
            </div>
              </CollapsibleContent>
            </Collapsible>
          </div>

          {/* H-25: paused / budget-exhausted notices live ABOVE the tabs.
              They used to sit inside the submit tab, which isn't rendered
              for paused campaigns — so the notice could never be seen. */}
          {isCreatorOrClipper && campaign.status === "paused" && (
            <div className="p-6 rounded-xl bg-yellow-500/10 border border-yellow-500/20">
              <div className="flex items-center gap-3">
                <Pause className="h-6 w-6 text-yellow-500 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-semibold text-yellow-500">Campaign Paused</h3>
                  <p className="text-sm text-muted-foreground">
                    This campaign is currently paused and not accepting new submissions.
                  </p>
                </div>
              </div>
            </div>
          )}

          {isCreatorOrClipper && isBudgetExhausted && campaign.status !== "completed" && (
            <div className="p-6 rounded-xl bg-yellow-500/10 border border-yellow-500/20">
              <div className="flex items-center gap-3">
                <AlertCircle className="h-6 w-6 text-yellow-500 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-semibold text-yellow-500">Budget Exhausted</h3>
                  <p className="text-sm text-muted-foreground">
                    This campaign has reached its budget limit and is no longer accepting submissions.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Tabs for Submit / Leaderboard / Analytics */}
          <Tabs defaultValue={isActive ? "submit" : "leaderboard"} className="w-full">
            {/* MOBILE: three nowrap triggers in a full-width grid at 360px
                overflow the track — triggers shrink (min-w-0) and their
                labels truncate instead of forcing the page wider. */}
            <TabsList className={`w-full grid ${isActive && !canManage ? 'grid-cols-2' : isActive && canManage ? 'grid-cols-3' : canManage ? 'grid-cols-2' : 'grid-cols-1'} mb-4`}>
              {isActive && (
                <TabsTrigger value="submit" className="flex items-center gap-1 sm:gap-2 min-w-0 px-2 sm:px-3">
                  <Plus className="h-4 w-4 shrink-0" />
                  <span className="truncate">Submit Clips</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="leaderboard" className="flex items-center gap-1 sm:gap-2 min-w-0 px-2 sm:px-3">
                <Trophy className="h-4 w-4 shrink-0" />
                <span className="truncate">Leaderboard</span>
              </TabsTrigger>
              {canManage && (
                <TabsTrigger value="analytics" className="flex items-center gap-1 sm:gap-2 min-w-0 px-2 sm:px-3">
                  <BarChart3 className="h-4 w-4 shrink-0" />
                  <span className="truncate">Analytics</span>
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="submit" className="space-y-6">
              {/* H-24: a campaign with no platforms configured can't accept
                  clips — explain instead of validating against TikTok. */}
              {isCreatorOrClipper && isActive && !isBudgetExhausted && !hasPlatforms && (
                <div className="p-6 rounded-xl bg-secondary/30 border border-border/30">
                  <div className="flex items-center gap-3">
                    <AlertCircle className="h-6 w-6 text-muted-foreground" />
                    <div>
                      <h3 className="font-semibold">Submissions unavailable</h3>
                      <p className="text-sm text-muted-foreground">
                        This campaign has no platforms configured, so clips can't be submitted yet. Please check back later or contact the campaign owner.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Submit clips (for creators) */}
              {isCreatorOrClipper && isActive && !isBudgetExhausted && hasPlatforms && (
            <div className="p-6 rounded-2xl bg-card/50 border border-border/30">
                  <h3 className="text-lg font-display font-bold mb-4">Submit Your Clips</h3>

                  <div className="space-y-4">
                    {/* Platform selector */}
                    <div className="space-y-2 min-w-0">
                      <Label>Platform</Label>
                      {/* MOBILE: three buttons side by side are ~390px —
                          wider than the ~280px form column at 360px — so
                          they wrap instead of stretching the page. */}
                      <div className="flex flex-wrap gap-2">
                        {campaign.platforms?.map((platform) => (
                          <button
                            key={platform}
                            onClick={() => handlePlatformChange(platform)}
                            className={`px-4 py-2 min-h-11 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                              selectedPlatform === platform
                                ? "bg-primary text-primary-foreground glow-primary-sm"
                                : "bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80"
                            }`}
                          >
                            {platformIcons[platform]} {platform}
                          </button>
                        ))}
                      </div>
                    </div>

                    {isVerificationRequired && !hasVerifiedSocialAccount && (
                      <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/30">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-destructive">Verification Required</p>
                            <p className="text-xs text-muted-foreground mt-1">
                              You must verify your {selectedPlatform} account before submitting clips to this campaign.
                            </p>
                            <Button asChild size="sm" variant="outline" className="mt-3 btn-glow min-h-11">
                              <Link to="/social-accounts">Verify {selectedPlatform} Account</Link>
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Clip URLs */}
                    <div className="space-y-2 min-w-0">
                      <Label>Clip URLs</Label>
                      {clipUrls.map((url, index) => (
                        <div key={index} className="space-y-1 min-w-0">
                          <div className="flex gap-2 min-w-0">
                            {/* MOBILE: w-full in a flex row is 100% of the
                                row, so the remove button was pushed out —
                                min-w-0 + flex-1 lets the input shrink. */}
                            <Input
                              placeholder={`https://${selectedPlatform}.com/...`}
                              value={url}
                              onChange={(e) => updateClipUrl(index, e.target.value)}
                              className={`bg-secondary min-w-0 flex-1 ${urlErrors[index] ? 'border-red-500' : 'border-border'}`}
                            />
                            {clipUrls.length > 1 && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => removeClipUrl(index)}
                                aria-label={`Remove clip URL ${index + 1}`}
                                className="h-11 w-11 shrink-0"
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                          {urlErrors[index] && (
                            <p className="text-xs text-red-500 pl-1">{urlErrors[index]}</p>
                          )}
                        </div>
                      ))}
                      <Button variant="outline" size="sm" onClick={addClipUrl} className="btn-glow min-h-11">
                        <Plus className="h-4 w-4 mr-2" />
                        Add Another
                      </Button>
                    </div>

                    {/* MOBILE: the base Button is whitespace-nowrap, so
                        the long in-progress label ("Checking clip views
                        on instagram… Clip 1 of 1 · attempt 2/2 · 52s")
                        overflowed its own box — it wraps to two lines
                        instead. */}
                    {/* EARNING CAP: a capped creator cannot submit more
                        clips to this campaign. The button is blocked with
                        a clear message naming the cap (the DB trigger +
                        process-submission enforce it server-side too). */}
                    {hasReachedEarningCap && (
                      <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-sm">
                        <p className="font-medium text-amber-400">You have reached the earning cap for this campaign</p>
                        <p className="text-muted-foreground text-xs mt-1 break-words">
                          You have earned ${myCampaignEarnings.toFixed(2)} of the ${Number(campaign.earning_cap).toFixed(2)} earning cap. More views add $0 and you cannot submit more clips to this campaign.
                        </p>
                      </div>
                    )}

                    <Button
                      onClick={handleSubmit}
                      disabled={
                        createSubmission.isPending ||
                        hasReachedEarningCap ||
                        (isVerificationRequired && !hasVerifiedSocialAccount) ||
                        // B-LOW-06: disabled while any entered URL is
                        // invalid (or none is entered) — the toast is no
                        // longer the only thing stopping a bad submit.
                        hasInvalidUrls
                      }
                      className="w-full bg-gradient-primary hover:opacity-90 btn-glow whitespace-normal h-auto min-h-12 py-2 text-center leading-snug break-words"
                    >
                      {hasReachedEarningCap
                        ? "Earning Cap Reached"
                        : isVerificationRequired && !hasVerifiedSocialAccount
                        ? "Verification Required"
                        : createSubmission.isPending
                        ? (<span className="inline-flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Submitting…</span>)
                        : "Submit Clips"}
                    </Button>

                    {/* F-20: per-clip outcome of the last batch submit. */}
                    {submitResults && submitResults.length > 0 && (
                      <div className="space-y-2 pt-2 min-w-0">
                        {submitResults.map((r) => (
                          <div
                            key={r.clip_url}
                            className={`p-3 rounded-lg border text-sm min-w-0 ${
                              r.status === "submitted"
                                ? "bg-emerald-500/5 border-emerald-500/20"
                                : "bg-destructive/5 border-destructive/20"
                            }`}
                          >
                            <p className="font-medium truncate">{r.clip_url}</p>
                            {/* MOBILE: the failure text must wrap in full —
                                it was cut off mid-word by the page overflow. */}
                            <p className={r.status === "submitted" ? "text-emerald-400 text-xs mt-0.5 break-words" : "text-destructive text-xs mt-0.5 break-words"}>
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

              {/* Submissions list (for brand/admin) */}
              {(role === "brand" || role === "admin" || role === "platform_admin") && submissions && submissions.length > 0 && (
              <div className="p-6 rounded-2xl bg-card/50 border border-border/30">
                  <h3 className="text-lg font-display font-bold mb-4">
                    Submissions ({submissions.length})
                  </h3>
                  <div className="space-y-3 stagger-enter">
                    {submissions.map((sub) => (
                      <div key={sub.id} className="flex flex-col gap-2 p-3 rounded-lg bg-secondary/50 hover-scale min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className={`p-2 rounded-lg shrink-0 ${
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
                              <p className="text-sm font-medium break-words">{sub.creator_profile?.full_name || "Creator"}</p>
                              <p className="text-xs text-muted-foreground break-words">
                                {formatNumber(sub.views)} views
                                {/* F-17: pending-clip earnings are estimates,
                                    never presented as earned money. */}
                                {sub.status === "pending" && Number(sub.earnings || 0) > 0
                                  ? ` · $${Number(sub.earnings).toFixed(2)} estimated (pending)`
                                  : Number(sub.earnings || 0) > 0
                                  ? ` · $${Number(sub.earnings).toFixed(2)}`
                                  : ""}
                              </p>
                            </div>
                            <span className="px-2 py-1 rounded bg-secondary text-xs capitalize flex items-center gap-1 shrink-0 whitespace-nowrap">
                              {platformIcons[sub.platform]}
                              {sub.platform}
                            </span>
                          </div>
                          <a
                            href={sub.clip_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline text-sm flex items-center gap-1 shrink-0"
                          >
                            View <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        {/* F-17: review actions inline on the campaign page. */}
                        {sub.status === "pending" && (
                          <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-11 min-w-0">
                            <Button
                              size="sm"
                              onClick={() => void handleReviewApprove(sub.id, Number(sub.views || 0))}
                              disabled={reviewingId === sub.id}
                              className="rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700"
                            >
                              <CheckCircle className="h-3.5 w-3.5 mr-1" />
                              {reviewingId === sub.id
                                ? approveStage?.stage === "fetching_views"
                                  ? `Fetching views… ${approveElapsed}s`
                                  : "Approving…"
                                : "Approve"}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => { setRejectTarget(sub.id); setRejectReason(""); }}
                              disabled={reviewingId === sub.id}
                              className="rounded-lg text-xs"
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                            </Button>
                            {rejectTarget === sub.id && (
                              <span className="flex items-center gap-2 flex-1 min-w-0">
                                <Input
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="Reason for rejection (required)"
                                  className="h-8 text-xs bg-secondary min-w-0 flex-1"
                                />
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => void handleReviewReject(sub.id)}
                                  disabled={reviewingId === sub.id || !rejectReason.trim()}
                                  className="rounded-lg text-xs"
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
                  <div className="p-6 rounded-xl bg-card border border-border text-center">
                    <BarChart3 className="h-12 w-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                    <p className="text-muted-foreground">No analytics data available yet</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Analytics will appear once submissions start coming in
                    </p>
                  </div>
                )}
              </TabsContent>
            )}
          </Tabs>
        </div>

        {/* Sidebar */}
        <div className="space-y-6 min-w-0">
          {/* Stats */}
          <div className="p-6 rounded-2xl bg-card/50 border border-border/30">
            <h3 className="font-display font-bold mb-4">Campaign Stats</h3>

            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10 shrink-0">
                  <DollarSign className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0 break-words">
                  <div className="text-sm text-muted-foreground">RPM</div>
                  <div className="font-semibold">
                    ${campaign.rate_value} / 1K views
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10 shrink-0">
                  <Eye className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0 break-words">
                  <div className="text-sm text-muted-foreground">Min Views</div>
                  <div className="font-semibold">{formatNumber(campaign.min_views)}</div>
                </div>
              </div>

              {campaign.max_earnings_per_post && (
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-primary/10 shrink-0">
                    <DollarSign className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0 break-words">
                    <div className="text-sm text-muted-foreground">Max Per Post</div>
                    <div className="font-semibold">${campaign.max_earnings_per_post}</div>
                  </div>
                </div>
              )}

              {campaign.earning_cap != null && (
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-primary/10 shrink-0">
                    <DollarSign className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0 break-words">
                    <div className="text-sm text-muted-foreground">Earning Cap</div>
                    <div className="font-semibold">${campaign.earning_cap}</div>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10 shrink-0">
                  <Users className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0 break-words">
                  <div className="text-sm text-muted-foreground">Submissions</div>
                  <div className="font-semibold">{submissions?.length || 0}</div>
                </div>
              </div>

              {/* FIX (2026-12-04, "too much in one page"): the separate
                  Budget card is folded into this stats card — one compact
                  sidebar card instead of two stacked cards. */}
              <div className="border-t border-border/50 pt-4">
                <div className="flex flex-wrap justify-between gap-x-2 text-sm mb-2">
                  <span className="text-muted-foreground">Budget used</span>
                  <span className="font-medium break-words">
                    ${Number(campaign.spent_budget).toFixed(2)} / ${Number(campaign.total_budget).toFixed(2)}
                  </span>
                </div>
                <div className="h-3 bg-background rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isBudgetExhausted ? "bg-red-500" : "bg-gradient-primary"
                    }`}
                    style={{ width: `${displayBudgetUsagePercent}%` }}
                  />
                </div>
                <div className="text-sm text-muted-foreground mt-2">
                  Remaining: <span className={`font-semibold ${isBudgetExhausted ? "text-red-500" : "text-primary"}`}>${budgetRemaining.toFixed(2)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};

export default CampaignDetail;
