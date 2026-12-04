/**
 * PayMathsGuide — how the money works, in plain numbers.
 *
 * The four stat cards above this guide each come from one source:
 * Total is the sum of approved and paid clips across your campaigns.
 * Pending is the estimate for clips still under review. Available is
 * money from approved final submissions with no payout yet.
 * Processing is the amount held while a payout is being processed.
 *
 * The worked example below uses fixed example numbers so a clipper
 * can check the maths by hand. It never uses another creator's data.
 */
import { Calculator, Eye, Wallet, Clock, DollarSign, CheckCircle } from "lucide-react";
import { formatMoney } from "@/lib/payMath";

const EXAMPLE_RATE = 0.45;
const EXAMPLE_UNIT = 1000;
const EXAMPLE_VIEWS = 200_000;

const examplePer100k = (EXAMPLE_RATE / EXAMPLE_UNIT) * 100_000;
const examplePer1M = (EXAMPLE_RATE / EXAMPLE_UNIT) * 1_000_000;
const exampleEarnings = (EXAMPLE_VIEWS / EXAMPLE_UNIT) * EXAMPLE_RATE;

const timeline = [
  { label: "Post", text: "You post the clip on TikTok, Instagram or YouTube from a linked account." },
  { label: "Submit", text: "You paste the post link here. Views only count from the moment you submit." },
  { label: "Checked", text: "We read the views from the platform and check the clip against the brief." },
  { label: "Decided", text: "Approved clips start earning. Rejected clips come back with the reason." },
  { label: "Paid", text: "When the campaign closes, the final review clears and the payout goes out." },
];

const minimums = [
  {
    title: "Per-post view minimum",
    text: "A clip earns nothing until it passes the campaign minimum, usually 1,000 to 10,000 views. Views below the line do not count.",
  },
  {
    title: "Payout minimum",
    text: "Payouts start at $10. If your approved earnings are below $10, they wait until the next cycle.",
  },
  {
    // P1-9: the old line described a "Below minimum" status that exists
    // nowhere in the UI. What actually shows is $0.00 available with no
    // payout request offered.
    title: "Below the payout minimum",
    text: "If a campaign ends with approved earnings below $10, the row shows $0.00 available and no payout request is offered. The views stay on your record, but no payout is made for that campaign.",
  },
  {
    title: "Pool maths",
    text: "A campaign budget divided by the max per post is the number of paid slots. When the pool is empty, the campaign shows Cap reached and new clips stop counting.",
  },
];

export function PayMathsGuide() {
  return (
    <section className="mb-8 rounded-2xl border border-steel bg-matte p-5 sm:p-6 effect-metal-frame">
      <div className="mb-5 flex items-center gap-2">
        <Calculator className="h-5 w-5 text-primary" />
        <h2 className="font-display text-xl font-bold">How your pay is worked out</h2>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border/20 bg-secondary/20 p-4">
          <h3 className="mb-3 flex items-center gap-2 font-display font-bold">
            <DollarSign className="h-4 w-4 text-primary" /> Worked example
          </h3>
          <p className="mb-3 text-sm text-muted-foreground">
            A campaign pays {formatMoney(EXAMPLE_RATE)} per {EXAMPLE_UNIT.toLocaleString()} views.
          </p>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b border-border/10 pb-2">
              <span className="text-muted-foreground">Per 100K views</span>
              <span className="font-display font-bold">{formatMoney(examplePer100k)}</span>
            </div>
            <div className="flex justify-between border-b border-border/10 pb-2">
              <span className="text-muted-foreground">Per 1M views</span>
              <span className="font-display font-bold">{formatMoney(examplePer1M)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">A clip with {EXAMPLE_VIEWS.toLocaleString()} views earns</span>
              <span className="font-display font-bold text-primary">{formatMoney(exampleEarnings)}</span>
            </div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            The formula is views divided by {EXAMPLE_UNIT.toLocaleString()}, times {formatMoney(EXAMPLE_RATE)}.
            Every campaign shows its own rate on its card.
          </p>
        </div>

        <div className="rounded-xl border border-border/20 bg-secondary/20 p-4">
          <h3 className="mb-3 flex items-center gap-2 font-display font-bold">
            <Eye className="h-4 w-4 text-primary" /> Minimums and pools
          </h3>
          <div className="space-y-3">
            {minimums.map((item) => (
              <div key={item.title} className="flex gap-2.5">
                <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div>
        <h3 className="mb-4 flex items-center gap-2 font-display font-bold">
          <Clock className="h-4 w-4 text-primary" /> From post to paid
        </h3>
        <div className="grid gap-3 sm:grid-cols-5">
          {timeline.map((step, i) => (
            <div key={step.label} className="relative rounded-xl border border-border/20 bg-secondary/20 p-3">
              <span className="mb-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 font-display text-sm font-bold text-primary">
                {i + 1}
              </span>
              <p className="mb-1 text-sm font-semibold">{step.label}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">{step.text}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <Wallet className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          The four numbers at the top of this page come from your own clips. Total counts approved and
          paid clips only. Pending clips are estimates until they are approved, so they never inflate the total.
        </p>
      </div>
    </section>
  );
}
