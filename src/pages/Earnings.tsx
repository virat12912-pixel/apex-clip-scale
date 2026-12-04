import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppLayout } from "@/components/app/AppLayout";
import { DollarSign, Clock, Eye, AlertCircle, ChevronRight, CheckCircle, XCircle, Film, Lock, Wallet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWallet, usePayouts, useRequestPayout } from "@/hooks/useWallet";
import { useMySubmissions, type Submission } from "@/hooks/useSubmissions";
import { useMyFinalSubmissions, MAX_FINAL_ATTEMPTS } from "@/hooks/useFinalSubmissions";
import { FinalSubmissionTimeline } from "@/components/campaigns/FinalSubmissionTimeline";
import { PayMathsGuide } from "@/components/earnings/PayMathsGuide";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "react-router-dom";
import { SectionDivider } from "@/components/ui/section-divider";

interface CampaignEarnings {
  campaign_id: string;
  campaign_name: string;
  campaign_status: string;
  approved_count: number;
  rejected_count: number;
  pending_count: number;
  total_views: number;
  total_earnings: number;
  // Pending-clip estimates, kept SEPARATE from approved/paid money (H-10):
  // total_views / total_earnings above count approved|paid only.
  pending_views: number;
  pending_earnings: number;
  min_payout_views: number;
  is_eligible: boolean;
}

