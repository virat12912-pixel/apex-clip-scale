import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppLayout } from "@/components/app/AppLayout";
import { DollarSign, TrendingUp, Clock, Eye, AlertCircle, ChevronRight, CheckCircle, XCircle, Film, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWallet, usePayouts, useRequestPayout } from "@/hooks/useWallet";
import { useMySubmissions, type Submission } from "@/hooks/useSubmissions";
import { useMyFinalSubmissions, MAX_FINAL_ATTEMPTS } from "@/hooks/useFinalSubmissions";
import { FinalSubmissionTimeline } from "@/components/campaigns/FinalSubmissionTimeline";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  reconcileCampaignEarnings, totalEarnings as sumTotalEarnings,
  pendingEstimates as sumPendingEstimates, availableBalance as calcAvailableBalance,
  canRequestPayoutFor, MIN_PAYOUT_AMOUNT,
} from "@/lib/earnings";
import { validatePayoutDestination } from "@/lib/payoutValidation";
import { useAuth } from "@/hooks/useAuth";
import { Link, useNavigate } from "react-router-dom";
import { ElevatedCard, ElevatedCardContent, ElevatedCardHeader, ElevatedCardTitle } from "@/components/ui/elevated-card";
import { EmptyState } from "@/components/ui/empty-state";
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
  const navigate = useNavigate();
  const { data: wallet, isLoading: walletLoading, isError: walletError, refetch: refetchWallet } = useWallet();
  const { data: payouts, isLoading: payoutsLoading, isError: payoutsError, refetch: refetchPayouts } = usePayouts();
  const { data: submissions, isLoading: submissionsLoading, isError: submissionsError, refetch: refetchSubmissions } = useMySubmissions();
  const { data: finalSubmissions, isError: finalsError, refetch: refetchFinals } = useMyFinalSubmissions();
  const { profile } = useAuth();
  const requestPayout = useRequestPayout();
  const { toast } = useToast();
  const [payoutTarget, setPayoutTarget] = useState<{ campaignId: string; amount: number; name: string } | null>(null);
  const [payoutEmail, setPayoutEmail] = useState("");
  const [discordUsername, setDiscordUsername] = useState("");

  // F-03: Total / Available / Processing come from ONE reconciled source
  // (src/lib/earnings.ts) — clip earnings (approved|paid only) are replaced
  // by the server-credited final_earnings once a final submission is
  // approved, and Available excludes live-campaign earnings.
  const campaignEarnings = useMemo(
    () => reconcileCampaignEarnings(
      (submissions || []).map((sub) => ({
        campaign_id: sub.campaign_id,
        campaign_name: sub.campaign?.name,
        campaign_status: sub.campaign?.status,
        min_payout_views: sub.campaign?.min_payout_views,
        status: sub.status,
        views: sub.views,
        earnings: sub.earnings,
      })),
      (finalSubmissions || []).map((fs) => ({
        campaign_id: fs.campaign_id,
        campaign_name: fs.campaign?.name,
        campaign_status: fs.campaign?.status,
        min_payout_views: fs.campaign?.min_payout_views,
        status: fs.status,
        tracked_views: fs.tracked_views,
        verified_views: fs.verified_views,
        final_earnings: fs.final_earnings,
      })),
    ),
    [submissions, finalSubmissions],
  );

  const totalEarnings = sumTotalEarnings(campaignEarnings);
  const pendingEstimates = sumPendingEstimates(campaignEarnings);

  // Available = approved finals on completed campaigns with no payout yet
  // (live-campaign earnings are NOT withdrawable — see lib/earnings.ts).
  const availableBalance = useMemo(
    () => calcAvailableBalance(
      (finalSubmissions || []).map((fs) => ({
        campaign_id: fs.campaign_id,
        campaign_status: fs.campaign?.status,
        status: fs.status,
        final_earnings: fs.final_earnings,
      })),
      (payouts || []).map((p) => ({ campaign_id: p.campaign_id, status: p.status })),
    ),
    [finalSubmissions, payouts],
  );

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
    if (amount < MIN_PAYOUT_AMOUNT) { toast({ title: `Minimum $${MIN_PAYOUT_AMOUNT} required`, variant: "destructive" }); return; }
    setPayoutEmail(profile?.payout_method === "usdc_solana" ? (profile?.solana_wallet_address || "") : (profile?.payout_email || profile?.email || ""));
    setDiscordUsername("");
    setPayoutTarget({ campaignId, amount, name });
  };

  const submitPayout = async () => {
    if (!payoutTarget || requestPayout.isPending) return;
    // F-16: validate the destination format (PayPal email / Solana address)
    // — the same validators Profile uses — so a typo is caught here, not
    // when the admin tries to pay.
    const destinationError = validatePayoutDestination(payoutEmail, profile?.payout_method || "paypal");
    if (destinationError) { toast({ title: "Invalid payout destination", description: destinationError, variant: "destructive" }); return; }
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

  const statCards = [
    { icon: DollarSign, label: "Total Earnings", value: `$${totalEarnings.toFixed(2)}`, bg: "bg-emerald-500/10", text: "text-emerald-400" },
    { icon: Clock, label: "Pending", value: `$${pendingEstimates.toFixed(2)}`, bg: "bg-blue-500/10", text: "text-blue-400" },
    { icon: Clock, label: "Available", value: `$${availableBalance.toFixed(2)}`, bg: "bg-yellow-500/10", text: "text-yellow-400" },
    { icon: Clock, label: "Processing", value: `$${(wallet?.locked_earnings || 0).toFixed(2)}`, bg: "bg-orange-500/10", text: "text-orange-400" },
  ];

  return (
    <AppLayout title="Earnings">
      <div className="page-enter">
        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 stagger-enter">
          {walletLoading ? Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />) : (
            statCards.map((stat) => (
              <div key={stat.label} className="p-5 rounded-2xl bg-card/50 border border-border/30 transition-all duration-300 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg group">
                <div className={`p-2.5 rounded-xl ${stat.bg} w-fit mb-3 transition-transform duration-300 group-hover:scale-110`}>
                  <stat.icon className={`h-5 w-5 ${stat.text}`} />
                </div>
                <div className="text-2xl font-display font-bold mb-1">{stat.value}</div>
                <div className="text-sm text-muted-foreground/80">{stat.label}</div>
              </div>
            ))
          )}
        </div>

        {/* F-05: a failed fetch renders an error, never a silent empty state. */}
        {(walletError || payoutsError || submissionsError || finalsError) && (
          <div className="mb-6">
            <ErrorState
              title="Couldn't load your earnings"
              message="Your wallet, payouts or submissions couldn't be loaded. Check your connection and try again."
              onRetry={() => { void refetchWallet(); void refetchPayouts(); void refetchSubmissions(); void refetchFinals(); }}
            />
          </div>
        )}

        {/* Wallet balances (F-03/H-5): pending + paid, reconciled against the
            totals above. Processing is the real locked_earnings figure. */}
        {!walletLoading && wallet && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            <div className="p-4 rounded-xl bg-card/50 border border-border/30">
              <div className="text-xs text-muted-foreground/80">Pending balance (wallet)</div>
              <div className="text-xl font-display font-bold">${Number(wallet.pending_balance || 0).toFixed(2)}</div>
            </div>
            <div className="p-4 rounded-xl bg-card/50 border border-border/30">
              <div className="text-xs text-muted-foreground/80">Paid out (wallet)</div>
              <div className="text-xl font-display font-bold">${Number(wallet.paid_balance || 0).toFixed(2)}</div>
            </div>
          </div>
        )}

        {/* Payment details warning */}
        {!hasPaymentDetails() && (
          <div className="p-4 rounded-xl bg-yellow-500/8 border border-yellow-500/15 mb-6">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-yellow-500 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-yellow-500">Payment details required</p>
                <p className="text-xs text-muted-foreground/80 mt-1">Add your payment details before requesting payouts.</p>
                <Button asChild size="sm" variant="outline" className="mt-3 rounded-lg border-yellow-500/20 hover:bg-yellow-500/10">
                  <Link to="/profile">Update Profile</Link>
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* My Campaigns Section */}
          <div className="lg:col-span-2 space-y-6">
            <ElevatedCard variant="elevated" className="rounded-2xl">
              <ElevatedCardHeader>
                <ElevatedCardTitle className="flex items-center gap-2 section-header font-display">
                  <Film className="h-5 w-5 text-primary" />
                  My Campaigns
                </ElevatedCardTitle>
              </ElevatedCardHeader>
              <ElevatedCardContent>
                {submissionsLoading ? (
                  <div className="space-y-4">{Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
                ) : campaignEarnings.length === 0 ? (
                  <EmptyState icon={Film} title="No campaigns joined yet" description="Start earning by joining a campaign and submitting clips" variant="gradient" action={{ label: "Browse Campaigns", onClick: () => navigate("/campaigns") }} />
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
                      // F-03: payout gating enforces the computed $10 /
                      // min-views eligibility rule (is_eligible), not just
                      // "final approved with no payout row".
                      const canRequestPayout = canRequestPayoutFor(
                        { ...campaign, final_status: fsStatus },
                        hasPending,
                      );
                      const isFinalRejected = fsStatus === "rejected";
                      const canResend = isFinalRejected && (fs?.attempt_count ?? 1) < MAX_FINAL_ATTEMPTS;
                      // U-MED-08: a rejected CAMPAIGN payout can never be
                      // re-requested (server blocks it permanently), so a
                      // rejected payout row must disable the request
                      // button instead of offering a re-request the server
                      // will 409. (The "Fix it and resend" hint below is
                      // about resubmitting a rejected FINAL — up to
                      // MAX_FINAL_ATTEMPTS — which is a real path, so it
                      // stays. Global payouts are re-requestable; this
                      // page only ever requests campaign payouts.)
                      const hasRejectedPayout = payouts?.some((p) => p.status === "rejected" && p.campaign_id === campaign.campaign_id);
                      const statusLabel = isRelaunchedAndPaid ? "Posting" : !fs ? "Posting" : fsStatus === "submitted" ? "Under Review" : fsStatus === "approved" ? "Approved" : fsStatus === "paid" ? "Paid" : fsStatus === "rejected" ? "Rejected" : "Posting";
                      const statusColor = isRelaunchedAndPaid ? "bg-blue-500/10 text-blue-400" : !fs ? "bg-blue-500/10 text-blue-400" : fsStatus === "submitted" || fsStatus === "under_review" ? "bg-yellow-500/10 text-yellow-400" : fsStatus === "approved" ? "bg-emerald-500/10 text-emerald-400" : fsStatus === "paid" ? "bg-primary/10 text-primary" : "bg-red-500/10 text-red-400";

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
                      } else if (hasRejectedPayout && !isFinalRejected) {
                        payoutButtonLabel = "Payout Rejected";
                        payoutButtonDisabled = true;
                        payoutTooltip = "This payout was rejected and can't be re-requested for this campaign.";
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
                          if (canResend) navigate(`/campaigns/${campaign.campaign_id}`);
                          return;
                        }
                        if (isCampaignLive) {
                          toast({ title: "Campaign Still Live", description: "This campaign is still live. Please wait for it to complete before requesting a payout.", variant: "destructive" });
                          return;
                        }
                        if (isCampaignCompleted && !isFinalApproved) {
                          navigate(`/campaigns/${campaign.campaign_id}`);
                          return;
                        }
                      };

                      return (
                        <div key={campaign.campaign_id} className="p-4 rounded-xl bg-secondary/20 border border-border/20 hover:border-primary/15 transition-all duration-300 group">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <div className="min-w-0">
                              <h4 className="font-display font-bold group-hover:text-primary transition-colors duration-200 break-words">{campaign.campaign_name}</h4>
                              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm text-muted-foreground/80">
                                <span className="flex items-center gap-1"><CheckCircle className="h-3.5 w-3.5 text-emerald-400" />{isRelaunchedAndPaid ? 0 : campaign.approved_count} approved</span>
                                {(isRelaunchedAndPaid ? false : campaign.rejected_count > 0) && <span className="flex items-center gap-1"><XCircle className="h-3.5 w-3.5 text-red-400" />{campaign.rejected_count} rejected</span>}
                                {(isRelaunchedAndPaid ? false : campaign.pending_count > 0) && <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-yellow-400" />{campaign.pending_count} pending</span>}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-xl font-display font-bold text-primary">${isRelaunchedAndPaid ? "0.00" : campaign.total_earnings.toFixed(2)}</div>
                              <div className="text-xs text-muted-foreground/80">{isRelaunchedAndPaid ? "0" : formatNumber(campaign.total_views)} views</div>
                            </div>
                          </div>

                          {/* Tracked vs Verified views - hidden when relaunched after payout */}
                          {!isRelaunchedAndPaid && (
                            <div className="grid grid-cols-2 gap-2 mb-3">
                              <div className="p-2 rounded-lg bg-secondary/30 border border-border/10">
                                <div className="text-[10px] text-muted-foreground/80">Tracked Views</div>
                                <div className="text-sm font-bold">{formatNumber(fs ? fs.tracked_views : campaign.total_views)}</div>
                              </div>
                              <div className="p-2 rounded-lg bg-secondary/30 border border-border/10">
                                <div className="text-[10px] text-muted-foreground/80">Verified Views</div>
                                <div className="text-sm font-bold">{fs && fs.verified_views != null ? formatNumber(fs.verified_views) : "Pending"}</div>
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
                              {canRequestPayout && !requestPayout.isPending && <DollarSign className="h-3.5 w-3.5 mr-1.5" />}
                              {requestPayout.isPending && canRequestPayout ? "Requesting..." : payoutButtonLabel}
                            </Button>
                            {payoutTooltip && !canRequestPayout && !hasPending && !isFinalPaid && (
                              <p className="text-[10px] text-muted-foreground/80 text-center mt-1.5">{payoutTooltip}</p>
                            )}
                          </div>

                          <SectionDivider variant="line" size="sm" />
                          <div className="flex items-center justify-between">
                            <span className={`px-2.5 py-1 rounded-lg text-xs font-medium ${statusColor}`}>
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
              </ElevatedCardContent>
            </ElevatedCard>
          </div>

          {/* Payout History Section */}
          <div className="space-y-6">
            {payouts && payouts.length > 0 && (
              <ElevatedCard variant="spotlight" className="rounded-2xl">
                <ElevatedCardHeader>
                  <ElevatedCardTitle className="font-display">Recent Payouts</ElevatedCardTitle>
                </ElevatedCardHeader>
                <ElevatedCardContent className="space-y-2">
                  {payouts.slice(0, 5).map((payout) => (
                    <div key={payout.id} className="flex items-center justify-between p-3 rounded-xl bg-secondary/20 hover:bg-secondary/30 transition-all duration-200">
                      <div>
                        <p className="font-display font-bold">${Number(payout.amount).toFixed(2)}</p>
                        <p className="text-xs text-muted-foreground/80">{new Date(payout.created_at).toLocaleDateString()}</p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize ${
                        payout.status === "paid" ? "bg-emerald-500/10 text-emerald-400" :
                        payout.status === "approved" ? "bg-blue-500/10 text-blue-400" :
                        payout.status === "pending" ? "bg-yellow-500/10 text-yellow-400" :
                        "bg-red-500/10 text-red-400"
                      }`}>
                        {payout.status}
                      </span>
                    </div>
                  ))}
                </ElevatedCardContent>
              </ElevatedCard>
            )}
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
              <Label htmlFor="payout-destination">{profile?.payout_method === "usdc_solana" ? "Solana wallet address" : "PayPal email"}</Label>
              <Input id="payout-destination" value={payoutEmail} onChange={(e) => setPayoutEmail(e.target.value)} maxLength={255} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="payout-discord">Discord username <span className="text-muted-foreground">(optional)</span></Label>
              <Input id="payout-discord" value={discordUsername} onChange={(e) => setDiscordUsername(e.target.value)} placeholder="yourname" maxLength={64} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={submitPayout} disabled={requestPayout.isPending} className="w-full bg-gradient-primary">
              {requestPayout.isPending ? "Requesting..." : "Confirm Payout Request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default Earnings;
