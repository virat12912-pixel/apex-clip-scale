import { useState, useRef, useEffect } from "react";
import { AppLayout } from "@/components/app/AppLayout";
import { User, Mail, Edit, Save, Upload, Wallet, AlertCircle, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useCreatorStats } from "@/hooks/useStats";
import { Skeleton } from "@/components/ui/skeleton";
import { mapErrorToUserMessage, logError } from "@/lib/errorMapping";
import { providerLabel, isOAuthProvider } from "@/lib/authProvider";
import { ElevatedCard, ElevatedCardContent, ElevatedCardHeader, ElevatedCardTitle } from "@/components/ui/elevated-card";
import { SectionDivider } from "@/components/ui/section-divider";
import { ErrorState } from "@/components/ui/ErrorState";

const SOLANA_WALLET_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const validateSolanaWallet = (address: string): boolean => {
  if (!address) return true;
  return SOLANA_WALLET_REGEX.test(address);
};

// Same standard as the Solana check above: non-empty, well-formed address.
const PAYPAL_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validatePaypalEmail = (email: string): boolean => {
  if (!email) return true;
  return PAYPAL_EMAIL_REGEX.test(email);
};

const Profile = () => {
  const { profile, role, refreshProfile, user, isLoading: authLoading } = useAuth();
  const { data: stats, isError: statsError, refetch: refetchStats } = useCreatorStats();
  const { toast } = useToast();
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState({
    full_name: "", bio: "", payout_method: "paypal", payout_email: "", solana_wallet_address: "",
  });
  const [walletError, setWalletError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  // E9: profile fields had no length limit — a 500-char name and a
  // 5,000-char bio round-tripped to the database. Sensible caps, enforced
  // in the form (maxlength) and at save time (clear message).
  const MAX_NAME_LENGTH = 100;
  const MAX_BIO_LENGTH = 500;

  useEffect(() => {
    if (profile) {
      setFormData({
        full_name: profile.full_name || "", bio: profile.bio || "",
        payout_method: profile.payout_method || "paypal", payout_email: profile.payout_email || "",
        solana_wallet_address: profile.solana_wallet_address || "",
      });
    }
  }, [profile]);

  const handleWalletChange = (value: string) => {
    setFormData({ ...formData, solana_wallet_address: value });
    if (value && !validateSolanaWallet(value)) {
      setWalletError("Invalid Solana wallet address (must be 32-44 Base58 characters)");
    } else { setWalletError(null); }
  };

  const handleEmailChange = (value: string) => {
    setFormData({ ...formData, payout_email: value });
    if (value && !validatePaypalEmail(value)) {
      setEmailError("Enter a valid email address");
    } else { setEmailError(null); }
  };

  const handleSave = async () => {
    if (formData.full_name.trim().length > MAX_NAME_LENGTH) {
      toast({ title: "Name too long", description: `Please keep your name to ${MAX_NAME_LENGTH} characters or fewer.`, variant: "destructive" });
      return;
    }
    if (formData.bio.trim().length > MAX_BIO_LENGTH) {
      toast({ title: "Bio too long", description: `Please keep your bio to ${MAX_BIO_LENGTH} characters or fewer.`, variant: "destructive" });
      return;
    }
    if (formData.payout_method === "paypal" && formData.payout_email) {
      if (!validatePaypalEmail(formData.payout_email)) {
        toast({ title: "Invalid PayPal email", description: "Please enter a valid PayPal email address", variant: "destructive" });
        return;
      }
    }
    if (formData.payout_method === "usdc_solana" && formData.solana_wallet_address) {
      if (!validateSolanaWallet(formData.solana_wallet_address)) {
        toast({ title: "Invalid wallet address", description: "Please enter a valid Solana wallet address", variant: "destructive" });
        return;
      }
    }
    setIsSaving(true);
    try {
      const updateData: Record<string, string | null> = {
        full_name: formData.full_name.trim(), bio: formData.bio.trim(), payout_method: formData.payout_method,
      };
      // M-15: clear the inactive payout method's stored value so stale
      // credentials are never left in the DB after switching methods.
      if (formData.payout_method === "paypal") {
        updateData.payout_email = formData.payout_email.trim();
        updateData.solana_wallet_address = null;
      } else if (formData.payout_method === "usdc_solana") {
        updateData.solana_wallet_address = formData.solana_wallet_address.trim();
        updateData.payout_email = null;
      }
      if (!user?.id) throw new Error("Not authenticated");
      const { error } = await supabase.from("profiles").update(updateData).eq("id", user.id);
      if (error) throw error;
      await refreshProfile();
      setIsEditing(false);
      toast({ title: "Profile updated" });
    } catch (error: unknown) {
      logError("Profile:handleSave", error);
      toast({ title: "Error", description: mapErrorToUserMessage(error), variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !user) return;
    if (!file.type.startsWith("image/")) { toast({ title: "Invalid file", description: "Please upload an image file", variant: "destructive" }); return; }
    if (file.size > 2 * 1024 * 1024) { toast({ title: "File too large", description: "Maximum file size is 2MB", variant: "destructive" }); return; }
    setUploading(true);
    try {
      const fileExt = file.name.split(".").pop();
      const filePath = `${user.id}/avatar.${fileExt}`;
      const { error: uploadError } = await supabase.storage.from("avatars").upload(filePath, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(filePath);
      const { error: updateError } = await supabase.from("profiles").update({ avatar_url: publicUrl }).eq("id", user.id);
      if (updateError) throw updateError;
      await refreshProfile();
      toast({ title: "Avatar updated!" });
    } catch (error: unknown) {
      logError("Profile:handleAvatarUpload", error);
      toast({ title: "Upload failed", description: mapErrorToUserMessage(error), variant: "destructive" });
    } finally { setUploading(false); }
  };

  const statItems = [
    { label: "Total Clips", value: stats?.totalClips?.toString() || "0" },
    { label: "Total Views", value: stats?.totalViews ? (stats.totalViews >= 1000000 ? (stats.totalViews / 1000000).toFixed(1) + "M" : stats.totalViews >= 1000 ? (stats.totalViews / 1000).toFixed(1) + "K" : stats.totalViews.toString()) : "0" },
    { label: "Approved Clips", value: stats?.approvedClips?.toString() || "0" },
    { label: "Total Earnings", value: `$${(stats?.totalEarnings || 0).toFixed(0)}` },
  ];

  // U-LOW-09: the form used to render immediately with empty fields
  // while the profile was still loading — show skeletons instead.
  if (authLoading) {
    return (
      <AppLayout title="My Profile">
        <div className="max-w-4xl mx-auto page-enter space-y-6">
          <Skeleton className="h-36 sm:h-52 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="My Profile">
      <div className="max-w-4xl mx-auto page-enter">
        {/* Enhanced profile header with gradient */}
        <div className="relative mb-8">
          <div className="h-36 sm:h-52 rounded-2xl overflow-hidden relative">
            {/* Animated gradient background */}
            <div className="absolute inset-0 bg-gradient-to-r from-primary/20 via-primary/8 to-transparent" />
            <div className="absolute inset-0 mesh-bg opacity-50" />
            <div className="absolute top-4 right-8 w-32 h-32 bg-primary/15 rounded-full blur-[60px] animate-pulse-glow" />
            <div className="absolute bottom-4 left-16 w-20 h-20 bg-primary/10 rounded-full blur-[40px] float" />
          </div>
          <div className="absolute -bottom-16 left-6 flex items-end gap-4">
            {/* M-15: the avatar is a real button with an accessible name so
                keyboard users can change it too. */}
            <button
              type="button"
              aria-label="Change avatar"
              onClick={() => fileInputRef.current?.click()}
              className="relative w-28 h-28 rounded-2xl bg-gradient-primary flex items-center justify-center text-3xl font-display font-bold text-primary-foreground border-4 border-background overflow-hidden cursor-pointer group shadow-xl shadow-primary/20 transition-all duration-300 hover:shadow-primary/40"
            >
              {profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="Avatar" className="w-full h-full object-cover" />
              ) : (
                profile?.full_name?.charAt(0) || "U"
              )}
              <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                <Upload className="h-6 w-6 text-white" />
              </div>
              {uploading && (
                <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                  <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                </div>
              )}
            </button>
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
          </div>
          <div className="absolute bottom-4 right-4">
            <Button 
              variant={isEditing ? "default" : "outline"} 
              onClick={() => isEditing ? handleSave() : setIsEditing(true)}
              disabled={isSaving}
              className={isEditing ? "bg-gradient-primary hover:opacity-90 glow-primary-sm btn-shimmer rounded-xl" : "rounded-xl border-border/30 hover:border-primary/30"}
            >
              {isEditing ? <><Save className="h-4 w-4 mr-2" />{isSaving ? "Saving..." : "Save"}</> : <><Edit className="h-4 w-4 mr-2" />Edit</>}
            </Button>
          </div>
        </div>

        <div className="mt-20 grid lg:grid-cols-3 gap-6 stagger-enter">
          <div className="lg:col-span-2 space-y-6">
            <ElevatedCard variant="elevated" className="rounded-2xl">
              <ElevatedCardHeader>
                <ElevatedCardTitle className="section-header font-display">Profile Information</ElevatedCardTitle>
              </ElevatedCardHeader>
              <ElevatedCardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="profile-full-name" className="text-muted-foreground/80">Full Name</Label>
                  <Input id="profile-full-name" value={formData.full_name} maxLength={MAX_NAME_LENGTH} onChange={(e) => setFormData({...formData, full_name: e.target.value})} disabled={!isEditing} className="h-12 bg-card/50 border-border/30 rounded-xl" />
                  {isEditing && (
                    <p className="text-xs text-muted-foreground">{formData.full_name.length}/{MAX_NAME_LENGTH} characters</p>
                  )}
                </div>
                {/* Discord/Google users never typed their email in — the
                    provider handed it over — so no email field is shown
                    here, only how they signed in. Email users keep the
                    email field. */}
                {isOAuthProvider(profile?.auth_provider) ? (
                  <div className="space-y-2">
                    <Label className="text-muted-foreground/80">Sign-in method</Label>
                    <p className="text-sm font-medium">Signed in with {providerLabel(profile?.auth_provider)}</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="profile-email" className="text-muted-foreground/80">Email</Label>
                    <Input id="profile-email" value={profile?.email || ""} disabled className="h-12 bg-card/50 border-border/30 rounded-xl" />
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="profile-bio" className="text-muted-foreground/80">Bio</Label>
                  <Textarea id="profile-bio" value={formData.bio} maxLength={MAX_BIO_LENGTH} onChange={(e) => setFormData({...formData, bio: e.target.value})} disabled={!isEditing} className="min-h-[100px] bg-card/50 border-border/30 rounded-xl resize-none" />
                  {isEditing && (
                    <p className="text-xs text-muted-foreground">{formData.bio.length}/{MAX_BIO_LENGTH} characters</p>
                  )}
                </div>
                
                <SectionDivider variant="gradient" size="sm" />
                <div>
                  <h3 className="font-display font-bold mb-4 flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-primary" />
                    Payment Details
                  </h3>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="profile-payout-method" className="text-muted-foreground/80">Payout Method</Label>
                      <Select value={formData.payout_method} onValueChange={(value) => setFormData({...formData, payout_method: value})} disabled={!isEditing}>
                        <SelectTrigger id="profile-payout-method" className="h-12 bg-card/50 border-border/30 rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="paypal">PayPal</SelectItem>
                          <SelectItem value="usdc_solana">USDC (Solana)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {formData.payout_method === "paypal" && (
                      <div className="space-y-2">
                        <Label htmlFor="profile-paypal-email" className="text-muted-foreground/80">PayPal Email</Label>
                        <Input id="profile-paypal-email" value={formData.payout_email} onChange={(e) => handleEmailChange(e.target.value)} disabled={!isEditing} placeholder="your@paypal.email" className={`h-12 bg-card/50 border-border/30 rounded-xl ${emailError ? "border-destructive" : ""}`} />
                        {emailError && <p className="text-sm text-destructive flex items-center gap-1"><AlertCircle className="h-3 w-3" />{emailError}</p>}
                      </div>
                    )}
                    {formData.payout_method === "usdc_solana" && (
                      <div className="space-y-2">
                        <Label htmlFor="profile-solana-wallet" className="text-muted-foreground/80">Solana Wallet Address</Label>
                        <Input id="profile-solana-wallet" value={formData.solana_wallet_address} onChange={(e) => handleWalletChange(e.target.value)} disabled={!isEditing} placeholder="Your Solana wallet address" className={`h-12 bg-card/50 border-border/30 rounded-xl font-mono text-sm ${walletError ? "border-destructive" : ""}`} />
                        {walletError && <p className="text-sm text-destructive flex items-center gap-1"><AlertCircle className="h-3 w-3" />{walletError}</p>}
                      </div>
                    )}
                  </div>
                </div>
              </ElevatedCardContent>
            </ElevatedCard>

            <ElevatedCard variant="glass" className="rounded-2xl">
              <ElevatedCardHeader>
                <ElevatedCardTitle className="section-header font-display">Stats</ElevatedCardTitle>
              </ElevatedCardHeader>
              <ElevatedCardContent>
                {statsError ? (
                  <ErrorState
                    title="Couldn't load your stats"
                    message="Your clip stats couldn't be loaded. Check your connection and try again."
                    onRetry={() => void refetchStats()}
                  />
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {statItems.map((stat) => (
                      <div key={stat.label} className="text-center p-4 rounded-xl bg-secondary/20 border border-border/15 transition-all duration-300 hover:border-primary/15 hover:-translate-y-0.5 group">
                        <div className="text-2xl font-display font-bold text-primary transition-all duration-300 group-hover:scale-105">{stat.value}</div>
                        <div className="text-sm text-muted-foreground/80">{stat.label}</div>
                      </div>
                    ))}
                  </div>
                )}
              </ElevatedCardContent>
            </ElevatedCard>
          </div>

          <div className="space-y-6">
            <ElevatedCard variant="spotlight" className="rounded-2xl">
              <ElevatedCardHeader>
                <ElevatedCardTitle className="font-display">Account Info</ElevatedCardTitle>
              </ElevatedCardHeader>
              <ElevatedCardContent className="space-y-4">
                <div className="flex items-center gap-3 text-sm group">
                  <div className="p-2.5 rounded-xl bg-primary/10 transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110 shrink-0"><User className="h-4 w-4 text-primary" /></div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground/80 text-xs">Role</div>
                    <div className="font-display font-bold capitalize">{role}</div>
                  </div>
                </div>
                {isOAuthProvider(profile?.auth_provider) ? (
                  <div className="flex items-center gap-3 text-sm group">
                    <div className="p-2.5 rounded-xl bg-primary/10 transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110 shrink-0"><LogIn className="h-4 w-4 text-primary" /></div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground/80 text-xs">Sign-in method</div>
                      <div className="font-semibold break-words">Signed in with {providerLabel(profile?.auth_provider)}</div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 text-sm group">
                    <div className="p-2.5 rounded-xl bg-primary/10 transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110 shrink-0"><Mail className="h-4 w-4 text-primary" /></div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground/80 text-xs">Email</div>
                      <div className="font-semibold break-all">{profile?.email}</div>
                    </div>
                  </div>
                )}
              </ElevatedCardContent>
            </ElevatedCard>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};

export default Profile;
