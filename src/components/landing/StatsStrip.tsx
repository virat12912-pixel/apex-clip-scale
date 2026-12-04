import { DollarSign, Eye, Users, Zap } from "lucide-react";

const stats = [
  { icon: DollarSign, value: "$70M+", label: "Paid to creators" },
  { icon: Eye, value: "450B+", label: "Verified views" },
  { icon: Users, value: "175K+", label: "Creators" },
  { icon: Zap, value: "240+", label: "Brand partners" },
];

/**
 * StatsStrip — the board proof numbers as one slim band, not three cards.
 */
export function StatsStrip() {
  return (
    <section className="border-y border-border/60 bg-card/40" aria-label="Amplify in numbers">
      <div className="container mx-auto flex flex-col flex-wrap items-center justify-center gap-x-10 gap-y-3 px-4 py-6 sm:flex-row">
        {stats.map((stat) => (
          <div key={stat.label} className="flex items-baseline gap-2">
            <stat.icon className="h-4 w-4 self-center text-platinum" aria-hidden="true" />
            <span className="font-display text-2xl font-bold text-off-white sm:text-3xl">{stat.value}</span>
            <span className="text-xs text-muted-foreground">{stat.label}</span>
          </div>
        ))}
        <span className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <span className="text-xs text-muted-foreground">Works with TikTok · Instagram · YouTube</span>
      </div>
    </section>
  );
}
