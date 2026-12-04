import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AppLayout } from "@/components/app/AppLayout";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useAllPayouts } from "@/hooks/useWallet";
import { useProcessPayout, payoutActionLabel } from "@/hooks/useProcessPayout";
import { supabase } from "@/integrations/supabase/client";
import { extractEdgeFunctionError } from "@/lib/edgeFunctionError";
import { CampaignImage } from "@/components/campaigns/CampaignImage";
import { formatCompactNumber } from "@/lib/formatNumber";
import { autoPaymentReference, effectivePaymentReference } from "@/lib/paymentReference";
import {
  useCampaignParticipants,
  useUpdateUserStatus,
} from "@/hooks/useAdminUsers";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { Badge } from "@/components/ui/badge";
import { PaginationControls } from "@/components/ui/PaginationControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  ChevronRight,
  Users,
  Eye,
  DollarSign,
  CheckCircle,
  Clock,
  Ban,
  Video,
  XCircle,
  Wallet,
  Shield,
  Pencil,
} from "lucide-react";

const AdminCampaignPayouts = () => {
  const { campaignId } = useParams<{ campaignId: string }>();
  const navigate = useNavigate();
  const { data: campaigns, isLoading: campaignsLoading, isError: campaignsError, refetch: refetchCampaigns } = useCampaigns();
  const { data: participants, isLoading: participantsLoading, isError: participantsError, refetch: refetchParticipants } =
    useCampaignParticipants(campaignId || "");
  const { toast } = useToast();
  const updateUserStatus = useUpdateUserStatus(campaignId);
  // B-ADMIN-02: the flat payout list below the campaigns, with the
  // Approve / Reject / Mark Paid actions wired to process-payout.
  // I-DB-04: both payout lists are server-side paginated — the old
  // code fetched every payout and filtered in the browser, which
  // PostgREST silently caps at 1,000 rows.
  const [pendingPage, setPendingPage] = useState(0);
  const [refPage, setRefPage] = useState(0);
  const { data: pendingData, isLoading: pendingLoading } = useAllPayouts({
    page: pendingPage, pageSize: 20, statuses: ["pending", "approved"],
  });
  const { data: missingRefData, isLoading: missingRefLoading } = useAllPayouts({
    page: refPage, pageSize: 20, statuses: ["paid"], missingReference: true,
  });
  const pendingPayouts = pendingData?.rows ?? [];
  const paidWithoutReference = missingRefData?.rows ?? [];
  const processPayout = useProcessPayout();
  const queryClient = useQueryClient();
  const [processingPayoutId, setProcessingPayoutId] = useState<string | null>(null);
  // A-ARCH-05: the external payment reference entered per approved payout
  // before it can be marked paid (PayPal payout-batch id / transaction
  // hash / payment note).
  const [paymentReferences, setPaymentReferences] = useState<Record<string, string>>({});

  const handlePayoutAction = async (payoutId: string, action: "approve" | "reject") => {
    setProcessingPayoutId(payoutId);
    try {
      await processPayout.mutateAsync({ payoutId, action });
      toast({ title: `Payout ${payoutActionLabel(action)}` });
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to process payout",
        variant: "destructive",
      });
    } finally {
      setProcessingPayoutId(null);
    }
  };

  // A-ARCH-05: "paid" is no longer a self-asserted flag — the admin must
  // record where the money actually went. The reference box comes
  // pre-filled with the payout's auto reference (AMP-YYYYMMDD-XXXXXX);
  // the admin can paste the real PayPal payout-batch id / transaction
  // hash over it, and clearing the box falls back to the auto reference
  // on submit, so Mark Paid never goes out empty. Mark Paid goes through
  // process-payout directly, and the RPC refuses the action without a
  // non-empty payment_reference.
  const handleMarkPaid = async (payout: { id: string; created_at: string }) => {
    const payoutId = payout.id;
    const reference = effectivePaymentReference(paymentReferences[payoutId], payout);
    setProcessingPayoutId(payoutId);
    try {
      const { data, error } = await supabase.functions.invoke("process-payout", {
        body: { payout_id: payoutId, action: "paid", payment_reference: reference },
      });
      if (error) throw new Error(await extractEdgeFunctionError(error, data));
      if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
      toast({ title: "Payout marked paid" });
      setPaymentReferences((prev) => {
        const next = { ...prev };
        delete next[payoutId];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["payouts"] });
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to mark payout paid",
        variant: "destructive",
      });
    } finally {
      setProcessingPayoutId(null);
    }
  };

  const handleVerifyPayment = async (userId: string) => {
    try {
      await updateUserStatus.mutateAsync({
        userId: userId!,
        updates: { payment_verified: true },
        action: "verify_payment",
      });
      toast({ title: "Payment method verified" });
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to verify payment", variant: "destructive" });
    }
  };

  const formatNumber = (num: number) => formatCompactNumber(num);

  const getPayoutStatusBadge = (status: string) => {
    switch (status) {
      case "eligible":
        return (
          <span className="px-2 py-1 rounded-lg text-xs bg-emerald-500/10 text-emerald-400 backdrop-blur-sm flex items-center gap-1">
            <CheckCircle className="h-3 w-3" /> Eligible
          </span>
        );
      case "pending":
        return (
          <span className="px-2 py-1 rounded-lg text-xs bg-yellow-500/10 text-yellow-400 backdrop-blur-sm flex items-center gap-1">
            <Clock className="h-3 w-3" /> Pending
          </span>
        );
      case "paid":
        return (
          <span className="px-2 py-1 rounded-lg text-xs bg-primary/10 text-primary backdrop-blur-sm flex items-center gap-1">
            <DollarSign className="h-3 w-3" /> Paid
          </span>
        );
      default:
        return (
          <span className="px-2 py-1 rounded-lg text-xs bg-secondary text-muted-foreground backdrop-blur-sm">
            Not Eligible
          </span>
        );
    }
  };

  // Campaign list view
  if (!campaignId) {
    return (
      <AppLayout title="Payout Management">
        <div className="page-enter">
          <p className="text-muted-foreground mb-6">Select a campaign to view payout details</p>

          {campaignsError ? (
            <ErrorState
              title="Couldn't load campaigns"
              message="The campaign list couldn't be loaded. Check your connection and try again."
              onRetry={() => void refetchCampaigns()}
            />
          ) : campaignsLoading ? (
            <div className="space-y-4">
              {Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
            </div>
          ) : campaigns?.length === 0 ? (
            <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
              No campaigns found
            </div>
          ) : (
            <div className="space-y-3 stagger-enter">
              {campaigns?.map((campaign) => (
                <div
                  key={campaign.id}
                  className="flex items-stretch gap-2 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300 overflow-hidden"
                >
                <Link
                  to={`/admin/payouts/campaign/${campaign.id}`}
                  className="flex flex-1 min-w-0 items-center justify-between p-5"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0">
                      {/* B-LOW-01: failed banner images fall back to a placeholder. */}
                      <CampaignImage imageUrl={campaign.image_url} name={campaign.name} className="w-12 h-12" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-bold truncate max-w-[220px] sm:max-w-md" title={campaign.name}>{campaign.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        ${Number(campaign.spent_budget).toFixed(0)} / ${Number(campaign.total_budget).toFixed(0)} spent
                      </p>
                      {/* U-LOW-01: same-name campaigns (different ids)
                          disambiguate by creation date. */}
                      <p className="text-xs text-muted-foreground/80">
                        Created {campaign.created_at ? new Date(campaign.created_at).toLocaleDateString() : "—"}
                      </p>
                      {/* A3 / I-DB-03: visible warning when a campaign has
                          spent more than its budget. Legacy overspend is
                          flagged, never silently absorbed — no money was
                          clawed back and no wallet was changed; honor vs
                          reconcile is a business decision. */}
                      {Number(campaign.spent_budget) > Number(campaign.total_budget) && (
                        <p className="text-xs font-semibold text-destructive">
                          Over budget (legacy): ${Number(campaign.spent_budget).toFixed(0)} spent against a ${Number(campaign.total_budget).toFixed(0)} budget
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className={`px-3 py-1 rounded-lg text-xs capitalize backdrop-blur-sm ${
                      campaign.status === "active" ? "bg-emerald-500/10 text-emerald-400" :
                      campaign.status === "paused" ? "bg-yellow-500/10 text-yellow-400" :
                      "bg-secondary text-muted-foreground"
                    }`}>
                      {campaign.status}
                    </span>
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                  </div>
                </Link>
                {/* B-ADMIN-01: edit this campaign without leaving payouts. */}
                <div className="flex items-center pr-3">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => navigate(`/admin/edit-campaign/${campaign.id}`)}
                  >
                    <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                  </Button>
                </div>
                </div>
              ))}
            </div>
          )}

          {/* B-ADMIN-02: every pending/approved payout request in one
              place, each with Approve / Reject / Mark Paid wired to the
              process-payout edge function. (The per-user detail page has
              the same actions; this list is the fast path.) */}
          <h2 className="text-lg font-display font-bold mt-10 mb-4 flex items-center gap-2">
            <Wallet className="h-5 w-5 text-primary" />
            Payout Requests ({pendingData?.total ?? 0})
          </h2>
          {pendingLoading ? (
            <div className="space-y-4">
              {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
            </div>
          ) : pendingPayouts.length === 0 ? (
            <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
              No payout requests awaiting action
            </div>
          ) : (
            <div className="space-y-3">
              {pendingPayouts.map((payout) => (
                <div
                  key={payout.id}
                  className="p-4 sm:p-5 rounded-2xl bg-card/50 border border-border/30"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      {/* B-ADMIN-07: long creator names truncate. */}
                      <p className="font-display font-bold truncate max-w-[220px] sm:max-w-md" title={payout.user_profile?.full_name || "Creator"}>
                        {payout.user_profile?.full_name || "Creator"}
                      </p>
                      <p className="text-sm text-muted-foreground truncate">{payout.user_profile?.email}</p>
                      <p className="text-xs text-muted-foreground mt-1 capitalize">
                        {payout.payout_method === "usdc_solana" ? "USDC (Solana)" : payout.payout_method} · {payout.status} · {new Date(payout.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="font-display font-bold text-primary text-xl flex-shrink-0">
                      ${Number(payout.amount).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex gap-2 mt-3 flex-wrap">
                    {payout.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          className="bg-emerald-500 hover:bg-emerald-600"
                          disabled={processingPayoutId === payout.id}
                          onClick={() => void handlePayoutAction(payout.id, "approve")}
                        >
                          <CheckCircle className="h-3.5 w-3.5 mr-1" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={processingPayoutId === payout.id}
                          onClick={() => void handlePayoutAction(payout.id, "reject")}
                        >
                          <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                        </Button>
                      </>
                    )}
                    {payout.status === "approved" && (
                      <>
                        {/* A-ARCH-05: the reference box comes pre-filled
                            with the payout's auto reference — the admin
                            can paste the real batch id / hash over it,
                            or clear it and the auto reference is used. */}
                        <Input
                          value={paymentReferences[payout.id] ?? autoPaymentReference(payout)}
                          onChange={(e) => setPaymentReferences((prev) => ({ ...prev, [payout.id]: e.target.value }))}
                          placeholder="Payment reference — PayPal batch id, transaction hash, or note"
                          className="rounded-xl text-sm"
                        />
                        <Button
                          size="sm"
                          disabled={processingPayoutId === payout.id}
                          onClick={() => void handleMarkPaid(payout)}
                        >
                          <DollarSign className="h-3.5 w-3.5 mr-1" /> Mark Paid
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/admin/payouts/campaign/${payout.campaign_id}/user/${payout.user_id}`)}
                    >
                      View details
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {pendingData && pendingData.total > 0 && (
            <PaginationControls
              page={pendingPage}
              pageSize={20}
              total={pendingData.total}
              totalPages={pendingData.totalPages}
              onPageChange={setPendingPage}
              label="payout requests"
            />
          )}

          {/* A-ARCH-05: reconciliation — paid payouts with no external
              payment reference. Payouts marked paid before the reference
              requirement have no reference and are flagged here, not
              rewritten. */}
          <h2 className="text-lg font-display font-bold mt-10 mb-4 flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Paid payouts missing a payment reference ({missingRefData?.total ?? 0})
          </h2>
          {missingRefLoading ? (
            <div className="space-y-4">
              {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
            </div>
          ) : paidWithoutReference.length === 0 ? (
            <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
              Every paid payout has a payment reference
            </div>
          ) : (
            <div className="space-y-3">
              {paidWithoutReference.map((payout) => (
                <div
                  key={payout.id}
                  className="p-4 sm:p-5 rounded-2xl bg-card/50 border border-amber-500/30"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <p className="font-display font-bold truncate max-w-[220px] sm:max-w-md" title={payout.user_profile?.full_name || "Creator"}>
                        {payout.user_profile?.full_name || "Creator"}
                      </p>
                      <p className="text-sm text-muted-foreground truncate">{payout.user_profile?.email}</p>
                      <p className="text-xs text-muted-foreground mt-1 capitalize">
                        {payout.payout_method === "usdc_solana" ? "USDC (Solana)" : payout.payout_method} · paid · {payout.processed_at ? new Date(payout.processed_at).toLocaleDateString() : new Date(payout.created_at).toLocaleDateString()}
                      </p>
                      <p className="text-xs font-semibold text-amber-400 mt-1">No payment reference recorded</p>
                    </div>
                    <span className="font-display font-bold text-primary text-xl flex-shrink-0">
                      ${Number(payout.amount).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex gap-2 mt-3 flex-wrap">
                    {payout.campaign_id && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/admin/payouts/campaign/${payout.campaign_id}/user/${payout.user_id}`)}
                      >
                        View details
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {missingRefData && missingRefData.total > 0 && (
            <PaginationControls
              page={refPage}
              pageSize={20}
              total={missingRefData.total}
              totalPages={missingRefData.totalPages}
              onPageChange={setRefPage}
              label="paid payouts missing a reference"
            />
          )}
        </div>
      </AppLayout>
    );
  }

  // Campaign participants view
  const selectedCampaign = campaigns?.find((c) => c.id === campaignId);

  return (
    <AppLayout title={selectedCampaign?.name || "Campaign Payouts"}>
      <div className="page-enter">
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-6">
          <Link to="/admin/payouts" className="hover:text-foreground transition-colors">Campaigns</Link>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground font-display">{selectedCampaign?.name}</span>
        </div>

        {participantsError ? (
          <ErrorState
              title="Couldn't load participants"
              message="This campaign's participants couldn't be loaded. Check your connection and try again."
              onRetry={() => void refetchParticipants()}
            />
        ) : participantsLoading ? (
          <div className="space-y-4">
            {Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}
          </div>
        ) : participants?.length === 0 ? (
          <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
            <Users className="h-10 w-10 mx-auto mb-2 opacity-50" />
            <p>No participants in this campaign</p>
          </div>
        ) : (
          <div className="space-y-3 stagger-enter">
            {participants?.map((participant) => (
              <Link
                key={participant.creator_id}
                to={`/admin/payouts/campaign/${campaignId}/user/${participant.creator_id}`}
                className="block p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="relative flex-shrink-0">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-primary glow-primary-sm flex items-center justify-center text-base sm:text-lg font-bold text-primary-foreground overflow-hidden">
                        {participant.avatar_url ? (
                          <img src={participant.avatar_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          participant.full_name?.charAt(0) || "?"
                        )}
                      </div>
                      {participant.is_banned && (
                        <div className="absolute -bottom-1 -right-1 bg-destructive rounded-full p-0.5">
                          <Ban className="h-3 w-3 text-destructive-foreground" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* B-ADMIN-07: long creator names truncate with
                            ellipsis instead of overflowing the card. */}
                        <h3 className="font-display font-bold truncate max-w-[220px] sm:max-w-xs" title={participant.full_name || "Anonymous"}>{participant.full_name || "Anonymous"}</h3>
                        {!participant.payment_verified && (
                          <Badge variant="outline" className="text-yellow-500 border-yellow-500/30 text-xs">
                            Unverified
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground truncate">{participant.email}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {getPayoutStatusBadge(participant.payout_status)}
                    <ChevronRight className="h-5 w-5 text-muted-foreground hidden sm:block" />
                  </div>
                </div>

                {/* Clip Stats Row */}
                <div className="mt-4 pt-4 border-t border-border/30 flex flex-wrap gap-4 text-sm">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-secondary/30">
                    <Video className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Clips:</span>
                    <span className="font-medium text-emerald-400">{participant.approved_count || 0}</span>
                    <span className="text-muted-foreground">/</span>
                    <span className="font-medium text-destructive">{participant.rejected_count || 0}</span>
                    <span className="text-muted-foreground">/</span>
                    <span className="font-medium text-yellow-400">{participant.pending_count || 0}</span>
                    <span className="text-xs text-muted-foreground">(A/R/P)</span>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-secondary/30">
                    <Eye className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Views:</span>
                    <span className="font-medium">{formatNumber(participant.total_views)}</span>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-primary/10">
                    <DollarSign className="h-4 w-4 text-primary" />
                    <span className="text-muted-foreground">Earnings:</span>
                    <span className="font-display font-bold text-primary">${participant.total_earnings.toFixed(2)}</span>
                  </div>

                  {participant.payout_method && (
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-secondary/30">
                      <Wallet className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">Payment:</span>
                      <span className="font-medium capitalize">{participant.payout_method}</span>
                    </div>
                  )}

                  {!participant.payment_verified && (
                    <div className="flex items-center justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-xl border-border/30"
                        onClick={(e) => {
                          e.preventDefault();
                          handleVerifyPayment(participant.creator_id);
                        }}
                      >
                        <Shield className="h-4 w-4 mr-1" />
                        Verify Payment
                      </Button>
                    </div>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminCampaignPayouts;
