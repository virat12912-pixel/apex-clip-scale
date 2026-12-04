import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AppLayout } from "@/components/app/AppLayout";
import { CampaignImage } from "@/components/campaigns/CampaignImage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCampaign, useUpdateCampaign, useRecalculateCampaignEarnings, type CampaignStatus, type PlatformType } from "@/hooks/useCampaigns";
import { useToast } from "@/hooks/use-toast";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { ArrowLeft, Camera, Hash, Link as LinkIcon, Play, Save, Smartphone } from "lucide-react";

const platforms: { id: PlatformType; label: string; icon: React.ReactNode }[] = [
  { id: "tiktok", label: "TikTok", icon: <Smartphone className="h-4 w-4" /> },
  { id: "instagram", label: "Instagram", icon: <Camera className="h-4 w-4" /> },
  { id: "youtube", label: "YouTube", icon: <Play className="h-4 w-4" /> },
];

const statuses: CampaignStatus[] = ["active", "paused", "completed"];

/**
 * Admin campaign editing (B-ADMIN-01).
 *
 * Campaign editing did not exist in the UI — the only way to change a
 * campaign was the status buttons on the detail page (pause/resume/end)
 * or a direct API call. This form wires the same PostgREST update the
 * QA audit proved works as admin (useUpdateCampaign) to every editable
 * field: budget, rate, min views, rules/requirements, and status.
 * Reached from the Edit button on the campaign detail page (admin only)
 * and from the admin payouts list; the route itself is admin-guarded.
 */
