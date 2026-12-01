import { Eye, Users, TrendingUp } from "lucide-react";

const stats = [
  { icon: Eye, value: "2.4M+", label: "Views Delivered" },
  { icon: Users, value: "500+", label: "Active Creators" },
  { icon: TrendingUp, value: "98%", label: "Payout Rate" },
];

/**
 * StatsStrip — the proof numbers as one slim band, not three cards.
 * The old landing stacked the stats as cards under the hero buttons;
 * that shape is what made the new hero read as the old one. The numbers
 * stay (they are Amplify's real numbers) but the shape is gone.
 */
export function StatsStrip() {
  return (
    <section className="border-y border-border/60 bg-card/40">
      <div className="container mx-auto flex flex-col sm:flex-row flex-wrap items-center justify-center gap-x-10 gap-y-3 px-4 py-5">
        {stats.map((stat) => (
          <div key={stat.label} className="flex items-baseline gap-2">
            <stat.icon className="w-4 h-4 text-primary self-center" />
            <span className="text-xl font-bold text-foreground">{stat.value}</span>
            <span className="text-xs text-muted-foreground">{stat.label}</span>
          </div>
        ))}
        <span className="hidden sm:block h-6 w-px bg-border" aria-hidden="true" />
        <span className="text-xs text-muted-foreground">
          Works with TikTok · Instagram · YouTube
        </span>
      </div>
    </section>
  );
}
