import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowRight, Eye, EyeOff, ArrowLeft, Shield, TrendingUp, Mail } from "lucide-react";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import logo from "@/assets/logo.png";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { supabase, supabaseConfigured } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { OtpSignIn } from "@/components/auth/OtpSignIn";
import { RolePicker } from "@/components/auth/RolePicker";
import { LoadingState } from "@/components/ui/loading";
import { z } from "zod";

const emailSchema = z.string().email("Invalid email address");
const passwordSchema = z.string().min(6, "Password must be at least 6 characters");

// V4 (hCaptcha): the PUBLIC site key. Hardcoded like the Supabase URL/key
// in client.ts — the Lovable production build does not reliably supply env
// vars. The secret key never lives in code; it goes in Supabase only.
const HCAPTCHA_SITEKEY = "1d80a9c8-199c-465e-9338-008041e255ce";

type RoleType = "creator" | "brand";
type AuthMode = "password" | "code";

const DiscordIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 mr-2 fill-current" xmlns="http://www.w3.org/2000/svg">
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885 1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.319 13.58.647 18.058a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.13c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.099.246.198.373.292a.077.077 0 0 1-.007.13 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03ZM8.02 15.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.095 2.157 2.418 0 1.334-.956 2.419-2.157 2.419Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.095 2.157 2.418 0 1.334-.946 2.419-2.157 2.419Z" />
  </svg>
);

const AppleIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 mr-2 fill-current" xmlns="http://www.w3.org/2000/svg">
    <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.356-2.063-.156-3.92 1.178-4.612 1.178zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.702" />
  </svg>
);

