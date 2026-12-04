import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Key, Bell, Trash2, Eye, EyeOff, User, Wallet, Smartphone, Shield, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router-dom";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ErrorState } from "@/components/ui/ErrorState";

type PrefKey = "email" | "submissions" | "payouts";
type PrefColumn = "email_notifications" | "submission_notifications" | "payout_notifications";

const PREF_COLUMNS: Record<PrefKey, PrefColumn> = {
  email: "email_notifications",
  submissions: "submission_notifications",
  payouts: "payout_notifications",
};

const readPreference = (profile: unknown, column: PrefColumn): boolean | undefined => {
  if (typeof profile !== "object" || profile === null) return undefined;
  const value = Reflect.get(profile, column);
  return typeof value === "boolean" ? value : undefined;
};

type AccountDeletionRequest = {
  user_id: string;
  email: string;
  status: "pending";
};

const insertAccountDeletionRequest = async (request: AccountDeletionRequest) => {
  const from = supabase.from.bind(supabase) as unknown as (
    table: "account_deletion_requests",
  ) => {
    insert: (values: AccountDeletionRequest) => PromiseLike<{
      error: { message: string } | null;
    }>;
  };

  return from("account_deletion_requests").insert(request);
};

const Settings = () => {
  const { signOut, user } = useAuth();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [notifications, setNotifications] = useState({ email: true, submissions: true, payouts: true });
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);

  // H-19: notification preferences are persisted on the profile row.
  const {
    data: savedPrefs,
    isLoading: prefsLoading,
    isError: prefsError,
    refetch: refetchPrefs,
  } = useQuery({
    queryKey: ["notification-preferences", user?.id],
    queryFn: async () => {
      if (!user) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (error) throw error;
      return {
        email: readPreference(data, PREF_COLUMNS.email) ?? true,
        submissions: readPreference(data, PREF_COLUMNS.submissions) ?? true,
        payouts: readPreference(data, PREF_COLUMNS.payouts) ?? true,
      };
    },
    enabled: !!user,
  });

  useEffect(() => {
    if (savedPrefs) {
      setNotifications(savedPrefs);
    }
  }, [savedPrefs]);

  const handleToggleNotification = async (key: PrefKey, checked: boolean) => {
    if (!user) return;
    const previous = notifications;
    setNotifications({ ...notifications, [key]: checked });
    setIsSavingPrefs(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ [PREF_COLUMNS[key]]: checked })
        .eq("id", user.id);
      if (error) throw error;
    } catch {
      setNotifications(previous);
      toast({ title: "Error", description: "Couldn't save that preference. Please try again.", variant: "destructive" });
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) { toast({ title: "Error", description: "Enter your current password", variant: "destructive" }); return; }
    if (newPassword.length < 6) { toast({ title: "Error", description: "Password must be at least 6 characters", variant: "destructive" }); return; }
    if (newPassword !== confirmPassword) { toast({ title: "Error", description: "Passwords do not match", variant: "destructive" }); return; }
    setIsChangingPassword(true);
    try {
      // H-20: verify the current password by re-authenticating before the
      // password can be changed — an unlocked session alone is not enough.
      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: user?.email || "",
        password: currentPassword,
      });
      if (reauthError) throw new Error("Current password is incorrect.");
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast({ title: "Password updated", description: "Your password has been changed successfully." });
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
    } catch (error: unknown) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Couldn't change your password.", variant: "destructive" });
    } finally { setIsChangingPassword(false); }
  };

  // H-18: there is no self-serve deletion endpoint — the honest flow is a
  // deletion *request* handled by support. The dialog says so, and the
  // user is signed out as part of requesting it. Nothing here claims the
  // account was already deleted. The request must actually be recorded
  // first: on failure the user stays signed in and is told to retry.
  const handleDeleteAccount = async () => {
    if (!user) {
      toast({ title: "Not signed in", variant: "destructive" });
      return;
    }
    const { error } = await insertAccountDeletionRequest({
      user_id: user.id,
      email: user.email || "",
      status: "pending",
    });
    if (error) {
      toast({
        title: "Deletion request failed",
        description: "Your request could not be recorded. Please try again or contact support — you are still signed in.",
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Account deletion requested", description: "Your request has been recorded. You've been signed out — support will delete your account and data and confirm once it's done." });
    await signOut();
  };

  // Board Settings panel: Account / Payouts / Connected Accounts /
  // Notifications / Security / Preferences. Account, Payouts and
  // Connected Accounts live on their own pages, so those nav items link
  // out; Notifications, Security and Preferences are sections of this
  // page (preferences are the notification preferences below).
  const navItems = [
    { label: "Account", icon: User, to: "/profile" },
    { label: "Payouts", icon: Wallet, to: "/profile" },
    { label: "Connected Accounts", icon: Smartphone, to: "/social-accounts" },
    { label: "Notifications", icon: Bell, href: "#notifications" },
    { label: "Security", icon: Shield, href: "#security" },
    { label: "Preferences", icon: SlidersHorizontal, href: "#notifications" },
  ];

  return (
    <AppLayout title="Settings" atmosphere="bg-glow-settings">
      <div className="flex flex-col lg:flex-row gap-6 page-enter">
        <nav aria-label="Settings sections" className="lg:w-56 shrink-0">
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible lg:sticky lg:top-24 pb-1 rounded-2xl border border-line bg-elevated p-2">
            {navItems.map((item) => (
              item.to ? (
                <Link
                  key={item.label}
                  to={item.to}
                  className="flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground whitespace-nowrap"
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              ) : (
                <a
                  key={item.label}
                  href={item.href}
                  className="flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground whitespace-nowrap"
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </a>
              )
            ))}
          </div>
        </nav>
        <div className="flex-1 min-w-0 max-w-2xl space-y-6">
        {/* Change Password */}
        <div className="data-panel scroll-mt-24" id="security">
          <div className="data-panel-header">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary/10">
                <Key className="h-5 w-5 text-primary" />
              </div>
              <div>
                <span className="data-panel-title text-base">Change Password</span>
                <p className="text-sm text-ink-muted">Update your account password</p>
              </div>
            </div>
          </div>
          <div className="data-panel-body">
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="currentPassword" className="text-muted-foreground">Current Password</Label>
                <div className="relative">
                  <Input id="currentPassword" type={showPassword ? "text" : "password"} value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="h-12 bg-matte border-border/30 rounded-xl pr-12" placeholder="••••••••" autoComplete="current-password" />
                  <button type="button" aria-label={showPassword ? "Hide passwords" : "Show passwords"} onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground/80 hover:text-foreground transition-colors duration-200">
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="newPassword" className="text-muted-foreground">New Password</Label>
                <Input id="newPassword" type={showPassword ? "text" : "password"} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-12 bg-matte border-border/30 rounded-xl" placeholder="••••••••" autoComplete="new-password" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword" className="text-muted-foreground">Confirm New Password</Label>
                <Input id="confirmPassword" type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="h-12 bg-matte border-border/30 rounded-xl" placeholder="••••••••" autoComplete="new-password" />
              </div>
              <Button type="submit" disabled={isChangingPassword || !currentPassword || !newPassword || !confirmPassword} className="bg-gradient-primary hover:opacity-90 glow-primary-sm btn-shimmer rounded-xl font-display font-bold">
                {isChangingPassword ? "Updating..." : "Update Password"}
              </Button>
            </form>
          </div>
        </div>

        {/* Notifications */}
        <div className="data-panel scroll-mt-24" id="notifications">
          <div className="data-panel-header">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary/10">
                <Bell className="h-5 w-5 text-primary" />
              </div>
              <div>
                <span className="data-panel-title text-base">Notifications</span>
                <p className="text-sm text-ink-muted">
                  Manage your notification preferences{isSavingPrefs ? " — Saving..." : ""}
                </p>
              </div>
            </div>
          </div>
          <div className="data-panel-body space-y-2">
            {/* U-LOW-09: skeletons while the saved preferences load —
                the toggles used to render immediately with defaults. */}
            {prefsLoading ? (
              <div className="space-y-2">
                {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-[68px] rounded-xl" />)}
              </div>
            ) : prefsError ? (
              <ErrorState
                title="Couldn't load notification preferences"
                message="Your saved preferences couldn't be loaded. Check your connection and try again."
                onRetry={() => void refetchPrefs()}
              />
            ) : (
              ([
                { key: "email", title: "Email Notifications", desc: "Receive updates via email" },
                { key: "submissions", title: "Submission Updates", desc: "Get notified when submissions are approved/rejected" },
                { key: "payouts", title: "Payout Notifications", desc: "Get notified when payouts are processed" },
              ] as { key: PrefKey; title: string; desc: string }[]).map((item) => (
                <div key={item.key} className="flex items-center justify-between p-4 rounded-xl hover:bg-white/5 transition-all duration-200">
                  <div>
                    <div className="font-semibold text-sm">{item.title}</div>
                    <div className="text-xs text-ink-muted">{item.desc}</div>
                  </div>
                  <Switch
                    checked={notifications[item.key]}
                    disabled={prefsLoading || isSavingPrefs}
                    onCheckedChange={(checked) => void handleToggleNotification(item.key, checked)}
                  />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Danger Zone */}
        <div className="data-panel border-destructive/15">
          <div className="data-panel-header">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-destructive/10">
                <Trash2 className="h-5 w-5 text-destructive" />
              </div>
              <div>
                <span className="data-panel-title text-base text-destructive">Danger Zone</span>
                <p className="text-sm text-ink-muted">Irreversible actions</p>
              </div>
            </div>
          </div>
          <div className="data-panel-body">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="border-destructive/20 text-destructive hover:bg-destructive/10 rounded-xl">
                  Delete Account
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle className="font-display">Request Account Deletion?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will send a deletion request to support — your account and data will be permanently deleted by our team, not instantly from this page. You will be signed out now, and support will confirm once the deletion is complete.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDeleteAccount} className="bg-destructive hover:bg-destructive/90">Request Deletion</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
        </div>
      </div>
    </AppLayout>
  );
};

export default Settings;
