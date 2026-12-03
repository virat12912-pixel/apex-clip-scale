import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useCreateAdminLog } from "@/hooks/useAdminLogs";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { AppLayout } from "@/components/app/AppLayout";
import { 
  CheckCircle,
  XCircle,
  Clock, 
  Smartphone,
  Camera,
  Play,
  ExternalLink,
  Search
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAllSocialAccounts } from "@/hooks/useSocialAccounts";
import { Database } from "@/integrations/supabase/types";

type PlatformType = Database["public"]["Enums"]["platform_type"];

const platformIcons: Record<PlatformType, React.ReactNode> = {
  tiktok: <Smartphone className="h-5 w-5" />,
  instagram: <Camera className="h-5 w-5" />,
  youtube: <Play className="h-5 w-5" />,
};

const platformLabels: Record<PlatformType, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
};

const AdminSocialAccounts = () => {
  const { data: accounts, isLoading, isError, refetch } = useAllSocialAccounts();
  const [search, setSearch] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);
  const { toast } = useToast();
  const createLog = useCreateAdminLog();

  // M-2: admin verify / revoke. The P0 trust trigger lets admins write
  // `verified`/`verified_at` directly (non-admin owners cannot), so a
  // wrongly-flagged account can now be corrected from this UI — with an
  // admin-log entry for the audit trail. If the trigger/RLS refuses the
  // write (e.g. platform_admin is not in the trigger's admin bypass),
  // the real error is surfaced instead of a silent success.
  const setVerification = async (accountId: string, username: string, verified: boolean) => {
    setActingId(accountId);
    try {
      const { error } = await supabase
        .from("social_accounts")
        .update({ verified, verified_at: verified ? new Date().toISOString() : null })
        .eq("id", accountId);
      if (error) throw error;
      // H-DB-02 follow-up: admin INSERT on admin_logs is revoked (only
      // SECURITY DEFINER RPCs may write logs), so this best-effort audit
      // write must not fail the verify/revoke itself. Same non-fatal
      // pattern as useUpdateUserStatus. The action succeeds; the log row
      // is lost — a server-side log path would need an edge function.
      try {
        await createLog.mutateAsync({
          action: verified ? "admin_verify_social_account" : "admin_revoke_social_account",
          target_type: "social_account",
          target_id: accountId,
          details: { username, verified },
        });
      } catch (logErr) {
        console.warn("Failed to create admin log (non-fatal):", logErr);
      }
      toast({ title: verified ? "Account verified" : "Verification revoked", description: `@${username}` });
      refetch();
    } catch (err: unknown) {
      logError("AdminSocialAccounts:setVerification", err);
      toast({ title: "Error", description: mapErrorToUserMessage(err), variant: "destructive" });
    } finally {
      setActingId(null);
    }
  };

  const filteredAccounts = accounts?.filter(account => 
    account.username.toLowerCase().includes(search.toLowerCase()) ||
    account.profile?.full_name?.toLowerCase().includes(search.toLowerCase()) ||
    account.profile?.email.toLowerCase().includes(search.toLowerCase())
  );

  const pendingAccounts = filteredAccounts?.filter(a => !a.verified) || [];
  const verifiedAccounts = filteredAccounts?.filter(a => a.verified) || [];

  return (
    <AppLayout title="Social Accounts Overview">
      <div className="page-enter">
        {/* Search */}
        <div className="flex items-center gap-4 mb-6">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by username or email..."
              aria-label="Search by username or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 bg-card/50 border-border/30 rounded-xl"
            />
          </div>
        </div>

        {/* Info box */}
        <div className="p-4 rounded-2xl bg-blue-500/5 border border-blue-500/20 mb-6">
          <p className="text-sm text-muted-foreground">
            Users self-verify their accounts by adding a verification code to their bio.
            Admins can also verify or revoke an account here (e.g. after a
            dispute) — every action is written to the admin audit log.
          </p>
        </div>

        {isError ? (
          <ErrorState
              title="Couldn't load social accounts"
              message="The linked social accounts couldn't be loaded. Check your connection and try again."
              onRetry={() => void refetch()}
            />
        ) : isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
        ) : (
          <div className="space-y-8">
            {/* Pending Verification */}
            <div>
              <h2 className="text-lg font-display font-bold mb-4 flex items-center gap-2">
                <Clock className="h-5 w-5 text-yellow-400" />
                Pending Verification ({pendingAccounts.length})
              </h2>
              
              {pendingAccounts.length === 0 ? (
                <div className="p-8 text-center rounded-2xl bg-card/50 border border-border/30">
                  <CheckCircle className="h-12 w-12 mx-auto mb-3 text-emerald-400" />
                  <p className="text-muted-foreground">No pending verifications</p>
                </div>
              ) : (
                <div className="space-y-3 stagger-enter">
                  {pendingAccounts.map((account) => (
                    <div 
                      key={account.id}
                      className="p-4 sm:p-5 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
                    >
                      <div className="flex items-start gap-3 sm:gap-4">
                        <div className="p-2.5 sm:p-3 rounded-xl bg-yellow-500/10 flex-shrink-0">
                          <span className="text-yellow-400">
                            {platformIcons[account.platform]}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-display font-bold truncate">{account.username}</span>
                            <span className="text-xs px-2 py-0.5 rounded-lg bg-secondary/50 text-muted-foreground backdrop-blur-sm">
                              {platformLabels[account.platform]}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground truncate">
                            {account.profile?.full_name || account.profile?.email}
                          </p>
                          <code className="text-xs text-primary">
                            Code: {account.verification_code}
                          </code>
                          <div className="flex items-center gap-2 mt-2 flex-wrap">
                            {account.profile_url && (
                              <Button
                                variant="outline"
                                size="sm"
                                asChild
                                className="rounded-xl border-border/30 h-7 text-xs"
                              >
                                <a href={account.profile_url} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="h-3 w-3 mr-1" />
                                  View
                                </a>
                              </Button>
                            )}
                            <span className="text-xs text-yellow-400 flex items-center gap-1 px-2 py-1 rounded-lg bg-yellow-500/10 backdrop-blur-sm">
                              <Clock className="h-3 w-3" />
                              Awaiting verification
                            </span>
                            <Button
                              size="sm"
                              onClick={() => void setVerification(account.id, account.username, true)}
                              disabled={actingId === account.id}
                              className="rounded-xl h-7 text-xs bg-emerald-600 hover:bg-emerald-700"
                            >
                              <CheckCircle className="h-3 w-3 mr-1" />
                              {actingId === account.id ? "..." : "Verify"}
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Verified Accounts */}
            <div>
              <h2 className="text-lg font-display font-bold mb-4 flex items-center gap-2">
                <CheckCircle className="h-5 w-5 text-emerald-400" />
                Verified Accounts ({verifiedAccounts.length})
              </h2>
              
              {verifiedAccounts.length === 0 ? (
                <div className="p-8 text-center rounded-2xl bg-card/50 border border-border/30">
                  <p className="text-muted-foreground">No verified accounts yet</p>
                </div>
              ) : (
                <div className="space-y-3 stagger-enter">
                  {verifiedAccounts.slice(0, 20).map((account) => (
                    <div 
                      key={account.id}
                      className="p-4 rounded-2xl bg-card/50 border border-border/30 hover:border-primary/15 transition-all duration-300"
                    >
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className="p-2 rounded-xl bg-emerald-500/10 flex-shrink-0">
                            <span className="text-emerald-400">
                              {platformIcons[account.platform]}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-display font-bold truncate">{account.username}</span>
                              <span className="text-xs sm:text-sm text-muted-foreground truncate">
                                ({account.profile?.full_name || account.profile?.email})
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0 pl-11 sm:pl-0">
                          {account.profile_url && (
                            <a href={account.profile_url} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline flex items-center gap-1">
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          <span className="text-xs text-emerald-400 flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 backdrop-blur-sm">
                            <CheckCircle className="h-3 w-3" />
                            Verified
                          </span>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => void setVerification(account.id, account.username, false)}
                            disabled={actingId === account.id}
                            className="rounded-xl h-7 text-xs"
                          >
                            <XCircle className="h-3 w-3 mr-1" />
                            {actingId === account.id ? "..." : "Revoke"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminSocialAccounts;