const GoogleIcon = () => (
  <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
  </svg>
);

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [mode, setMode] = useState<AuthMode>("password");
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<RoleType>("creator");
  const [isLoading, setIsLoading] = useState(false);
  // F-19: shown instead of navigating when sign-up succeeded but no
  // session exists yet (email confirmation enabled).
  const [emailConfirmationSent, setEmailConfirmationSent] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  // V4 (hCaptcha): the widget token for this attempt. One widget serves
  // sign-in, sign-up and forgot-password; the token is single-use, so
  // the widget is reset after every attempt.
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<HCaptcha>(null);
  const resetCaptcha = () => {
    try { captchaRef.current?.resetCaptcha(); } catch { /* widget not mounted — nothing to reset */ }
    setCaptchaToken(null);
  };
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { signIn, signUp, user, role: authRole, isLoading: authLoading, roleLoaded } = useAuth();

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || "/dashboard";

  // Social sign-in carries no role, so the account used to land with no
  // choice at all. Ask once, right after sign-in.
  const [roleChoiceDone, setRoleChoiceDone] = useState<boolean>(() => {
    try {
      return localStorage.getItem("amplify-role-chosen") !== null;
    } catch {
      return false;
    }
  });
  // Skipped when the role was already claimed — e.g. Google/Discord
  // sign-in claimed the role picked here via the H-4 pending-role key
  // in useAuth.
  const needsRoleChoice =
    !!user && roleLoaded && !authRole && !roleChoiceDone && user.app_metadata?.provider !== "email";

  useEffect(() => {
    if (user && !authLoading && !needsRoleChoice) {
      navigate(from, { replace: true });
    }
  }, [user, authLoading, needsRoleChoice, from, navigate]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <LoadingState label="Checking your session…" withLine />
      </div>
    );
  }

  if (user && needsRoleChoice) {
    return (
      <RolePicker
        onDone={(picked) => {
          setRoleChoiceDone(true);
          navigate(picked === "brand" ? "/brand-application" : from, { replace: true });
        }}
      />
    );
  }

  if (user) return null;

  const validateForm = () => {
    const newErrors: { email?: string; password?: string } = {};
    try { emailSchema.parse(email); } catch { newErrors.email = "Invalid email address"; }
    try { passwordSchema.parse(password); } catch { newErrors.password = "Password must be at least 6 characters"; }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleForgotPassword = async () => {
    if (!email) {
      toast({ title: "Enter your email", description: "Please enter your email address first", variant: "destructive" });
      return;
    }
    // V4: the reset email needs the same CAPTCHA token as sign-in.
    if (!captchaToken) {
      toast({ title: "Complete the CAPTCHA", description: "Please complete the CAPTCHA first", variant: "destructive" });
      return;
    }
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
        captchaToken,
      });
      if (error) throw error;
      toast({ title: "Check your email", description: "We've sent you a password reset link." });
    } catch (error: unknown) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Something went wrong", variant: "destructive" });
    } finally {
      // Token is single-use — reset so the next attempt gets a fresh one.
      resetCaptcha();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    // V4: block submit until the CAPTCHA is completed.
    if (!captchaToken) {
      toast({ title: "Complete the CAPTCHA", description: "Please complete the CAPTCHA first", variant: "destructive" });
      return;
    }
    setIsLoading(true);
    try {
      if (isLogin) {
        const { error } = await signIn(email, password, captchaToken);
        if (error) {
          toast({ title: "Error signing in", description: error.message === "Invalid login credentials" ? "Invalid email or password. Please try again." : error.message, variant: "destructive" });
          return;
        }
        toast({ title: "Welcome back!", description: "Redirecting to dashboard..." });
        navigate(from, { replace: true });
      } else {
        const { error, needsEmailConfirmation } = await signUp(email, password, name, role, captchaToken);
        if (error) {
          toast({ title: "Error creating account", description: error.message.includes("already registered") ? "This email is already registered. Please sign in instead." : error.message, variant: "destructive" });
          return;
        }
        // F-19: no session yet — email confirmation is on. Do NOT navigate
        // (ProtectedRoute would just bounce back to /auth); show the
        // "check your email" state instead.
        if (needsEmailConfirmation) {
          setEmailConfirmationSent(true);
          return;
        }
        toast({ title: "Account created!", description: role === "brand" ? "Redirecting to brand application..." : "Redirecting to dashboard..." });
        navigate(role === "brand" ? "/brand-application" : "/dashboard", { replace: true });
      }
    } finally {
      setIsLoading(false);
      // Token is single-use — reset so the next attempt gets a fresh one.
      resetCaptcha();
    }
  };

  const handleOAuth = async (provider: "google" | "apple" | "discord") => {
    setIsLoading(true);
    try {
      if (provider === "apple") {
        // Apple is not in the fix repo's Auth flow; the new-ui keeps it
        // on the Lovable auth wrapper, which supports it.
        const { error } = await lovable.auth.signInWithOAuth(provider, {
          redirect_uri: `${window.location.origin}/dashboard`,
        });
        if (error) throw error;
        return;
      }
      // Google and Discord go direct to Supabase (the Lovable auth
      // broker only supports google/apple/microsoft, so Discord cannot
      // go through it). The published build ships without the Supabase
      // values, so the OAuth return has no real client to land on — say
      // so plainly instead of sending the user on a round trip that can
      // never sign them in.
      if (!supabaseConfigured) {
        toast({ title: "Sign-in unavailable", description: "The site's backend connection isn't set up yet, so this sign-in can't complete. It works once the Supabase values are set in Lovable and the site is republished.", variant: "destructive" });
        return;
      }
      // H-4: OAuth carries no role metadata, so remember the role the
      // user picked here; useAuth claims it on first profile load if no
      // role row exists yet.
      try { window.localStorage.setItem("amplify_pending_oauth_role", role); } catch { /* storage unavailable — role claim skipped */ }
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/dashboard` },
      });
      if (error) throw error;
    } catch (err: unknown) {
      toast({ title: "Error", description: err instanceof Error ? err.message : "Something went wrong", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex">
      {/* Left side - Form */}
      <div className="flex-1 flex flex-col justify-center px-4 sm:px-6 lg:px-20 xl:px-24">
        <div className="mx-auto w-full max-w-sm animate-fade-up">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-ink-secondary hover:text-foreground transition-colors duration-200 mb-8 group"
          >
            <ArrowLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-1" />
            Back to home
          </Link>

          <div className="flex items-center gap-2.5 mb-10">
            <img src={logo} alt="Amplify" className="w-11 h-11 rounded-xl" />
            <span className="font-display font-bold text-2xl tracking-tight">Amplify</span>
          </div>

          <div className="mb-8">
            <h1 className="text-3xl font-display font-bold mb-2 tracking-tight">
              {isLogin ? "Welcome back" : "Create your account"}
            </h1>
            <p className="text-ink-secondary">
              {isLogin
                ? "Sign in to pick up where you left off"
                : "Start earning or scaling your content today"}
            </p>
          </div>

          {/* F-19: email-confirmation state — replaces the form until
              the user confirms and signs in. */}
          {emailConfirmationSent ? (
            <div className="p-6 rounded-2xl bg-elevated border border-line text-center space-y-3">
              <Shield className="h-10 w-10 mx-auto text-primary" />
              <h2 className="text-xl font-display font-bold">Check your email</h2>
              <p className="text-sm text-ink-secondary">
                We sent a confirmation link to <span className="text-foreground font-medium">{email}</span>.
                Click it, then sign in — your account is ready after that.
              </p>
              {role === "brand" && (
                <p className="text-sm text-ink-secondary">
                  Choosing “brand” starts an application: after you sign in,
                  submit the brand application and an admin will approve it.
                </p>
              )}
              <Button
                variant="outline"
                className="w-full"
                onClick={() => { setEmailConfirmationSent(false); setIsLogin(true); }}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
          <>
          {/* Password / email-code toggle */}
          <div className="mb-6 flex gap-1 rounded-full border border-line bg-raised p-1">
            <button
              type="button"
              onClick={() => setMode("password")}
              className={`flex-1 rounded-full px-4 py-2 text-sm font-semibold transition-all ${
                mode === "password" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Password
            </button>
            <button
              type="button"
              onClick={() => setMode("code")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-all ${
                mode === "code" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Email code
            </button>
          </div>

          {mode === "code" ? (
            <OtpSignIn />
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {!isLogin && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="name" className="text-sm text-muted-foreground">Full Name</Label>
                    <Input id="name" type="text" placeholder="John Doe" value={name} onChange={(e) => setName(e.target.value)} required={!isLogin} className="h-12 bg-elevated border-line rounded-xl focus:border-primary/40 focus:bg-elevated transition-all duration-200" />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-sm text-muted-foreground">I want to...</Label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setRole("creator")}
                        className={`p-4 rounded-xl border-2 text-left transition-all duration-300 ${
                          role === "creator"
                            ? "border-platinum bg-platinum/10 shadow-[0_0_20px_hsl(0_0%_100%/0.08)]"
                            : "border-line hover:border-line-highlight hover:bg-white/5"
                        }`}
                      >
                        <div className="font-display font-bold mb-1">Create Clips</div>
                        <div className="text-xs text-ink-muted">Earn money by clipping content</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole("brand")}
                        className={`p-4 rounded-xl border-2 text-left transition-all duration-300 ${
                          role === "brand"
                            ? "border-platinum bg-platinum/10 shadow-[0_0_20px_hsl(0_0%_100%/0.08)]"
                            : "border-line hover:border-line-highlight hover:bg-white/5"
                        }`}
                      >
                        <div className="font-display font-bold mb-1">Launch Campaigns</div>
                        <div className="text-xs text-ink-muted">Scale your content reach</div>
                      </button>
                    </div>
                  </div>
                  {/* F-19: the "brand" choice is an application, not an
                      instant role — say so here, before signup. */}
                  {role === "brand" && (
                    <p className="text-xs text-ink-muted">
                      Choosing “brand” starts an application. After you sign in you’ll
                      submit a brand application and an admin approves it.
                    </p>
                  )}
                </>
              )}

              <div className="space-y-2">
                <Label htmlFor="email" className="text-sm text-muted-foreground">Email</Label>
                <Input
                  id="email" type="email" placeholder="you@example.com" value={email}
                  onChange={(e) => { setEmail(e.target.value); setErrors(prev => ({ ...prev, email: undefined })); }}
                  required
                  className={`h-12 bg-elevated border-line rounded-xl focus:border-primary/40 focus:bg-elevated transition-all duration-200 ${errors.email ? "border-destructive" : ""}`}
                />
                {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
              </div>

              <div className="space-y-2">
                <Label htmlFor="password" className="text-sm text-muted-foreground">Password</Label>
                <div className="relative">
                  <Input
                    id="password" type={showPassword ? "text" : "password"} placeholder="••••••••" value={password}
                    onChange={(e) => { setPassword(e.target.value); setErrors(prev => ({ ...prev, password: undefined })); }}
                    required
                    className={`h-12 bg-elevated border-line rounded-xl pr-12 focus:border-primary/40 focus:bg-elevated transition-all duration-200 ${errors.password ? "border-destructive" : ""}`}
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-4 top-1/2 -translate-y-1/2 text-ink-muted hover:text-foreground transition-colors duration-200">
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
                {errors.password && <p className="text-xs text-destructive">{errors.password}</p>}
              </div>

              {isLogin && (
                <div className="flex justify-end">
                  <button type="button" onClick={handleForgotPassword} className="text-sm text-primary/70 hover:text-primary transition-colors duration-200">
                    Forgot password?
                  </button>
                </div>
              )}

              {/* V4 (hCaptcha): one widget serves sign-in, sign-up and
                  forgot-password. Dark theme to match the site. The token
                  is passed through useAuth as options.captchaToken; GoTrue
                  ignores it while CAPTCHA is disabled in Supabase. */}
              <div className="flex justify-center">
                <HCaptcha
                  ref={captchaRef}
                  sitekey={HCAPTCHA_SITEKEY}
                  theme="dark"
                  onVerify={(token) => setCaptchaToken(token)}
                  onExpire={() => setCaptchaToken(null)}
                  onError={() => setCaptchaToken(null)}
                />
              </div>

              <Button
                type="submit" size="lg"
                className="w-full h-12 bg-gradient-primary hover:opacity-90 transition-all duration-300 glow-primary-sm btn-shimmer rounded-xl font-display font-bold text-base"
                disabled={isLoading}
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                    {isLogin ? "Signing in..." : "Creating account..."}
                  </span>
                ) : (
                  <>
                    {isLogin ? "Sign In" : "Create Account"}
                    <ArrowRight className="ml-2 h-5 w-5" />
                  </>
                )}
              </Button>
            </form>
          )}

          {/* Divider */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-line" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-background px-3 text-ink-muted">or continue with</span>
            </div>
          </div>

          {/* Social sign-in: one identity, two doors */}
          <div className="space-y-3">
            <Button
              type="button"
              variant="outline"
              className="w-full h-12 rounded-xl border-line bg-elevated hover:bg-raised transition-all duration-200 font-medium"
              onClick={() => void handleOAuth("google")}
              disabled={isLoading}
            >
              <GoogleIcon />
              Continue with Google
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full h-12 rounded-xl border-line bg-elevated hover:bg-raised transition-all duration-200 font-medium"
              onClick={() => void handleOAuth("apple")}
              disabled={isLoading}
            >
              <AppleIcon />
              Continue with Apple
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full h-12 rounded-xl border-line bg-elevated hover:bg-raised transition-all duration-200 font-medium"
              onClick={() => void handleOAuth("discord")}
              disabled={isLoading}
            >
              <DiscordIcon />
              Continue with Discord
            </Button>
          </div>

          <p className="mt-8 text-center text-ink-secondary">
            {isLogin ? "Don't have an account?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => { setIsLogin(!isLogin); setErrors({}); }}
              className="text-primary hover:underline font-semibold"
            >
              {isLogin ? "Sign up" : "Sign in"}
            </button>
          </p>
          </>
          )}
        </div>
      </div>

      {/* Right side - Visual: titanium statue panel */}
      <div className="hidden lg:flex flex-1 relative overflow-hidden bg-obsidian">
        <img src="/images/hero-statue.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-b from-obsidian/70 via-obsidian/20 to-obsidian/90" />
        <div className="absolute inset-0 texture-mesh opacity-40" />
        <div className="absolute inset-0 dot-grid opacity-30" />

        <div className="relative z-10 flex flex-col justify-center px-16">
          <h2 className="text-5xl font-display font-bold mb-5 leading-tight">
            Clip. Post.
            <br />
            <span className="text-gradient">Get paid.</span>
          </h2>
          <p className="text-lg text-ink-secondary mb-10 max-w-md">
            Pick a campaign, post a clip, and watch verified views turn into money.
            Brands see every view as it lands.
          </p>

          <div className="space-y-5 mb-10">
            <div className="flex items-center gap-4 group">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110">
                <Shield className="w-5 h-5 text-primary" />
              </div>
              <div>
                <div className="font-display font-bold">Views are checked, not claimed</div>
                <div className="text-sm text-ink-muted">We read views from the platform, not from screenshots</div>
              </div>
            </div>
            <div className="flex items-center gap-4 group">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110">
                <TrendingUp className="w-5 h-5 text-primary" />
              </div>
              <div>
                <div className="font-display font-bold">Pay you can work out by hand</div>
                <div className="text-sm text-ink-muted">The rate, the minimums and the caps are on every campaign card</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-obsidian/60 border border-line-highlight backdrop-blur-sm effect-metal-frame transition-all duration-300 hover:border-platinum/30">
              <div className="text-3xl font-display font-bold text-primary mb-1">2.4M+</div>
              <div className="text-sm text-ink-muted">Views Delivered</div>
            </div>
            <div className="p-5 rounded-2xl bg-obsidian/60 border border-line-highlight backdrop-blur-sm effect-metal-frame transition-all duration-300 hover:border-platinum/30">
              <div className="text-3xl font-display font-bold text-primary mb-1">500+</div>
              <div className="text-sm text-ink-muted">Active Creators</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Auth;