const AdminEditCampaign = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { data: campaign, isLoading, isError, refetch } = useCampaign(id || "");
  const updateCampaign = useUpdateCampaign();
  const recalculate = useRecalculateCampaignEarnings();

  const [form, setForm] = useState({
    name: "",
    description: "",
    requirements: "",
    niche: "",
    platforms: [] as PlatformType[],
    rate_value: "",
    min_views: "",
    min_payout_views: "",
    max_earnings_per_post: "",
    earning_cap: "",
    total_budget: "",
    status: "active" as CampaignStatus,
    required_hashtags: "",
    required_links: "",
    image_url: "",
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);

  // Prefill once the campaign loads (and only once per campaign, so
  // typing is never clobbered by a refetch).
  useEffect(() => {
    if (campaign && hydratedFor !== campaign.id) {
      setHydratedFor(campaign.id);
      setForm({
        name: campaign.name,
        description: campaign.description || "",
        requirements: campaign.requirements || "",
        niche: campaign.niche || "",
        platforms: campaign.platforms || [],
        rate_value: String(campaign.rate_value),
        min_views: String(campaign.min_views),
        min_payout_views: campaign.min_payout_views == null ? "" : String(campaign.min_payout_views),
        max_earnings_per_post: campaign.max_earnings_per_post == null ? "" : String(campaign.max_earnings_per_post),
        earning_cap: campaign.earning_cap == null ? "" : String(campaign.earning_cap),
        total_budget: String(campaign.total_budget),
        status: campaign.status,
        required_hashtags: (campaign.required_hashtags || []).join(", "),
        required_links: (campaign.required_links || []).join(", "),
        image_url: campaign.image_url || "",
      });
    }
  }, [campaign, hydratedFor]);

  const set = (field: string, value: string | PlatformType[]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const togglePlatform = (platform: PlatformType) => {
    set(
      "platforms",
      form.platforms.includes(platform)
        ? form.platforms.filter((p) => p !== platform)
        : [...form.platforms, platform],
    );
  };

  const parsePositiveNumber = (value: string): number | undefined => {
    const trimmed = value.trim();
    if (trimmed === "") return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : NaN;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!form.name.trim()) errors.name = "Campaign name is required";
    if (form.platforms.length === 0) errors.platforms = "Choose at least one platform";
    const rate = parsePositiveNumber(form.rate_value);
    if (rate === undefined || Number.isNaN(rate) || rate <= 0) errors.rate_value = "RPM must be a number greater than 0";
    const budget = parsePositiveNumber(form.total_budget);
    if (budget === undefined || Number.isNaN(budget) || budget <= 0) errors.total_budget = "Total budget must be a number greater than 0";
    const minViews = parsePositiveNumber(form.min_views);
    if (minViews === undefined || Number.isNaN(minViews) || !Number.isInteger(minViews) || minViews < 0) {
      errors.min_views = "Minimum views must be a whole number of 0 or more";
    }
    const minPayoutViews = form.min_payout_views.trim() === "" ? undefined : parsePositiveNumber(form.min_payout_views);
    if (minPayoutViews !== undefined && (Number.isNaN(minPayoutViews) || !Number.isInteger(minPayoutViews) || minPayoutViews <= 0)) {
      errors.min_payout_views = "Minimum payout views must be a whole number greater than 0";
    }
    const maxPerPost = form.max_earnings_per_post.trim() === "" ? undefined : parsePositiveNumber(form.max_earnings_per_post);
    if (maxPerPost !== undefined && (Number.isNaN(maxPerPost) || maxPerPost <= 0)) {
      errors.max_earnings_per_post = "Max earnings per post must be a number greater than 0";
    }
    const earningCap = form.earning_cap.trim() === "" ? undefined : parsePositiveNumber(form.earning_cap);
    if (earningCap !== undefined && (Number.isNaN(earningCap) || earningCap <= 0)) {
      errors.earning_cap = "Earning cap must be a number greater than 0";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast({ title: "Check the campaign details", description: Object.values(errors)[0], variant: "destructive" });
      return;
    }

    try {
      await updateCampaign.mutateAsync({
        id: id!,
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        requirements: form.requirements.trim() || undefined,
        niche: form.niche.trim() || undefined,
        platforms: form.platforms,
        rate_value: rate!,
        rate_unit: 1000,
        min_views: minViews!,
        min_payout_views: minPayoutViews,
        max_earnings_per_post: maxPerPost,
        // Blank clears the cap (null); a value sets it.
        earning_cap: earningCap === undefined ? null : earningCap,
        total_budget: budget!,
        status: form.status,
        required_hashtags: form.required_hashtags.split(",").map((h) => h.trim()).filter(Boolean),
        required_links: form.required_links.split(",").map((l) => l.trim()).filter(Boolean),
        image_url: form.image_url.trim() || undefined,
      });
      // Caps changed: recompute existing accepted clips with the new caps
      // from the campaign's start (oldest first, per creator).
      const newEarningCap = earningCap === undefined ? null : earningCap;
      const earningCapChanged = newEarningCap !== (campaign?.earning_cap ?? null);
      const maxPerPostChanged = maxPerPost !== undefined && maxPerPost !== (campaign?.max_earnings_per_post ?? null);
      if (earningCapChanged || maxPerPostChanged) {
        try {
          const recalc = await recalculate.mutateAsync(id!);
          toast({
            title: "Earnings recalculated",
            description: `${recalc.clips_updated} clip(s) recalculated with the new caps${recalc.creators_skipped_final > 0 ? ` (${recalc.creators_skipped_final} creator(s) have an approved final — wallet untouched)` : ""}${recalc.creators_skipped_payout > 0 ? ` (${recalc.creators_skipped_payout} creator(s) have a payout in flight — wallet untouched)` : ""}.`,
          });
        } catch (recalcError: unknown) {
          logError("AdminEditCampaign:recalculate", recalcError);
          toast({ title: "Caps saved, recalculation failed", description: mapErrorToUserMessage(recalcError), variant: "destructive" });
        }
      }
      toast({ title: "Campaign updated", description: `"${form.name.trim()}" was saved.` });
      navigate(`/campaigns/${id}`);
    } catch (error: unknown) {
      logError("AdminEditCampaign:handleSubmit", error);
      toast({ title: "Could not save the campaign", description: mapErrorToUserMessage(error), variant: "destructive" });
    }
  };

  if (isLoading) {
    return (
      <AppLayout title="Edit Campaign">
        <div className="max-w-3xl mx-auto space-y-4">
          <Skeleton className="h-10 w-48 rounded-xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      </AppLayout>
    );
  }

  if (isError) {
    return (
      <AppLayout title="Edit Campaign">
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
      <AppLayout title="Edit Campaign">
        <div className="text-center py-16">
          <h3 className="text-lg font-semibold mb-2">Campaign not found</h3>
          <Button onClick={() => navigate("/campaigns")}>Browse Campaigns</Button>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title={`Edit ${campaign.name}`}>
      <div className="max-w-3xl mx-auto page-enter">
        <Button variant="ghost" size="sm" onClick={() => navigate(`/campaigns/${id}`)} className="mb-6">
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Campaign
        </Button>

        <form onSubmit={handleSubmit} className="space-y-6 p-6 rounded-2xl bg-card border border-border">
          <div>
            <h2 className="text-xl font-semibold mb-1">Edit Campaign</h2>
            <p className="text-sm text-muted-foreground">
              Change the budget, rate, requirements, or status. Saving updates the live campaign immediately.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-name">Campaign Name *</Label>
            <Input
              id="edit-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className="h-12 bg-secondary border-border"
            />
            {fieldErrors.name && <p className="text-xs text-destructive">{fieldErrors.name}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-description">Description</Label>
            <Textarea
              id="edit-description"
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              className="min-h-[100px] bg-secondary border-border resize-none"
            />
          </div>

          <div className="space-y-2">
            <Label>Platforms *</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {platforms.map((platform) => (
                <button
                  key={platform.id}
                  type="button"
                  onClick={() => togglePlatform(platform.id)}
                  className={`p-3 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                    form.platforms.includes(platform.id)
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {platform.icon} {platform.label}
                </button>
              ))}
            </div>
            {fieldErrors.platforms && <p className="text-xs text-destructive">{fieldErrors.platforms}</p>}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit-budget">Total Budget ($) *</Label>
              <Input
                id="edit-budget"
                type="number"
                min={1}
                step="0.01"
                value={form.total_budget}
                onChange={(e) => set("total_budget", e.target.value)}
                className="h-12 bg-secondary border-border"
              />
              {fieldErrors.total_budget && <p className="text-xs text-destructive">{fieldErrors.total_budget}</p>}
              <p className="text-xs text-muted-foreground">
                Spent so far: ${Number(campaign.spent_budget).toFixed(2)}
                {Number(campaign.spent_budget) > Number(campaign.total_budget) && (
                  <span className="text-destructive font-semibold">
                    {" "}— Overspent: ${Number(campaign.spent_budget).toFixed(2)} spent against a ${Number(campaign.total_budget).toFixed(2)} budget
                  </span>
                )}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-rate">RPM ($ per 1,000 views) *</Label>
              <Input
                id="edit-rate"
                type="number"
                min={0.01}
                step="0.01"
                value={form.rate_value}
                onChange={(e) => set("rate_value", e.target.value)}
                className="h-12 bg-secondary border-border"
              />
              {fieldErrors.rate_value && <p className="text-xs text-destructive">{fieldErrors.rate_value}</p>}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit-min-views">Minimum Views</Label>
              <Input
                id="edit-min-views"
                type="number"
                min={0}
                value={form.min_views}
                onChange={(e) => set("min_views", e.target.value)}
                className="h-12 bg-secondary border-border"
              />
              {fieldErrors.min_views && <p className="text-xs text-destructive">{fieldErrors.min_views}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-min-payout-views">Min Views (payout)</Label>
              <Input
                id="edit-min-payout-views"
                type="number"
                min={1}
                value={form.min_payout_views}
                onChange={(e) => set("min_payout_views", e.target.value)}
                className="h-12 bg-secondary border-border"
              />
              {fieldErrors.min_payout_views && <p className="text-xs text-destructive">{fieldErrors.min_payout_views}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-max-per-post">Max $ Per Post</Label>
              <Input
                id="edit-max-per-post"
                type="number"
                min={0.01}
                step="0.01"
                placeholder="No limit"
                value={form.max_earnings_per_post}
                onChange={(e) => set("max_earnings_per_post", e.target.value)}
                className="h-12 bg-secondary border-border"
              />
              {fieldErrors.max_earnings_per_post && <p className="text-xs text-destructive">{fieldErrors.max_earnings_per_post}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-earning-cap">Earning Cap (per creator)</Label>
              <Input
                id="edit-earning-cap"
                type="number"
                min={0.01}
                step="0.01"
                placeholder="No limit"
                value={form.earning_cap}
                onChange={(e) => set("earning_cap", e.target.value)}
                className="h-12 bg-secondary border-border"
              />
              {fieldErrors.earning_cap && <p className="text-xs text-destructive">{fieldErrors.earning_cap}</p>}
              <p className="text-xs text-muted-foreground">
                Most a creator can earn in this campaign. Saving a cap recalculates existing accepted clips from the start.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-status">Status</Label>
            <Select value={form.status} onValueChange={(v) => set("status", v as CampaignStatus)}>
              <SelectTrigger id="edit-status" className="h-12 bg-secondary border-border capitalize">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statuses.map((s) => (
                  <SelectItem key={s} value={s} className="capitalize">
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Paused and completed campaigns stop accepting new submissions.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-requirements">Requirements / Guidelines</Label>
            <Textarea
              id="edit-requirements"
              value={form.requirements}
              onChange={(e) => set("requirements", e.target.value)}
              className="min-h-[100px] bg-secondary border-border resize-none"
            />
          </div>

          <div className="p-4 rounded-lg bg-secondary/50 space-y-4">
            <h3 className="font-medium text-sm">Smart Requirements (Auto-validation)</h3>
            <div className="space-y-2">
              <Label htmlFor="edit-hashtags" className="flex items-center gap-2">
                <Hash className="h-4 w-4 text-primary" /> Required Caption Text
              </Label>
              <Input
                id="edit-hashtags"
                placeholder="#gaming, @yourbrand, campaign name"
                value={form.required_hashtags}
                onChange={(e) => set("required_hashtags", e.target.value)}
                className="bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-links" className="flex items-center gap-2">
                <LinkIcon className="h-4 w-4 text-primary" /> Required Clickable Bio Link
              </Label>
              <Input
                id="edit-links"
                placeholder="https://yourbrand.com/offer"
                value={form.required_links}
                onChange={(e) => set("required_links", e.target.value)}
                className="bg-background"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-image">Banner Image URL</Label>
            <Input
              id="edit-image"
              value={form.image_url}
              onChange={(e) => set("image_url", e.target.value)}
              placeholder="https://…"
              className="h-12 bg-secondary border-border"
            />
            {form.image_url && (
              <div className="w-full h-32 rounded-lg overflow-hidden border border-border">
                <CampaignImage imageUrl={form.image_url} name={form.name || "Campaign"} className="w-full h-full" />
              </div>
            )}
          </div>

          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={() => navigate(`/campaigns/${id}`)}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateCampaign.isPending} className="bg-gradient-primary hover:opacity-90 btn-glow">
              <Save className="h-4 w-4 mr-2" />
              {updateCampaign.isPending ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </form>
      </div>
    </AppLayout>
  );
};

export default AdminEditCampaign;
