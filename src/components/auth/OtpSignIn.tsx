/**
 * OtpSignIn — passwordless sign-in with a 6-digit email code.
 * Step 1: email address. Step 2: the code Supabase sends. No password
 * to remember, and a new user gets an account on the spot. After the
 * code verifies, the auth listener signs the user in and the role
 * picker asks what they want to do.
 */
import { useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { z } from "zod";

const emailSchema = z.string().email("Invalid email address");

export function OtpSignIn() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast } = useToast();
  const { signInWithOtp, verifyOtp } = useAuth();

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      emailSchema.parse(email);
    } catch {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: err } = await signInWithOtp(email);
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setSent(true);
    toast({ title: "Code sent", description: "Check your inbox for the 6-digit code." });
  };

  const checkCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      setError("Enter the 6-digit code.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: err } = await verifyOtp(email, code);
    setBusy(false);
    if (err) {
      setError(err.message === "Token has expired or is invalid" ? "That code did not work. Ask for a new one." : err.message);
      return;
    }
    toast({ title: "Signed in", description: "Welcome to Amplify." });
  };

  if (!sent) {
    return (
      <form onSubmit={sendCode} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="otp-email" className="text-sm text-muted-foreground">Email</Label>
          <Input
            id="otp-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(ev) => { setEmail(ev.target.value); setError(""); }}
            required
            className="h-12 rounded-xl border-white/10 bg-white/[0.04] focus:border-white/40"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <Button type="submit" size="lg" className="h-12 w-full rounded-xl bg-white text-black hover:bg-white/90 font-display text-base font-bold" disabled={busy}>
          {busy ? "Sending..." : (<>Send me a code <ArrowRight className="ml-2 h-5 w-5" /></>)}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={checkCode} className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-4">
        <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-white" />
        <p className="text-sm text-white/60">
          Code sent to <span className="font-semibold text-white">{email}</span>. It works for
          the next hour.
        </p>
      </div>
      <div className="flex justify-center">
        <InputOTP maxLength={6} value={code} onChange={(value) => { setCode(value); setError(""); }}>
          <InputOTPGroup>
            <InputOTPSlot index={0} />
            <InputOTPSlot index={1} />
            <InputOTPSlot index={2} />
            <InputOTPSlot index={3} />
            <InputOTPSlot index={4} />
            <InputOTPSlot index={5} />
          </InputOTPGroup>
        </InputOTP>
      </div>
      {error && <p className="text-center text-xs text-destructive">{error}</p>}
      <Button type="submit" size="lg" className="h-12 w-full rounded-xl bg-white text-black hover:bg-white/90 font-display text-base font-bold" disabled={busy || code.length !== 6}>
        {busy ? "Checking..." : "Verify and sign in"}
      </Button>
      <button
        type="button"
        className="w-full text-center text-sm text-white/60 hover:text-white"
        onClick={() => { setSent(false); setCode(""); setError(""); }}
      >
        Use a different email
      </button>
    </form>
  );
}
