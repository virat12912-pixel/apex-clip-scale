import { AppLayout } from "@/components/app/AppLayout";
import { useAllPayouts } from "@/hooks/useWallet";
import { useProcessPayout, payoutActionLabel, type PayoutAction } from "@/hooks/useProcessPayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle, XCircle, Copy, Wallet, DollarSign } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { logError } from "@/lib/errorMapping";

/**
 * SUPERSEDED — intentionally unrouted (U-HIGH-03 resolution).
 *
 * The routed payouts page is `AdminCampaignPayouts` (`/admin/payouts`):
 * its "Payout Requests" section lists every pending/approved payout
 * across all campaigns with the same Approve / Reject / Mark Paid
 * actions, wired to the same `useProcessPayout` hook this page uses.
 * This flat list is kept only as a reference implementation — do not
 * route it alongside `AdminCampaignPayouts` (two competing payout
 * pages) and do not add new payout actions here; add them to
 * `AdminCampaignPayouts` instead.
 */

// Row returned by useAllPayouts, whose embedded profile also carries the
// optional Solana wallet address the payout cards read below.
// NOTE: the useAllPayouts query only selects full_name/email for the
// profile, so solana_wallet_address is always undefined at runtime and the
// card shows "No Solana wallet address on file". Widening that select is a
// separate data fix, not a lint fix.
type AdminPayoutRow = NonNullable<
  ReturnType<typeof useAllPayouts>["data"]
>[number];
type AdminPayout = Omit<AdminPayoutRow, "user_profile"> & {
  user_profile:
    | (NonNullable<AdminPayoutRow["user_profile"]> & {
        solana_wallet_address?: string | null;
      })
    | null;
};

const AdminPayouts = () => {
  const { data: payouts, isLoading } = useAllPayouts();
  const processPayout = useProcessPayout();
  const { toast } = useToast();

  const handleAction = async (id: string, action: PayoutAction) => {
    try {
      // B-ADMIN-02: the old code raw-fetched the function URL with a
      // hardcoded project host (and response.json() on a non-JSON error
      // body threw, masking the real error as the generic "Edge
      // Function returned a non-2xx status code" toast). All payout
      // actions now go through the shared useProcessPayout hook, which
      // surfaces the server's real error message.
      await processPayout.mutateAsync({ payoutId: id, action });
      toast({ title: `Payout ${payoutActionLabel(action)}` });
    } catch (error: unknown) {
      logError("AdminPayouts:handleAction", error);
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to process payout", variant: "destructive" });
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Copied", description: `${label} copied to clipboard` });
  };

  return (
    <AppLayout title="Manage Payouts">
      <div className="max-w-4xl mx-auto page-enter">
        {isLoading ? (
          <div className="space-y-4">{Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
        ) : payouts?.length === 0 ? (
          <div className="p-8 rounded-2xl bg-card/50 border border-border/30 text-center text-muted-foreground">
            <Wallet className="h-10 w-10 mx-auto mb-2 opacity-50" />
            <p className="font-display">No payout requests yet</p>
          </div>
        ) : (
          <div className="space-y-4 stagger-enter">
            {payouts?.map((payout: AdminPayout) => (
              <div key={payout.id} className="p-4 sm:p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
                {/* Top: Name + Amount */}
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="min-w-0">
                    {/* B-ADMIN-07: long creator names truncate with
                        ellipsis instead of overflowing the card. */}
                    <p className="font-display font-bold text-base sm:text-lg truncate max-w-[220px] sm:max-w-md" title={payout.user_profile?.full_name || "User"}>{payout.user_profile?.full_name || "User"}</p>
                    <p className="text-sm text-muted-foreground truncate">{payout.user_profile?.email}</p>
                  </div>
                  <span className="font-display font-bold text-primary text-xl sm:text-2xl flex-shrink-0">${Number(payout.amount).toFixed(2)}</span>
                </div>

                {/* Payment details */}
                <div className="p-3 rounded-xl bg-secondary/20 border border-border/15 space-y-2 mb-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Wallet className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                    <span className="font-medium capitalize">
                      {payout.payout_method === "usdc_solana" ? "USDC (Solana)" : payout.payout_method}
                    </span>
                  </div>
                  
                  {payout.payout_method === "paypal" && payout.payout_email && (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs text-muted-foreground flex-shrink-0">PayPal:</span>
                      <code className="text-xs bg-card/50 px-2 py-1 rounded-lg truncate">{payout.payout_email}</code>
                      <Button size="icon" variant="ghost" className="h-10 w-10 flex-shrink-0" onClick={() => copyToClipboard(payout.payout_email, "PayPal email")} aria-label="Copy PayPal email">
                        <Copy className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                  
                  {payout.payout_method === "usdc_solana" && payout.user_profile?.solana_wallet_address && (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs text-muted-foreground flex-shrink-0">Wallet:</span>
                      <code className="text-xs bg-card/50 px-2 py-1 rounded-lg font-mono truncate">
                        {payout.user_profile.solana_wallet_address}
                      </code>
                      <Button size="icon" variant="ghost" className="h-10 w-10 flex-shrink-0" onClick={() => copyToClipboard(payout.user_profile.solana_wallet_address, "Wallet address")} aria-label="Copy wallet address">
                        <Copy className="h-3 w-3" />
                      </Button>
                    </div>
                  )}

                  {payout.payout_method === "usdc_solana" && !payout.user_profile?.solana_wallet_address && (
                    <p className="text-xs text-yellow-500">No Solana wallet address on file</p>
                  )}
                  {payout.payout_method === "paypal" && !payout.payout_email && (
                    <p className="text-xs text-yellow-500">No PayPal email on file</p>
                  )}
                  {payout.discord_username && (
                    <p className="text-xs text-muted-foreground">Discord: <span className="text-foreground">{payout.discord_username}</span></p>
                  )}
                </div>

                {/* Status + Actions */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className={`inline-block text-xs px-3 py-1 rounded-lg backdrop-blur-sm ${
                      payout.status === "paid" ? "bg-emerald-500/10 text-emerald-400" :
                      payout.status === "rejected" ? "bg-red-500/10 text-red-400" :
                      "bg-yellow-500/10 text-yellow-400"
                    }`}>{payout.status}</span>
                    {payout.processed_at && (
                      <span className="text-xs text-muted-foreground">
                        {new Date(payout.processed_at).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <div className="flex gap-2">
                    {payout.status === "pending" && (
                      <>
                        <Button size="sm" onClick={() => handleAction(payout.id, "approve")} className="bg-emerald-500 hover:bg-emerald-600 rounded-xl btn-shimmer text-xs">
                          <CheckCircle className="h-3.5 w-3.5 mr-1" /> Approve
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => handleAction(payout.id, "reject")} className="rounded-xl text-xs">
                          <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                        </Button>
                      </>
                    )}
                    {payout.status === "approved" && (
                      <Button size="sm" onClick={() => handleAction(payout.id, "paid")} className="bg-gradient-primary hover:opacity-90 rounded-xl btn-shimmer text-xs">
                        <DollarSign className="h-3.5 w-3.5 mr-1" /> Mark Paid
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminPayouts;
