import { Link } from "react-router-dom";
import { ArrowUpRight, ShieldCheck, RefreshCw, BadgeCheck } from "lucide-react";

/**
 * ONE compact strip below the market: how pay works + the verification
 * story + the brand door. Not a multi-section page — the market is the
 * page; this is the fine print, in market language.
 */
export function HowPayWorks() {
  return (
    <section
      id="how-pay-works"
      aria-label="How pay works"
      className="mx-auto max-w-7xl px-4 pb-16 pt-14 sm:px-6"
    >
      <div className="grid gap-px overflow-hidden rounded-md border border-border/60 bg-border/60 lg:grid-cols-[1.2fr_1fr_1fr_1fr]" data-reveal>
        <div className="bg-card p-6 sm:p-8">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
            How pay works
          </p>
          <p className="mt-3 font-display text-3xl font-semibold uppercase leading-[1.02] tracking-wide text-foreground">
            Views in,
            <br />
            money out.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            The rate is printed on every row. You can work out your pay
            before you post a single clip — no hidden rules, no “DM for
            rates”.
          </p>
          <p className="mt-4 font-mono text-sm leading-relaxed">
            <span className="text-muted-foreground">Example — </span>
            <span className="text-primary">$4.50 / 1K</span>
            <span className="text-muted-foreground"> means </span>
            <span className="text-foreground">100K views = $450</span>
            <span className="text-muted-foreground">, </span>
            <span className="text-foreground">1M views = $4,500</span>
            <span className="text-muted-foreground">.</span>
          </p>
        </div>

        {[
          {
            icon: <BadgeCheck className="h-5 w-5 text-primary" />,
            step: "01",
            title: "Post a clip",
            body: "Cut a clip from a live campaign and post it from an account you have linked. No application, no follower minimum.",
          },
          {
            icon: <ShieldCheck className="h-5 w-5 text-primary" />,
            step: "02",
            title: "Submit the link",
            body: "Paste the post link. Only views after submission count — so submit the moment it is live.",
          },
          {
            icon: <RefreshCw className="h-5 w-5 text-primary" />,
            step: "03",
            title: "Verified, then paid",
            body: "Submitted → Checked → Decided. Live clips are re-checked around the clock, from platform data — never screenshots. Cheaters are banned.",
          },
        ].map((s) => (
          <div key={s.step} className="bg-card p-6 sm:p-8">
            <div className="flex items-center justify-between">
              {s.icon}
              <span className="font-mono text-xs text-muted-foreground/60">{s.step}</span>
            </div>
            <p className="mt-5 font-display text-xl font-semibold uppercase tracking-wide text-foreground">
              {s.title}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
          </div>
        ))}
      </div>

      <div
        className="mt-px flex flex-col items-start justify-between gap-4 overflow-hidden rounded-md border border-border/60 bg-primary px-6 py-6 sm:flex-row sm:items-center sm:px-8"
        data-reveal
      >
        <div>
          <p className="font-display text-2xl font-semibold uppercase leading-none tracking-wide text-primary-foreground">
            Got something to promote?
          </p>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-primary-foreground/80">
            Launch a campaign in minutes: fund it, set your rate, watch
            verified views land. No $5,000 floor, no account manager — the
            market does the work.
          </p>
        </div>
        <Link
          to="/launch"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-sm bg-black px-5 py-3 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-primary transition-transform hover:scale-[1.03] active:scale-[0.98]"
        >
          Launch a campaign
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
        <span>Amplify — the live market for attention</span>
        <span className="flex gap-5">
          <Link to="/terms" className="hover:text-foreground">Terms</Link>
          <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
          <Link to="/contact" className="hover:text-foreground">Contact</Link>
        </span>
      </footer>
    </section>
  );
}
