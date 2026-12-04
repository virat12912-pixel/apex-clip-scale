import { useState } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import { 
  Plus, Trash2, CheckCircle, Clock, Copy, Check,
  Smartphone, Camera, Play, ExternalLink, Info, ShieldCheck, Loader2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { useToast } from "@/hooks/use-toast";
import { useMySocialAccounts, useCreateSocialAccount, useDeleteSocialAccount, useVerifySocialAccount, SocialAccount } from "@/hooks/useSocialAccounts";
import { Database } from "@/integrations/supabase/types";

type PlatformType = Database["public"]["Enums"]["platform_type"];

const platformIcons: Record<PlatformType, React.ReactNode> = {
  tiktok: <Smartphone className="h-5 w-5" />,
  instagram: <Camera className="h-5 w-5" />,
  youtube: <Play className="h-5 w-5" />,
};

const platformLabels: Record<PlatformType, string> = {
  tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube",
};

const AccountCard = ({ account, onVerify, onDelete, onCopy, copiedCode, verifyingId }: {
  account: SocialAccount;
  onVerify: (account: SocialAccount) => void;
  onDelete: (id: string) => void;
  onCopy: (code: string) => void;
  copiedCode: string | null;
  verifyingId: string | null;
}) => (
  <div className="p-4 rounded-2xl bg-elevated border border-line transition-all duration-300 hover:border-line-highlight hover:shadow-lg group">
    <div className="flex items-center gap-3 mb-3">
      <div className={`p-2.5 rounded-xl transition-all duration-300 group-hover:scale-110 flex-shrink-0 ${account.verified ? "bg-emerald-500/10" : "bg-primary/10"}`}>
        <span className={account.verified ? "text-emerald-400" : "text-primary"}>
          {platformIcons[account.platform as PlatformType]}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-display font-bold truncate">{account.username}</span>
          <span className="text-xs px-2 py-0.5 rounded-lg bg-secondary/50 text-muted-foreground capitalize">{platformLabels[account.platform as PlatformType]}</span>
          {account.verified && (
            <span className="status status-success"><span className="status-dot" />Verified</span>
          )}
        </div>
        {account.profile_url && (
          <a href={account.profile_url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary/60 hover:text-primary flex items-center gap-1 mt-0.5 transition-colors duration-200 truncate">
            View Profile <ExternalLink className="h-3 w-3 flex-shrink-0" />
          </a>
        )}
      </div>
      <Button variant="ghost" size="icon" onClick={() => onDelete(account.id)} aria-label={`Delete ${account.platform} account ${account.username}`} className="text-destructive hover:text-destructive hover:bg-destructive/10 rounded-lg flex-shrink-0 h-11 w-11">
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
    
    {!account.verified && (
      <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-border/15">
        <code className="px-2.5 py-1 rounded-lg bg-secondary/30 text-xs font-mono border border-border/20 truncate">{account.verification_code}</code>
        <Button variant="outline" size="icon" onClick={() => onCopy(account.verification_code)} aria-label="Copy verification code" className="rounded-lg border-border/20 h-11 w-11 flex-shrink-0">
          {copiedCode === account.verification_code ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
        <Button
          size="sm" onClick={() => onVerify(account)}
          disabled={verifyingId === account.id}
          className="bg-emerald-500 hover:bg-emerald-600 rounded-lg font-semibold text-xs ml-auto h-11 px-4"
        >
          {verifyingId === account.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><ShieldCheck className="h-3.5 w-3.5 mr-1" />Verify</>}
        </Button>
      </div>
    )}
  </div>
);

const SocialAccounts = () => {
  const { data: accounts, isLoading, isError, refetch } = useMySocialAccounts();
  const createAccount = useCreateSocialAccount();
  const deleteAccount = useDeleteSocialAccount();
  const verifyAccount = useVerifySocialAccount();
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<{ id: string; username: string; verified: boolean } | null>(null);
  const [formData, setFormData] = useState({ platform: "tiktok" as PlatformType, username: "", profile_url: "" });

  const verifiedAccounts = accounts?.filter(a => a.verified) || [];
  const pendingAccounts = accounts?.filter(a => !a.verified) || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.username.trim()) { toast({ title: "Username required", variant: "destructive" }); return; }
    try {
      await createAccount.mutateAsync({ platform: formData.platform, username: formData.username.trim(), profile_url: formData.profile_url.trim() || undefined });
      toast({ title: "Account added! Add verification code to your bio, then click Verify." });
      setIsOpen(false);
      setFormData({ platform: "tiktok", username: "", profile_url: "" });
    } catch (error: unknown) { toast({ title: "Error", description: error instanceof Error ? error.message : "Something went wrong", variant: "destructive" }); }
  };

  // M-14: deleting an account (and its verification, which gates clip
  // submission) needs confirmation — one click on the trash icon must not
  // permanently delete it.
  const handleDelete = (id: string) => {
    const account = accounts?.find((a) => a.id === id);
    if (account) setAccountToDelete({ id: account.id, username: account.username, verified: account.verified });
  };

  const confirmDelete = async () => {
    if (!accountToDelete) return;
    try {
      await deleteAccount.mutateAsync(accountToDelete.id);
      toast({ title: "Account removed" });
    } catch (error: unknown) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Couldn't delete the account.", variant: "destructive" });
    } finally {
      setAccountToDelete(null);
    }
  };

  const handleVerify = async (account: { id: string; platform: PlatformType; username: string; verification_code: string }) => {
    
    setVerifyingId(account.id);
    try {
      await verifyAccount.mutateAsync({ id: account.id, platform: account.platform, username: account.username, verification_code: account.verification_code });
      toast({ title: "Verified!", description: "Your account has been successfully verified." });
    } catch (error: unknown) { toast({ title: "Verification failed", description: error instanceof Error ? error.message : "Something went wrong", variant: "destructive" }); }
    finally { setVerifyingId(null); }
  };

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    toast({ title: "Copied to clipboard" });
    setTimeout(() => setCopiedCode(null), 2000);
  };

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto page-enter">
        {/* Header */}
        <header className="page-header">
          <h1 className="page-header-title">Linked Social Accounts</h1>
          <p className="page-header-sub">Connect TikTok, Instagram or YouTube and verify ownership in your bio — only clips from verified accounts count toward earnings.</p>
          <div className="page-header-actions">
          <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gradient-primary hover:opacity-90 glow-primary-sm btn-shimmer rounded-xl font-display font-bold">
                <Plus className="h-4 w-4 mr-2" />Add Account
              </Button>
            </DialogTrigger>
            <DialogContent className="rounded-2xl">
              <DialogHeader>
                <DialogTitle className="font-display">Add Social Account</DialogTitle>
                <DialogDescription>Link a social media account to verify ownership</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label className="text-muted-foreground/80">Platform</Label>
                  <Select value={formData.platform} onValueChange={(value) => setFormData({ ...formData, platform: value as PlatformType })}>
                    <SelectTrigger className="rounded-xl bg-matte border-border/30"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tiktok">TikTok</SelectItem>
                      <SelectItem value="instagram">Instagram</SelectItem>
                      <SelectItem value="youtube">YouTube</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="text-muted-foreground/80">Username</Label>
                  <Input placeholder="@yourusername" value={formData.username} onChange={(e) => setFormData({ ...formData, username: e.target.value })} className="bg-matte border-border/30 rounded-xl" />
                </div>
                <div className="space-y-2">
                  <Label className="text-muted-foreground/80">Profile URL (optional)</Label>
                  <Input placeholder="https://tiktok.com/@yourusername" value={formData.profile_url} onChange={(e) => setFormData({ ...formData, profile_url: e.target.value })} className="bg-matte border-border/30 rounded-xl" />
                </div>
                <Button type="submit" className="w-full bg-gradient-primary hover:opacity-90 btn-shimmer rounded-xl font-display font-bold" disabled={createAccount.isPending}>
                  {createAccount.isPending ? "Adding..." : "Add Account"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
          </div>
        </header>

        {/* Info box */}
        <div className="p-4 sm:p-5 rounded-2xl bg-elevated border border-line mb-6 flex items-start gap-3">
          <Info className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-display font-bold mb-1">How verification works</p>
            <p className="text-muted-foreground">
              1. Add your account below &bull; 2. Copy the verification code and add it to your bio &bull; 3. Click "Verify" to check
            </p>
          </div>
        </div>

        {/* Accounts */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">{[1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
            <div className="space-y-4">{[1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
          </div>
        ) : isError ? (
          <ErrorState
            title="Couldn't load your social accounts"
            message="Your linked accounts couldn't be loaded. Check your connection and try again."
            onRetry={() => void refetch()}
          />
        ) : accounts?.length === 0 ? (
          <div className="empty-state">
            <Smartphone className="mx-auto h-8 w-8 text-ink-muted" />
            <p className="empty-state-title">No accounts linked</p>
            <p className="empty-state-copy">Link TikTok, Instagram or YouTube, add the verification code to your bio, then verify. Only verified accounts can submit clips that earn.</p>
            <Button onClick={() => setIsOpen(true)} className="mt-2 bg-gradient-primary hover:opacity-90 btn-shimmer rounded-xl font-display font-bold">
              <Plus className="h-4 w-4 mr-2" />Add Your First Account
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Pending Column */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <h2 className="text-sm font-display font-bold uppercase tracking-wider"><span className="status status-warning"><span className="status-dot" />Pending ({pendingAccounts.length})</span></h2>
              </div>
              {pendingAccounts.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">All accounts verified</p>
                  <p className="empty-state-copy">Every linked account is verified. Add another platform from the button above if you post there too.</p>
                </div>
              ) : (
                <div className="space-y-3 stagger-enter">
                  {pendingAccounts.map((account) => (
                    <AccountCard
                      key={account.id}
                      account={account}
                      onVerify={handleVerify}
                      onDelete={handleDelete}
                      onCopy={copyCode}
                      copiedCode={copiedCode}
                      verifyingId={verifyingId}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Verified Column */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <h2 className="text-sm font-display font-bold uppercase tracking-wider"><span className="status status-success"><span className="status-dot" />Verified ({verifiedAccounts.length})</span></h2>
              </div>
              {verifiedAccounts.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">No verified accounts yet</p>
                  <p className="empty-state-copy">Verify a pending account below — copy its code into your bio, then click Verify. Clips only earn from verified accounts.</p>
                </div>
              ) : (
                <div className="space-y-3 stagger-enter">
                  {verifiedAccounts.map((account) => (
                    <AccountCard
                      key={account.id}
                      account={account}
                      onVerify={handleVerify}
                      onDelete={handleDelete}
                      onCopy={copyCode}
                      copiedCode={copiedCode}
                      verifyingId={verifyingId}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <AlertDialog open={!!accountToDelete} onOpenChange={(open) => !open && setAccountToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this account?</AlertDialogTitle>
            <AlertDialogDescription>
              {accountToDelete?.username} will be unlinked from your profile.
              {accountToDelete?.verified
                ? " It is verified — deleting it removes the verification, and you won't be able to submit clips with this account until you link and verify it again."
                : ""}
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()} className="bg-destructive hover:bg-destructive/90">
              Delete Account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
};

export default SocialAccounts;