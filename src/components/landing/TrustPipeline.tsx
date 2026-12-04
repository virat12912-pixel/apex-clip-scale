/**
 * TrustPipeline — the verification story, told on the landing page.
 * Submitted, Checked, Decided, with live clips re-checked around the
 * clock. This is the piece Clipster puts front and centre and Amplify
 * never showed. Copy follows the humanizer rules: short sentences,
 * no staged openers, no inflated words, every claim tied to how the
 * platform actually works.
 */
import { Send, SearchCheck, BadgeCheck, RefreshCw, ShieldCheck, UserCheck } from "lucide-react";
import { useScrollReveal } from "@/hooks/useScrollReveal";

const steps = [
  {
    icon: Send,
    title: "Submitted",
    text: "You paste the post link. Views only count from the moment you submit, so nobody can farm old posts.",
  },
  {
    icon: SearchCheck,
    title: "Checked",
    text: "We read the views straight from the platform, not from a screenshot. The clip has to match the brief and clear the minimum views.",
  },
  {
    icon: BadgeCheck,
    title: "Decided",
    text: "Approved clips start earning. Rejected clips come back with the reason, so you can fix the clip and resubmit.",
  },
];

const assurances = [
  {
    icon: RefreshCw,
    title: "Re-checked while live",
    text: "Live clips get checked again around the clock. A clip that stops matching the brief stops earning.",
  },
  {
    icon: UserCheck,
    title: "Every creator builds a record",
    text: "Accounts are linked and verified before views count. Good work builds a history brands can see.",
  },
  {
    icon: ShieldCheck,
    title: "Cheaters are banned",
    text: "Bought views and reposted clips get caught at the check, and the account goes with them.",
  },
];

export function TrustPipeline() {
  const headerRef = useScrollReveal();
  const stepsRef = useScrollReveal();

  return (
    <section id="how-we-verify" className="bg-glow-verify section-pad relative">
      <div className="container relative content-standard">
        <div ref={headerRef} className="scroll-reveal section-intro section-intro--center">
          <span className="section-intro-eyebrow block">
            How we verify
          </span>
          <h2 className="section-intro-title">
            Views you can trust
          </h2>
          <p className="section-intro-copy">
            Brands pay for verified views, so verification is the product. Here is exactly what happens to every clip.
          </p>
        </div>

        {/* The 3-stage process, exactly as the product runs it. No animated
            progress is shown here because there is no live submission state
            on a public page to drive it. */}
        <div ref={stepsRef} className="scroll-reveal">
        <ol className="grid md:grid-cols-3 gap-4 mb-4">
          {steps.map((step, i) => (
            <li key={step.title} className="relative rounded-2xl border border-border/30 bg-card/50 p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-platinum/10">
                  <step.icon className="h-5 w-5 text-platinum" />
                </div>
                <span className="font-display text-4xl font-bold text-muted-foreground/20">{i + 1}</span>
              </div>
              <h3 className="font-display text-xl font-bold mb-2">{step.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{step.text}</p>
              {i < steps.length - 1 && (
                <div className="hidden md:block absolute top-1/2 -right-3 z-10 h-px w-6 bg-platinum/40" aria-hidden="true" />
              )}
            </li>
          ))}
        </ol>
        </div>

        {/* Assurances — a separate idea from the 3 steps above, so it gets
            its own subheading and divider instead of reading as 3 more cards. */}
        <div className="my-10 flex items-center gap-4">
          <span className="h-px flex-1 bg-border" aria-hidden="true" />
          <h3 className="type-eyebrow text-center">And while your clips are live</h3>
          <span className="h-px flex-1 bg-border" aria-hidden="true" />
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          {assurances.map((item) => (
            <div key={item.title} className="flex gap-3 rounded-2xl border border-border/20 bg-card/30 p-5">
              <item.icon className="h-5 w-5 shrink-0 text-platinum mt-0.5" />
              <div>
                <h4 className="font-display font-bold text-sm mb-1">{item.title}</h4>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
