import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Mail, ShieldCheck } from "lucide-react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { MarketNav } from "@/components/market/MarketNav";
import { useEntrance, useMarketMotion } from "@/lib/motion";
import { z } from "zod";

const emailSchema = z.string().email("Invalid email address");
const passwordSchema = z.string().min(6, "Password must be at least 6 characters");

type RoleType = "creator" | "brand";
type Step = "email" | "code" | "password";

/**
 * v4 auth — one centred terminal panel, no split screen, no marketing
 * column. Passwordless email code first; Google / Apple / Discord below;
 * password kept as a fallback for existing accounts. The role picker
 * sits up front so a new account never lands in a dead end with no role.
 */
const Auth = () => {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [isSignup, setIsSignup] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<RoleType>("creator");
  const [isLoading, setIsLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const {
    signIn,
    signUp,
    sendEmailCode,
    verifyEmailCode,
    signInWithProvider,
    user,
    isLoading: authLoading,
  } = useAuth();

  const rootRef = useRef<HTMLDivElement>(null);
  useMarketMotion(false);
  useEntrance(rootRef);

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || "/dashboard";

  useEffect(() => {
    if (user && !authLoading) {
      navigate(from, { replace: true });
    }
  }, [user, authLoading, from, navigate]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
      </div>
    );
  }

  if (user) return null;

  const rememberRole = () => {
    try {
      window.localStorage.setItem("amplify_pending_oauth_role", role);
    } catch {
      /* storage unavailable — role claim skipped */
    }
  };

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      emailSchema.parse(email);
    } catch {
      setErrors({ email: "Enter a valid email address" });
      return;
    }
    setErrors({});
    setIsLoading(true);
    try {
      rememberRole();
      const { error } = await sendEmailCode(email);
      if (error) {
        toast({ title: "Couldn't send the code", description: error.message, variant: "destructive" });
        return;
      }
      setCodeSent(true);
      setStep("code");
      toast({ title: "Code sent", description: `Check ${email} for your 6-digit code.` });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      toast({ title: "Enter the full code", description: "The code is 6 digits.", variant: "destructive" });
      return;
    }
    setIsLoading(true);
    try {
      const { error } = await verifyEmailCode(email, code);
      if (error) {
        toast({ title: "That code didn't work", description: error.message, variant: "destructive" });
        return;
      }
      toast({ title: "You're in", description: "Welcome to the market." });
      navigate(from, { replace: true });
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: { email?: string; password?: string } = {};
    try { emailSchema.parse(email); } catch { next.email = "Invalid email address"; }
    try { passwordSchema.parse(password); } catch { next.password = "Password must be at least 6 characters"; }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setIsLoading(true);
    try {
      if (!isSignup) {
        const { error } = await signIn(email, password);
        if (error) {
          toast({ title: "Error signing in", description: error.message, variant: "destructive" });
          return;
        }
        toast({ title: "Welcome back!" });
        navigate(from, { replace: true });
      } else {
        const { error, needsEmailConfirmation } = await signUp(email, password, name, role);
        if (error) {
          toast({ title: "Error creating account", description: error.message, variant: "destructive" });
          return;
        }
        if (needsEmailConfirmation) {
          toast({ title: "Check your email", description: "Confirm your email, then sign in." });
          setIsSignup(false);
          return;
        }
        toast({ title: "Account created!" });
        navigate(role === "brand" ? "/brand-application" : "/dashboard", { replace: true });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleProvider = async (provider: "google" | "apple" | "discord") => {
    setIsLoading(true);
    try {
      rememberRole();
      const { error } = await signInWithProvider(provider);
      if (error) {
        toast({ title: "Couldn't sign in", description: error.message, variant: "destructive" });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      toast({ title: "Enter your email", description: "Please enter your email address first", variant: "destructive" });
      return;
    }
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      toast({ title: "Check your email", description: "We've sent you a password reset link." });
    } catch (error: unknown) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Something went wrong", variant: "destructive" });
    }
  };

  return (
    <div ref={rootRef} className="min-h-screen bg-background text-foreground">
      <MarketNav />
      <main className="mx-auto flex max-w-md flex-col px-4 pb-16 pt-10 sm:pt-16">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground"
          data-enter
        >
          <ArrowLeft className="h-4 w-4" /> Back to the market
        </Link>

        <div data-enter>
          <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.24em] text-primary">
            <span className="v4-live-dot inline-block h-2 w-2 rounded-full bg-primary" />
            Sign in
          </p>
          <h1 className="mt-3 font-display text-4xl font-semibold uppercase leading-[0.95] tracking-wide sm:text-5xl">
            Enter the<br />market<span className="text-primary">.</span>
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            No password needed — we email you a code. One account, two doors:
            clip and earn, or launch campaigns.
          </p>
        </div>

        {/* Role picker — decides what the new account becomes. */}
        <div className="mt-8 grid grid-cols-2 gap-2" data-enter role="group" aria-label="I want to">
          {(
            [
              ["creator", "Clip & earn", "Post clips, get paid per view"],
              ["brand", "Launch campaigns", "Fund it, set the rate"],
            ] as [RoleType, string, string][]
          ).map(([value, title, sub]) => (
            <button
              key={value}
              type="button"
              onClick={() => setRole(value)}
              aria-pressed={role === value}
              className={`rounded-sm border p-4 text-left transition-all ${
                role === value
                  ? "border-primary bg-primary/10"
                  : "border-border bg-white/[0.02] hover:border-primary/40"
              }`}
            >
              <span className="block font-display text-lg font-semibold uppercase tracking-wide text-foreground">
                {title}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{sub}</span>
            </button>
          ))}
        </div>
        {role === "brand" && (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Choosing “brand” starts an application — after you sign in you
            submit the brand application and an admin approves it before you
            can launch campaigns.
          </p>
        )}

        {/* Email code flow */}
        {step !== "password" && (
          <form
            onSubmit={step === "email" ? handleSendCode : handleVerifyCode}
            className="mt-6 space-y-4"
            data-enter
          >
            {step === "email" ? (
              <div className="space-y-2">
                <Label htmlFor="email" className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  Email
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setErrors((p) => ({ ...p, email: undefined })); }}
                  required
                  className={`h-12 rounded-sm border-border bg-white/[0.03] text-base ${errors.email ? "border-destructive" : "focus:border-primary/60"}`}
                />
                {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
              </div>
            ) : (
              <div className="space-y-3">
                <Label className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  6-digit code — sent to {email}
                </Label>
                <InputOTP maxLength={6} value={code} onChange={setCode}>
                  <InputOTPGroup>
                    {Array.from({ length: 6 }).map((_, i) => (
                      <InputOTPSlot key={i} index={i} className="h-12 w-11 rounded-sm border-border bg-white/[0.03] text-lg" />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
                <button
                  type="button"
                  onClick={() => setStep("email")}
                  className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Use a different email
                </button>
              </div>
            )}
            <Button
              type="submit"
              size="lg"
              disabled={isLoading}
              className="h-12 w-full rounded-sm bg-primary font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary-foreground hover:bg-primary/90"
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" />
                  {step === "email" ? "Sending code…" : "Checking code…"}
                </span>
              ) : (
                <>
                  {step === "email" ? (
                    <>
                      <Mail className="mr-2 h-4 w-4" /> Email me a code
                    </>
                  ) : (
                    <>
                      Verify & enter <ArrowRight className="ml-2 h-4 w-4" />
                    </>
                  )}
                </>
              )}
            </Button>
            {codeSent && step === "email" && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Code sent — it expires in 60 minutes.
              </p>
            )}
          </form>
        )}

        {/* Password fallback for existing accounts */}
        {step === "password" && (
          <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-4" data-enter>
            {isSignup && (
              <div className="space-y-2">
                <Label htmlFor="name" className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  Full name
                </Label>
                <Input
                  id="name"
                  type="text"
                  placeholder="John Doe"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="h-12 rounded-sm border-border bg-white/[0.03]"
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="pw-email" className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                Email
              </Label>
              <Input
                id="pw-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-12 rounded-sm border-border bg-white/[0.03]"
              />
              {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="pw" className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="pw"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="h-12 rounded-sm border-border bg-white/[0.03] pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              {errors.password && <p className="text-xs text-destructive">{errors.password}</p>}
            </div>
            {!isSignup && (
              <div className="flex justify-end">
                <button type="button" onClick={handleForgotPassword} className="text-xs text-primary hover:underline">
                  Forgot password?
                </button>
              </div>
            )}
            <Button
              type="submit"
              size="lg"
              disabled={isLoading}
              className="h-12 w-full rounded-sm bg-primary font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary-foreground hover:bg-primary/90"
            >
              {isSignup ? "Create account" : "Sign in"} <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              {isSignup ? "Already have an account?" : "No account yet?"}{" "}
              <button
                type="button"
                onClick={() => setIsSignup((v) => !v)}
                className="font-semibold text-primary hover:underline"
              >
                {isSignup ? "Sign in" : "Create one"}
              </button>
            </p>
          </form>
        )}

        {/* Switch between code and password */}
        <button
          type="button"
          onClick={() => setStep(step === "password" ? "email" : "password")}
          className="mt-5 text-center text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          data-enter
        >
          {step === "password" ? "Use an email code instead" : "Use a password instead"}
        </button>

        {/* OAuth */}
        <div className="relative my-6" data-enter>
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-border/60" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-background px-3 font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              or continue with
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2" data-enter>
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void handleProvider("google")}
            className="h-11 rounded-sm border-border bg-white/[0.03] font-mono text-[11px] uppercase tracking-wide hover:border-primary/50 hover:bg-white/[0.06]"
          >
            Google
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void handleProvider("apple")}
            className="h-11 rounded-sm border-border bg-white/[0.03] font-mono text-[11px] uppercase tracking-wide hover:border-primary/50 hover:bg-white/[0.06]"
          >
            Apple
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void handleProvider("discord")}
            className="h-11 rounded-sm border-border bg-white/[0.03] font-mono text-[11px] uppercase tracking-wide hover:border-primary/50 hover:bg-white/[0.06]"
          >
            Discord
          </Button>
        </div>

        <p className="mt-8 text-center text-xs leading-relaxed text-muted-foreground/70" data-enter>
          By signing in you agree to the{" "}
          <Link to="/terms" className="text-foreground hover:underline">Terms</Link> and{" "}
          <Link to="/privacy" className="text-foreground hover:underline">Privacy Policy</Link>.
          Your role is set from the picker above — it can be changed later by an admin.
        </p>
      </main>
    </div>
  );
};

export default Auth;
