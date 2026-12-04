import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowRight, Eye, EyeOff, ArrowLeft, Shield, TrendingUp } from "lucide-react";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import logo from "@/assets/logo.png";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { supabase, supabaseConfigured } from "@/integrations/supabase/client";
import { z } from "zod";

const emailSchema = z.string().email("Invalid email address");
const passwordSchema = z.string().min(6, "Password must be at least 6 characters");

// V4 (hCaptcha): the PUBLIC site key. Hardcoded like the Supabase URL/key
// in client.ts — the Lovable production build does not reliably supply env
// vars. The secret key never lives in code; it goes in Supabase only.
const HCAPTCHA_SITEKEY = "1d80a9c8-199c-465e-9338-008041e255ce";

type RoleType = "creator" | "brand";

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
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
  const { signIn, signUp, user, isLoading: authLoading } = useAuth();

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || "/dashboard";

  useEffect(() => {
    if (user && !authLoading) {
      navigate(from, { replace: true });
    }
  }, [user, authLoading, from, navigate]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="h-8 w-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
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

  return (
    <div className="min-h-screen bg-background flex">
      {/* Left side - Form */}
      <div className="flex-1 flex flex-col justify-center px-4 sm:px-6 lg:px-20 xl:px-24">
        <div className="mx-auto w-full max-w-sm animate-fade-up">
          {/* Back to home */}
          <Link 
            to="/" 
            className="inline-flex items-center gap-2 text-sm text-muted-foreground/80 hover:text-foreground transition-colors duration-200 mb-8 group"
          >
            <ArrowLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-1" />
            Back to home
          </Link>

          {/* Logo */}
          <div className="flex items-center gap-2.5 mb-10">
            <img src={logo} alt="Amplify" className="w-11 h-11 rounded-xl" />
            <span className="font-display font-bold text-2xl tracking-tight">Amplify</span>
          </div>

          {/* Header */}
          <div className="mb-8">
            <h1 className="text-3xl font-display font-bold mb-2 tracking-tight">
              {isLogin ? "Welcome back" : "Create your account"}
            </h1>
            <p className="text-muted-foreground/80">
              {isLogin 
                ? "Enter your credentials to access your account" 
                : "Start earning or scaling your content today"
              }
            </p>
          </div>

          {/* F-19: email-confirmation state — replaces the form until
              the user confirms and signs in. */}
          {emailConfirmationSent ? (
            <div className="p-6 rounded-2xl bg-card/50 border border-border/30 text-center space-y-3">
              <Shield className="h-10 w-10 mx-auto text-primary" />
              <h2 className="text-xl font-display font-bold">Check your email</h2>
              <p className="text-sm text-muted-foreground">
                We sent a confirmation link to <span className="text-foreground font-medium">{email}</span>.
                Click it, then sign in — your account is ready after that.
              </p>
              {role === "brand" && (
                <p className="text-sm text-muted-foreground">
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
          <form onSubmit={handleSubmit} className="space-y-5">
            {!isLogin && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="name" className="text-sm text-muted-foreground">Full Name</Label>
                  <Input id="name" type="text" placeholder="John Doe" value={name} onChange={(e) => setName(e.target.value)} required={!isLogin} className="h-12 bg-card/50 border-border/30 rounded-xl focus:border-primary/40 focus:bg-card transition-all duration-200" />
                </div>

                <div className="space-y-2">
                  <Label className="text-sm text-muted-foreground">I want to...</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setRole("creator")}
                      className={`p-4 rounded-xl border-2 text-left transition-all duration-300 ${
                        role === "creator"
                          ? "border-primary bg-primary/10 shadow-[0_0_20px_hsl(267_89%_59%/0.15)]"
                          : "border-border/30 hover:border-primary/30 hover:bg-primary/5"
                      }`}
                    >
                      <div className="font-display font-bold mb-1">Create Clips</div>
                      <div className="text-xs text-muted-foreground/80">Earn money by clipping content</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole("brand")}
                      className={`p-4 rounded-xl border-2 text-left transition-all duration-300 ${
                        role === "brand"
                          ? "border-primary bg-primary/10 shadow-[0_0_20px_hsl(267_89%_59%/0.15)]"
                          : "border-border/30 hover:border-primary/30 hover:bg-primary/5"
                      }`}
                    >
                      <div className="font-display font-bold mb-1">Partner as a Brand</div>
                      <div className="text-xs text-muted-foreground/80">Get your brand in front of creators</div>
                    </button>
                  </div>
                  {/* F-19: the "brand" choice is an application, not an
                      instant role — say so here, before signup. */}
                  {role === "brand" && (
                    <p className="text-xs text-muted-foreground/70">
                      Choosing “brand” starts an application. After you sign in you’ll
                      submit a brand application and an admin approves it.
                    </p>
                  )}
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="email" className="text-sm text-muted-foreground">Email</Label>
              <Input
                id="email" type="email" placeholder="you@example.com" value={email}
                onChange={(e) => { setEmail(e.target.value); setErrors(prev => ({ ...prev, email: undefined })); }}
                required
                className={`h-12 bg-card/50 border-border/30 rounded-xl focus:border-primary/40 focus:bg-card transition-all duration-200 ${errors.email ? "border-destructive" : ""}`}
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
                  className={`h-12 bg-card/50 border-border/30 rounded-xl pr-12 focus:border-primary/40 focus:bg-card transition-all duration-200 ${errors.password ? "border-destructive" : ""}`}
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground/80 hover:text-foreground transition-colors duration-200">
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
              <div className="w-full border-t border-border/30" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-background px-3 text-muted-foreground/80">or continue with</span>
            </div>
          </div>

          {/* Google Sign In */}
          <Button
            type="button"
            variant="outline"
            className="w-full h-12 rounded-xl border-border/30 bg-card/50 hover:bg-card transition-all duration-200 font-medium"
            onClick={async () => {
              setIsLoading(true);
              try {
                // The published build ships without the Supabase values,
                // so the OAuth return has no real client to land on.
                // Say so plainly instead of sending the user on a
                // round trip that can never sign them in.
                if (!supabaseConfigured) {
                  toast({ title: "Sign-in unavailable", description: "The site's backend connection isn't set up yet, so Google sign-in can't complete. It works once the Supabase values are set in Lovable and the site is republished.", variant: "destructive" });
                  return;
                }
                // H-4: Google sign-in carries no role metadata, so
                // remember the role the user picked here; useAuth claims
                // it on first profile load if no role row exists yet.
                try { window.localStorage.setItem("amplify_pending_oauth_role", role); } catch { /* storage unavailable — role claim skipped */ }
                const { error } = await supabase.auth.signInWithOAuth({
                  provider: "google",
                  options: { redirectTo: `${window.location.origin}/dashboard` },
                });
                if (error) {
                  toast({ title: "Error", description: error.message, variant: "destructive" });
                }
              } catch (err: unknown) {
                toast({ title: "Error", description: err instanceof Error ? err.message : "Something went wrong", variant: "destructive" });
              } finally {
                setIsLoading(false);
              }
            }}
            disabled={isLoading}
          >
            <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            Continue with Google
          </Button>

          {/* Discord Sign In — direct Supabase OAuth (the Lovable auth
              broker only supports google/apple/microsoft, so Discord
              cannot go through it). Needs the Discord provider enabled
              in Supabase with a Discord app's client ID/secret, and the
              site's Supabase values set — same as Google above. */}
          <Button
            type="button"
            variant="outline"
            className="w-full h-12 rounded-xl border-border/30 bg-card/50 hover:bg-card transition-all duration-200 font-medium mt-3"
            onClick={async () => {
              setIsLoading(true);
              try {
                if (!supabaseConfigured) {
                  toast({ title: "Sign-in unavailable", description: "The site's backend connection isn't set up yet, so Discord sign-in can't start.", variant: "destructive" });
                  return;
                }
                // Same H-4 role claim as Google: useAuth claims this on
                // first profile load if no role row exists yet.
                try { window.localStorage.setItem("amplify_pending_oauth_role", role); } catch { /* storage unavailable — role claim skipped */ }
                const { error } = await supabase.auth.signInWithOAuth({
                  provider: "discord",
                  options: { redirectTo: `${window.location.origin}/dashboard` },
                });
                if (error) {
                  toast({ title: "Error", description: error.message, variant: "destructive" });
                }
              } catch (err: unknown) {
                toast({ title: "Error", description: err instanceof Error ? err.message : "Something went wrong", variant: "destructive" });
              } finally {
                setIsLoading(false);
              }
            }}
            disabled={isLoading}
          >
            <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24" fill="#5865F2">
              <path d="M20.317 4.37a19.791 19.791 0 00-4.885 1.515.074.074 0 00-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.475 18a.08.08 0 00.032.054 19.9 19.9 0 004.998 2.524.075.075 0 00.081-.03 13.16 13.16 0 001.082-1.633.075.075 0 00-.042-.105 13.07 13.07 0 01-1.623-.77.072.072 0 01-.008-.124 12.3 12.3 0 00.325-.253.071.071 0 01.075-.01c3.404 1.553 7.087 1.553 10.44 0a.071.071 0 01.076.01c.107.086.216.171.325.253a.072.072 0 01-.008.124 12.3 12.3 0 01-1.623.77.075.075 0 00-.041.105c.337.568.707 1.103 1.081 1.633a.075.075 0 00.081.03 19.82 19.82 0 004.998-2.524.08.08 0 00.032-.054c.612-5.092-.992-9.527-2.521-13.629a.07.07 0 00-.032-.027zM8.02 15.33c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418z"/>
            </svg>
            Continue with Discord
          </Button>


          <p className="mt-8 text-center text-muted-foreground/80">
            {isLogin ? "Don't have an account?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => { setIsLogin(!isLogin); setErrors({}); }}
              className="text-primary hover:underline font-semibold"
            >
              {isLogin ? "Sign up" : "Sign in"}
            </button>
          </p>
        </div>
      </div>

      {/* Right side - Visual */}
      <div className="hidden lg:flex flex-1 relative overflow-hidden">
        {/* Animated mesh background */}
        <div className="absolute inset-0 mesh-bg" />
        
        {/* Background glow — capped below xl so the fixed-size circle
            can't overflow a narrow panel (U-LOW-02). The parent already
            clips overflow; this keeps the glow inside it. */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-[400px] h-[400px] xl:w-[600px] xl:h-[600px] rounded-full bg-primary/15 blur-[150px] animate-pulse-glow" />
        </div>

        {/* Dot grid overlay */}
        <div className="absolute inset-0 dot-grid opacity-30" />

        {/* Content */}
        <div className="relative z-10 flex flex-col justify-center px-16">
          <h2 className="text-5xl font-display font-bold mb-5 leading-tight">
            <span className="text-gradient">Enterprise-Grade</span><br />
            Content Scaling
          </h2>
          <p className="text-lg text-muted-foreground/80 mb-10 max-w-md">
            Connect with vetted clippers, scale content professionally, and track everything with enterprise analytics.
          </p>

          {/* Trust signals */}
          <div className="space-y-5 mb-10">
            <div className="flex items-center gap-4 group">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110">
                <Shield className="w-5 h-5 text-primary" />
              </div>
              <div>
                <div className="font-display font-bold">Full Approval Control</div>
                <div className="text-sm text-muted-foreground/80">Review every clip before it goes live</div>
              </div>
            </div>
            <div className="flex items-center gap-4 group">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center transition-all duration-300 group-hover:bg-primary/20 group-hover:scale-110">
                <TrendingUp className="w-5 h-5 text-primary" />
              </div>
              <div>
                <div className="font-display font-bold">Real-Time Analytics</div>
                <div className="text-sm text-muted-foreground/80">Track performance across all platforms</div>
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-card/30 border border-border/20 backdrop-blur-sm transition-all duration-300 hover:border-primary/20 hover:bg-card/50">
              <div className="text-3xl font-display font-bold text-primary mb-1">—</div>
              <div className="text-sm text-muted-foreground/80">Vetted Clippers</div>
            </div>
            <div className="p-5 rounded-2xl bg-card/30 border border-border/20 backdrop-blur-sm transition-all duration-300 hover:border-primary/20 hover:bg-card/50">
              <div className="text-3xl font-display font-bold text-primary mb-1">—</div>
              <div className="text-sm text-muted-foreground/80">Paid to Clippers</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Auth;
