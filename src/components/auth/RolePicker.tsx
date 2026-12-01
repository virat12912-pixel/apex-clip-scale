/**
 * RolePicker — one question after a social sign-in.
 *
 * Email sign-up already records the role. Social sign-in (Google,
 * Apple, Discord) carries no role, so the account used to land in a
 * dead end. This picker asks once: clip or launch campaigns.
 *
 * Picking "Create clips" needs no server call: the account already
 * defaults to creator. Picking "Launch campaigns" calls the
 * set_my_role RPC, which only allows creator-to-brand and
 * brand-to-creator, and only when the account holds no admin or
 * client role. The RPC ships in the pending migration
 * 20261201000000_bounties.sql and is not applied yet; until it is,
 * the picker falls back to the brand application page.
 */
import { useState } from "react";
import { Film, Megaphone, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Wordmark } from "@/components/Wordmark";

interface RolePickerProps {
  onDone: (role: "creator" | "brand") => void;
}

export function RolePicker({ onDone }: RolePickerProps) {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const chooseCreator = () => {
    try {
      localStorage.setItem("amplify-role-chosen", "creator");
    } catch {
      // Storage unavailable — the picker may show again. Harmless.
    }
    onDone("creator");
  };

  const chooseBrand = async () => {
    setBusy(true);
    try {
      // set_my_role ships in the pending migration
      // 20261201000000_bounties.sql, so it is not in the generated
      // Supabase types yet. Same cast as ensure_user_setup in useAuth.
      const { error } = await supabase.rpc("set_my_role" as never, { new_role: "brand" } as never);
      if (error) throw error;
      try {
        localStorage.setItem("amplify-role-chosen", "brand");
      } catch {
        // ignore
      }
      onDone("brand");
    } catch {
      toast({
        title: "Brand role needs a quick setup",
        description: "The one-time role setup is not live yet. Apply as a brand and an admin will switch your account over.",
        variant: "destructive",
      });
      onDone("brand");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md animate-fade-up">
        <div className="mb-8">
          <Wordmark size="lg" />
        </div>
        <h1 className="mb-2 font-display text-3xl font-bold tracking-tight text-white">What do you want to do here?</h1>
        <p className="mb-8 text-white/50">
          One account does both, but this picks what you see first. You can switch later.
        </p>
        <div className="space-y-3">
          <button
            onClick={chooseCreator}
            className="w-full rounded-2xl border-2 border-white/15 p-5 text-left transition-all duration-300 hover:border-white/50 hover:bg-white/5"
          >
            <Film className="mb-3 h-6 w-6 text-white" />
            <div className="font-display text-lg font-bold text-white">Create clips</div>
            <div className="text-sm text-white/50">
              Pick paid campaigns, post clips, and earn for verified views.
            </div>
          </button>
          <button
            onClick={chooseBrand}
            disabled={busy}
            className="w-full rounded-2xl border-2 border-white/15 p-5 text-left transition-all duration-300 hover:border-white/50 hover:bg-white/5 disabled:opacity-60"
          >
            <Megaphone className="mb-3 h-6 w-6 text-white" />
            <div className="font-display text-lg font-bold text-white">Launch campaigns</div>
            <div className="text-sm text-white/50">
              Set a budget and a rate, and let creators clip your content.
            </div>
          </button>
        </div>
        <Button variant="ghost" className="mt-6 w-full" onClick={chooseCreator}>
          Skip for now <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
