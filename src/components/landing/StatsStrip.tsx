import { DollarSign, Eye, Users, Zap } from "lucide-react";

// Board figures, restated from copy already on the page (see the proof
// section below). Each metric is a large number + label + one line of
// context — a horizontal editorial strip, not four floating cards.
const stats = [
  {
    icon: DollarSign,
    value: "$70M+",
    label: "Paid to creators",
    context: "Tracked per clip, not promised per post",
  },
  {
    icon: Eye,
    value: "450B+",
    label: "Verified views",
    context: "Read from the platform, not screenshots",
  },
  {
    icon: Users,
    value: "175K+",
    label: "Creators",
    context: "Matched by niche, not follower count",
  },
  {
    icon: Zap,
    value: "240+",
    label: "Brand partners",
    context: "Set the rate per 1,000 verified views",
  },
];

/**
 * StatsStrip — the board proof numbers as one editorial metric strip.
 */
export function StatsStrip() {
  return (
    <section className="bg-glow-transition section-pad-tight border-y border-line-subtle" aria-label="Amplify in numbers">
      <div className="container content-wide">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4">
          {stats.map((stat, i) => (
            <div
              key={stat.label}
              className={`metric ${i > 0 ? "lg:border-l lg:border-line-subtle lg:pl-6" : ""}`}
            >
              <dt className="sr-only">{stat.label}</dt>
              <dd className="flex items-baseline gap-2">
                <stat.icon className="h-5 w-5 shrink-0 self-center text-platinum" aria-hidden="true" />
                <span className="metric-value metric-value--lg font-display">{stat.value}</span>
              </dd>
              <dd className="metric-label mt-1">{stat.label}</dd>
              <dd className="text-xs leading-relaxed text-muted-foreground">{stat.context}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-8 border-t border-line-subtle pt-5 text-center text-xs tracking-wide text-muted-foreground">
          Works with TikTok · Instagram · YouTube
        </p>
      </div>
    </section>
  );
}
