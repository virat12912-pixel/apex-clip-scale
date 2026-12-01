/**
 * TrustPipeline — the verification story, told below the feed.
 * Submitted, Checked, Decided, with live clips re-checked around the
 * clock. This is the piece Clipster puts front and centre and Amplify
 * never showed. Copy follows the humanizer rules: short sentences,
 * no staged openers, no inflated words, every claim tied to how the
 * platform actually works.
 *
 * v3 skin: flat dark panels, gradient-white numbers, hairline
 * dividers. Strictly monochrome.
 */
import { Send, SearchCheck, BadgeCheck, RefreshCw, ShieldCheck, UserCheck, ArrowRight } from "lucide-react";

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
  return (
    <section id="how-we-verify" className="px-4 py-20 sm:py-24">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10">
          <span className="mb-4 block text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
            How we verify
          </span>
          <h2 className="text-gradient text-3xl font-bold sm:text-4xl md:text-5xl">Views you can trust</h2>
          <p className="mt-3 max-w-xl text-sm text-white/60 sm:text-base">
            Brands pay for verified views, so verification is the product. Here is exactly what
            happens to every clip.
          </p>
        </div>

        <div className="mb-4 grid gap-4 md:grid-cols-3">
          {steps.map((step, i) => (
            <div key={step.title} className="surface-gradient relative rounded-xl p-6">
              <div className="mb-5 flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.08]">
                  <step.icon className="h-5 w-5 text-white" />
                </span>
                <span className="text-gradient font-display text-5xl font-bold">0{i + 1}</span>
              </div>
              <h3 className="mb-2 font-display text-xl font-bold text-white">{step.title}</h3>
              <p className="text-sm leading-relaxed text-white/60">{step.text}</p>
              {i < steps.length - 1 && (
                <ArrowRight className="absolute -right-3 top-1/2 hidden h-5 w-5 -translate-y-1/2 text-white/30 md:block" />
              )}
            </div>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {assurances.map((item) => (
            <div key={item.title} className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-5">
              <item.icon className="mt-0.5 h-5 w-5 shrink-0 text-white" />
              <div>
                <h4 className="mb-1 font-display text-sm font-bold text-white">{item.title}</h4>
                <p className="text-xs leading-relaxed text-white/50">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