const Earnings = () => {
  const { data: wallet, isLoading: walletLoading } = useWallet();
  const { data: payouts, isLoading: payoutsLoading } = usePayouts();
  const { data: submissions, isLoading: submissionsLoading } = useMySubmissions();
  const { data: finalSubmissions } = useMyFinalSubmissions();
  const { profile } = useAuth();
  const requestPayout = useRequestPayout();
  const { toast } = useToast();
  const [payoutTarget, setPayoutTarget] = useState<{ campaignId: string; amount: number; name: string } | null>(null);
  const [payoutEmail, setPayoutEmail] = useState("");
  const [discordUsername, setDiscordUsername] = useState("");

  const campaignEarnings = useMemo(() => {
    if (!submissions && !finalSubmissions) return [];
    const grouped = new Map<string, CampaignEarnings>();

    // Build from regular submissions. Only approved|paid clips contribute
    // to total_views/total_earnings; pending clips are estimates and are
    // tracked separately (H-10) so "Total Earnings" never includes money
    // that has not been approved.
    (submissions || []).forEach((sub: Omit<Submission, "admin_notes">) => {
      const campaignId = sub.campaign_id;
      const campaignName = sub.campaign?.name || "Unknown Campaign";
      const campaignStatus = sub.campaign?.status || "active";
      if (!grouped.has(campaignId)) {
        grouped.set(campaignId, { campaign_id: campaignId, campaign_name: campaignName, campaign_status: campaignStatus, approved_count: 0, rejected_count: 0, pending_count: 0, total_views: 0, total_earnings: 0, pending_views: 0, pending_earnings: 0, min_payout_views: Number(sub.campaign?.min_payout_views ?? 1000), is_eligible: false });
      }
      const entry = grouped.get(campaignId)!;
      if (sub.status === "approved" || sub.status === "paid") {
        entry.approved_count += 1;
        entry.total_views += Number(sub.views || 0);
        entry.total_earnings += Number(sub.earnings || 0);
      } else if (sub.status === "rejected") { entry.rejected_count += 1; }
      else if (sub.status === "pending") {
        entry.pending_count += 1;
        entry.pending_views += Number(sub.views || 0);
        entry.pending_earnings += Number(sub.earnings || 0);
      }
    });

    // Merge final submissions — add campaigns that don't exist from regular submissions
    (finalSubmissions || []).forEach((fs) => {
      if (!grouped.has(fs.campaign_id)) {
        grouped.set(fs.campaign_id, {
          campaign_id: fs.campaign_id,
          campaign_name: fs.campaign?.name || "Unknown Campaign",
          campaign_status: fs.campaign?.status || "completed",
          approved_count: 0,
          rejected_count: 0,
          pending_count: 0,
          total_views: Number(fs.tracked_views || 0),
          total_earnings: Number(fs.final_earnings || 0),
          pending_views: 0,
          pending_earnings: 0,
          min_payout_views: Number(fs.campaign?.min_payout_views ?? 1000),
          is_eligible: false,
        });
      }
    });

    // Override with verified_views/final_earnings when final submission is approved
    grouped.forEach((entry) => {
      const fs = finalSubmissions?.find(f => f.campaign_id === entry.campaign_id);
      if (fs && (fs.status === "approved" || fs.status === "paid") && fs.verified_views != null) {
        entry.total_views = Number(fs.verified_views);
        entry.total_earnings = Number(fs.final_earnings || 0);
      }
      // Enforce the campaign's real min_payout_views (fetched in the
      // campaign join), not a hardcoded value (H-10). An approved final
      // submission counts as eligible even when the clip-level approved
      // count is unknown (final-only campaigns).
      const hasApprovedFinal = !!fs && (fs.status === "approved" || fs.status === "paid");
      entry.is_eligible = entry.total_earnings >= 10
        && entry.total_views >= entry.min_payout_views
        && (entry.approved_count > 0 || hasApprovedFinal);
    });

    return Array.from(grouped.values()).sort((a, b) => b.total_earnings - a.total_earnings);
  }, [submissions, finalSubmissions]);

  const totalEarnings = campaignEarnings.reduce((sum, c) => sum + c.total_earnings, 0);

  // Available = sum of final_earnings from campaigns where final submission is approved and no payout exists yet
  const availableBalance = useMemo(() => {
    if (!finalSubmissions || !payouts) return 0;
    return finalSubmissions
      .filter(fs => fs.status === "approved" && !payouts.some(p => p.campaign_id === fs.campaign_id && ["pending", "approved", "paid"].includes(p.status)))
      .reduce((sum, fs) => sum + Number(fs.final_earnings || 0), 0);
  }, [finalSubmissions, payouts]);

  const hasPaymentDetails = () => {
    if (!profile) return false;
    if (profile.payout_method === "paypal") return !!profile.payout_email;
    if (profile.payout_method === "usdc_solana") return !!profile.solana_wallet_address;
    return false;
  };

  const hasPendingOrPaidPayoutForCampaign = (campaignId: string) => {
    return payouts?.some(p => (p.status === "pending" || p.status === "approved" || p.status === "paid") && p.campaign_id === campaignId);
  };

  const openPayoutForm = (campaignId: string, amount: number, name: string) => {
    if (amount < 10) { toast({ title: "Minimum $10 required", variant: "destructive" }); return; }
    setPayoutEmail(profile?.payout_method === "usdc_solana" ? (profile?.solana_wallet_address || "") : (profile?.payout_email || profile?.email || ""));
    setDiscordUsername("");
    setPayoutTarget({ campaignId, amount, name });
  };

  const submitPayout = async () => {
    if (!payoutTarget || requestPayout.isPending) return;
    if (!payoutEmail.trim()) { toast({ title: "Payment details required", description: "Enter where we should send your payout.", variant: "destructive" }); return; }
    try {
      await requestPayout.mutateAsync({ amount: payoutTarget.amount, campaign_id: payoutTarget.campaignId, payout_email: payoutEmail, discord_username: discordUsername });
      toast({ title: "Payout requested" });
      setPayoutTarget(null);
    } catch (error: unknown) { toast({ title: "Error", description: error instanceof Error ? error.message : "Payout request failed", variant: "destructive" }); }
  };

  const formatNumber = (num: number) => {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toString();
  };

  // Pending estimates (unapproved clips) — shown on their own card, never
  // mixed into Total Earnings (H-10).
  const pendingEstimates = campaignEarnings.reduce((sum, c) => sum + c.pending_earnings, 0);
  // Withdrawable right now: the available balance, once it clears the
  // $10 payout minimum. It is the same money — shown once, large, above.
  const withdrawableAmount = availableBalance;

  return (
    <AppLayout atmosphere="bg-glow-earnings">
      <div className="page-enter">
        <header className="page-header">
          <h1 className="page-header-title">Earnings</h1>
          <p className="page-header-sub">
            What you can withdraw now comes first. Pending clips are estimates until they are approved, so they never inflate your total.
          </p>
        </header>

        {/* Available balance — the one number that matters most. Large,
            first, and alone; everything else is secondary. */}
        <section aria-label="Available balance" className="mb-4 rounded-2xl border border-line-highlight bg-elevated p-5 sm:p-7">
          {walletLoading ? (
            <Skeleton className="h-16 w-64 rounded-xl" />
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="metric">
                  <span className="metric-value metric-value--lg">${availableBalance.toFixed(2)}</span>
                  <span className="metric-label">Available balance</span>
                </div>
                <span className="status status-success"><span className="status-dot" />Withdrawable</span>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                {withdrawableAmount >= 10
                  ? "Ready to withdraw — request a payout from a campaign below. Payouts start at $10."
                  : withdrawableAmount > 0
                    ? `Below the $10 payout minimum — $${(10 - withdrawableAmount).toFixed(2)} more in approved earnings to go.`
                    : "Nothing available yet. Approved earnings appear here once a campaign's final review clears."}
              </p>
            </>
          )}
        </section>

        {/* Secondary figures — deliberately smaller and quieter. */}
        <div className="data-panel mb-8">
          <div className="grid grid-cols-3 divide-x divide-[var(--line-subtle)]">
            <div className="metric px-4 py-4 sm:px-5">
              {walletLoading ? <Skeleton className="h-8 w-20 rounded-lg" /> : <span className="metric-value metric-value--sm tabular-nums">${pendingEstimates.toFixed(2)}</span>}
              <span className="metric-label">Pending</span>
              <span className="text-xs text-ink-muted">Estimates, in review</span>
            </div>
            <div className="metric px-4 py-4 sm:px-5">
              {walletLoading ? <Skeleton className="h-8 w-20 rounded-lg" /> : <span className="metric-value metric-value--sm tabular-nums">${totalEarnings.toFixed(2)}</span>}
              <span className="metric-label">Total earned</span>
              <span className="text-xs text-ink-muted">Approved + paid clips</span>
            </div>
            <div className="metric px-4 py-4 sm:px-5">
              {walletLoading ? <Skeleton className="h-8 w-20 rounded-lg" /> : <span className="metric-value metric-value--sm tabular-nums">${(wallet?.locked_earnings || 0).toFixed(2)}</span>}
              <span className="metric-label">Processing</span>
              <span className="text-xs text-ink-muted">Held while a payout processes</span>
            </div>
          </div>
        </div>

        {/* How your pay is worked out */}
        <PayMathsGuide />

        {/* Payment details warning */}
        {!hasPaymentDetails() && (
          <div className="p-4 rounded-xl bg-yellow-500/8 border border-yellow-500/15 mb-6">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-yellow-500 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-yellow-500">Payment details required</p>
                <p className="text-xs text-muted-foreground mt-1">Add your payment details before requesting payouts.</p>
                <Button asChild size="sm" variant="outline" className="mt-3 rounded-lg border-yellow-500/20 hover:bg-yellow-500/10">
                  <Link to="/profile">Update Profile</Link>
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-3 gap-6">
          {/* My Campaigns Section */}
          <div className="lg:col-span-2 space-y-6">
            <div className="data-panel">
              <div className="data-panel-header">
                <span className="data-panel-title flex items-center gap-2 text-base">
                  <Film className="h-5 w-5 text-primary" />
                  My Campaigns
                </span>
              </div>
              <div className="data-panel-body">
                {submissionsLoading ? (
                  <div className="space-y-4">{Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
                ) : campaignEarnings.length === 0 ? (
                  <div className="empty-state">
                    <Film className="h-8 w-8 text-ink-muted" />
                    <p className="empty-state-title">No campaigns joined yet</p>
                    <p className="empty-state-copy">Earnings show up here once you join a campaign and your clips are approved. Start with a campaign that matches your accounts.</p>
                    <Button asChild className="mt-2 bg-gradient-primary hover:opacity-90 rounded-xl">
                      <Link to="/campaigns">Browse Campaigns</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3 stagger-enter">
                    {campaignEarnings.map((campaign) => {
                      const rawFs = finalSubmissions?.find(f => f.campaign_id === campaign.campaign_id);
                      const isCampaignLive = campaign.campaign_status === "active" || campaign.campaign_status === "paused" || campaign.campaign_status === "private";
                      const isCampaignCompleted = campaign.campaign_status === "completed";

                      // If campaign was reactivated (now live) and payout was already made, treat as fresh start
                      const isRelaunchedAndPaid = isCampaignLive && rawFs?.status === "paid";
                      const fs = isRelaunchedAndPaid ? undefined : rawFs;
                      const fsStatus = fs?.status;

                      // Skip old paid payouts when campaign is relaunched
                      const hasPending = isRelaunchedAndPaid ? false : hasPendingOrPaidPayoutForCampaign(campaign.campaign_id);

                      const isFinalApproved = fsStatus === "approved";
                      const isFinalPaid = fsStatus === "paid";
                      const canRequestPayout = isFinalApproved && !hasPending;
                      const isFinalRejected = fsStatus === "rejected";
                      const canResend = isFinalRejected && (fs?.attempt_count ?? 1) < MAX_FINAL_ATTEMPTS;
                      const statusLabel = isRelaunchedAndPaid ? "Posting" : !fs ? "Awaiting final" : fsStatus === "submitted" ? "Under Review" : fsStatus === "approved" ? "Approved" : fsStatus === "paid" ? "Paid" : fsStatus === "rejected" ? "Rejected" : "Posting";
                      const statusClass = isRelaunchedAndPaid ? "status-info" : !fs ? "status-warning" : fsStatus === "submitted" || fsStatus === "under_review" ? "status-warning" : fsStatus === "approved" ? "status-success" : fsStatus === "paid" ? "status-neutral" : "status-error";

                      // Determine payout button state
                      let payoutButtonLabel = "Request Payout";
                      let payoutButtonDisabled = true;
                      let payoutTooltip = "";

                      if (hasPending) {
                        const existingPayout = payouts?.find(p => p.campaign_id === campaign.campaign_id);
                        const isPaid = existingPayout?.status === "paid";
                        const isPending = existingPayout?.status === "pending" || existingPayout?.status === "approved";
                        payoutButtonLabel = isPaid ? "Paid" : isPending ? "Payout Pending" : "Payout Exists";
                        payoutButtonDisabled = true;
                      } else if (isFinalPaid) {
                        payoutButtonLabel = "Paid";
                        payoutButtonDisabled = true;
                      } else if (canRequestPayout) {
                        payoutButtonLabel = "Request Payout";
                        payoutButtonDisabled = false;
                      } else if (isFinalRejected) {
                        payoutButtonLabel = canResend ? "Analytics Rejected — Resend" : "Analytics Rejected";
                        payoutButtonDisabled = !canResend;
                        payoutTooltip = fs?.admin_notes ? `Reason: ${fs.admin_notes}` : "";
                      } else if (isCampaignLive) {
                        payoutButtonLabel = "Request Payout";
                        payoutButtonDisabled = true;
                        payoutTooltip = "This campaign is still live. Wait for it to complete before requesting a payout.";
                      } else if (isCampaignCompleted && !isFinalApproved) {
                        payoutButtonLabel = "Verify Demographics";
                        payoutButtonDisabled = false;
                        payoutTooltip = "Verify your demographics to request a payout.";
                      }

                      const handlePayoutClick = () => {
                        if (hasPending || isFinalPaid) return;
                        if (canRequestPayout) {
                          // H-10: the payout amount is final_earnings —
                          // the server charges final_earnings for campaign
                          // payouts, so never send the submission sum.
                          openPayoutForm(campaign.campaign_id, Number(fs?.final_earnings || 0), campaign.campaign_name);
                          return;
                        }
                        if (isFinalRejected) {
                          if (canResend) window.location.href = `/campaigns/${campaign.campaign_id}`;
                          return;
                        }
                        if (isCampaignLive) {
                          toast({ title: "Campaign Still Live", description: "This campaign is still live. Please wait for it to complete before requesting a payout.", variant: "destructive" });
                          return;
                        }
                        if (isCampaignCompleted && !isFinalApproved) {
                          window.location.href = `/campaigns/${campaign.campaign_id}`;
                          return;
                        }
                      };

                      return (
                        <div key={campaign.campaign_id} className="p-4 rounded-xl bg-secondary/20 border border-border/20 hover:border-line-highlight transition-all duration-300 group">
                          <div className="flex items-start justify-between mb-3">
                            <div>
                              <h4 className="font-display font-bold group-hover:text-primary transition-colors duration-200">{campaign.campaign_name}</h4>
                              <div className="flex items-center gap-3 mt-1.5 text-sm text-muted-foreground">
                                <span className="flex items-center gap-1"><CheckCircle className="h-3.5 w-3.5 text-emerald-400" />{isRelaunchedAndPaid ? 0 : campaign.approved_count} approved</span>
                                {(isRelaunchedAndPaid ? false : campaign.rejected_count > 0) && <span className="flex items-center gap-1"><XCircle className="h-3.5 w-3.5 text-red-400" />{campaign.rejected_count} rejected</span>}
                                {(isRelaunchedAndPaid ? false : campaign.pending_count > 0) && <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-yellow-400" />{campaign.pending_count} pending</span>}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-xl font-display font-bold text-primary">${isRelaunchedAndPaid ? "0.00" : campaign.total_earnings.toFixed(2)}</div>
                              <div className="text-xs text-ink-muted">{isRelaunchedAndPaid ? "0" : formatNumber(campaign.total_views)} views</div>
                            </div>
                          </div>

                          {/* Tracked vs Verified views - hidden when relaunched after payout */}
                          {!isRelaunchedAndPaid && (
                            <div className="grid grid-cols-2 gap-2 mb-3">
                              <div className="p-2 rounded-lg bg-secondary/30 border border-border/10">
                                <div className="text-[10px] text-ink-muted">Tracked Views</div>
                                <div className="text-sm font-bold tabular-nums">{formatNumber(fs ? fs.tracked_views : campaign.total_views)}</div>
                              </div>
                              <div className="p-2 rounded-lg bg-secondary/30 border border-border/10">
                                <div className="text-[10px] text-ink-muted">Verified Views</div>
                                <div className="text-sm font-bold tabular-nums">{fs && fs.verified_views != null ? formatNumber(fs.verified_views) : "Pending"}</div>
                              </div>
                            </div>
                          )}

                          {isFinalRejected && (
                            <div className="mt-3 p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-sm">
                              <p className="font-display font-bold text-destructive">Your analytics have been REJECTED</p>
                              {fs?.admin_notes && <p className="text-destructive/80 mt-1">Reason: {fs.admin_notes}</p>}
                              <p className="text-xs text-muted-foreground mt-1">{canResend ? `Fix it and resend — ${MAX_FINAL_ATTEMPTS - (fs?.attempt_count ?? 1)} resend(s) left.` : "No resend attempts left."}</p>
                            </div>
                          )}
                          {fs && <FinalSubmissionTimeline status={fs.status} />}

                          {/* Payout Button - Central */}
                          <div className="my-3">
                            <Button
                              size="sm"
                              onClick={handlePayoutClick}
                              disabled={requestPayout.isPending || payoutButtonDisabled}
                              className={`w-full rounded-lg font-display font-bold h-10 text-sm ${
                                canRequestPayout && !requestPayout.isPending
                                  ? "bg-gradient-primary hover:opacity-90"
                                  : isCampaignCompleted && !isFinalApproved && !isFinalPaid
                                  ? "bg-primary/80 hover:bg-primary text-primary-foreground"
                                  : hasPending || isFinalPaid || requestPayout.isPending
                                  ? "bg-muted text-muted-foreground cursor-not-allowed"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {isCampaignLive && <Lock className="h-3.5 w-3.5 mr-1.5" />}
                              {hasPending && <Lock className="h-3.5 w-3.5 mr-1.5" />}
                              {isCampaignCompleted && !isFinalApproved && !isFinalPaid && !hasPending && <Eye className="h-3.5 w-3.5 mr-1.5" />}
                              {requestPayout.isPending && canRequestPayout && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                              {canRequestPayout && !requestPayout.isPending && <DollarSign className="h-3.5 w-3.5 mr-1.5" />}
                              {requestPayout.isPending && canRequestPayout ? "Requesting..." : payoutButtonLabel}
                            </Button>
                            {payoutTooltip && !canRequestPayout && !hasPending && !isFinalPaid && (
                              <p className="text-[10px] text-ink-muted text-center mt-1.5">{payoutTooltip}</p>
                            )}
                          </div>

                          <SectionDivider variant="line" size="sm" />
                          <div className="flex items-center justify-between">
                            <span className={`status ${statusClass}`}>
                              <span className="status-dot" />
                              {statusLabel}
                            </span>
                            <Link to={`/campaigns/${campaign.campaign_id}`} className="text-sm text-primary/70 hover:text-primary flex items-center gap-1 group/link transition-colors duration-200">
                              View <ChevronRight className="h-4 w-4 transition-transform duration-200 group-hover/link:translate-x-0.5" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Transaction history */}
          <div className="space-y-6">
            <div className="data-panel">
              <div className="data-panel-header">
                <span className="data-panel-title">Transaction history</span>
              </div>
              <div className="data-panel-body">
                {payoutsLoading ? (
                  <div className="space-y-2">{Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
                ) : !payouts || payouts.length === 0 ? (
                  <div className="empty-state">
                    <Wallet className="h-8 w-8 text-ink-muted" />
                    <p className="empty-state-title">No payouts yet</p>
                    <p className="empty-state-copy">Payouts you request appear here with their status — pending, approved or paid. Request your first payout from an approved campaign above.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {payouts.slice(0, 5).map((payout) => (
                      <div key={payout.id} className="flex items-center justify-between p-3 rounded-xl bg-secondary/20 hover:bg-secondary/30 transition-all duration-200">
                        <div>
                          <p className="font-display font-bold tabular-nums">${Number(payout.amount).toFixed(2)}</p>
                          <p className="text-xs text-ink-muted">{new Date(payout.created_at).toLocaleDateString()}</p>
                        </div>
                        <span className={`status capitalize ${
                          payout.status === "paid" ? "status-success" :
                          payout.status === "approved" ? "status-info" :
                          payout.status === "pending" ? "status-warning" :
                          "status-error"
                        }`}>
                          <span className="status-dot" />
                          {payout.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      <Dialog open={!!payoutTarget} onOpenChange={(o) => !o && setPayoutTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Payout</DialogTitle>
            <DialogDescription>{payoutTarget?.name} — ${payoutTarget?.amount.toFixed(2)}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{profile?.payout_method === "usdc_solana" ? "Solana wallet address" : "PayPal email"}</Label>
              <Input value={payoutEmail} onChange={(e) => setPayoutEmail(e.target.value)} maxLength={255} />
            </div>
            <div className="space-y-2">
              <Label>Discord username <span className="text-muted-foreground">(optional)</span></Label>
              <Input value={discordUsername} onChange={(e) => setDiscordUsername(e.target.value)} placeholder="yourname" maxLength={64} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={submitPayout} disabled={requestPayout.isPending} className="w-full bg-gradient-primary">
              {requestPayout.isPending ? (<><Loader2 className="h-4 w-4 mr-2 animate-spin" />Requesting...</>) : "Confirm Payout Request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default Earnings;
