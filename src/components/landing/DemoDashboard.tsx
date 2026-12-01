/**
 * DemoDashboard — an interactive brand dashboard with made-up data.
 * This is Clipping's /brands/dashboard pattern, rebuilt for Amplify:
 * a brand sees the balance, verified views, spend and live clips, can
 * switch the time range, and can sort the clip table. Every figure is
 * an example, and the section says so on screen.
 */
import { useMemo, useState } from "react";
import { Eye, DollarSign, Film, Wallet, ArrowUpDown, BadgeCheck, Clock, CheckCircle } from "lucide-react";
import { DEMO_DASHBOARD } from "@/lib/demo";
import { formatViews, formatMoneyShort } from "@/lib/payMath";
import { SpotlightCard } from "./SpotlightCard";

type RangeKey = "7D" | "30D" | "90D";
type SortKey = "views" | "earnings";

const statusStyle: Record<string, string> = {
  Verified: "bg-emerald-500/10 text-emerald-400",
  Checking: "bg-yellow-500/10 text-yellow-400",
  Decided: "bg-primary/10 text-primary",
};

const statusIcon: Record<string, typeof BadgeCheck> = {
  Verified: BadgeCheck,
  Checking: Clock,
  Decided: CheckCircle,
};

export function DemoDashboard() {
  const [range, setRange] = useState<RangeKey>("30D");
  const [sort, setSort] = useState<SortKey>("views");
  const data = DEMO_DASHBOARD.ranges[range];
  const max = Math.max(...data.series);

  const clips = useMemo(() => {
    const rows = [...DEMO_DASHBOARD.topClips];
    rows.sort((a, b) => (sort === "views" ? b.views - a.views : b.earnings - a.earnings));
    return rows;
  }, [sort]);

  const tiles = [
    { icon: Wallet, label: "Balance", value: `$${DEMO_DASHBOARD.balance.toLocaleString()}` },
    { icon: Eye, label: "Verified views", value: formatViews(data.views) },
    { icon: DollarSign, label: "Spent", value: formatMoneyShort(data.spend) },
    { icon: Film, label: "Live clips", value: String(data.clips) },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-yellow-500/10 border border-yellow-500/20 px-3 py-1 text-[11px] font-semibold text-yellow-400">
            Demo data — made up, to show how the dashboard works
          </span>
        </div>
        <div className="flex gap-1 rounded-full border border-border/30 bg-secondary/40 p-1">
          {(Object.keys(DEMO_DASHBOARD.ranges) as RangeKey[]).map((key) => (
            <button
              key={key}
              onClick={() => setRange(key)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                range === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <SpotlightCard className="p-5 sm:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-xl font-bold">{DEMO_DASHBOARD.brand}</h3>
            <p className="text-xs text-muted-foreground">Brand dashboard — {data.label} view</p>
          </div>
          <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400">
            6 campaigns live
          </span>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((tile) => (
            <div key={tile.label} className="rounded-xl border border-border/20 bg-secondary/30 p-4">
              <tile.icon className="mb-2 h-4 w-4 text-primary" />
              <div className="font-display text-xl font-bold sm:text-2xl">{tile.value}</div>
              <div className="text-xs text-muted-foreground">{tile.label}</div>
            </div>
          ))}
        </div>

        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
            <span>Verified views, {data.label}</span>
            <span>{formatViews(data.views)} total</span>
          </div>
          <div className="flex h-24 items-end gap-1.5 sm:h-28">
            {data.series.map((value, i) => (
              <div key={i} className="group relative flex-1">
                <div
                  className="w-full rounded-t-md bg-gradient-to-t from-primary/30 to-primary transition-all duration-300 group-hover:from-primary/50 group-hover:to-[hsl(280_90%_65%)]"
                  style={{ height: `${Math.max(8, (value / max) * 100)}%` }}
                  title={`${formatViews(value * 1000)} views`}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-display font-bold">Top clips</h4>
            <button
              onClick={() => setSort(sort === "views" ? "earnings" : "views")}
              className="flex items-center gap-1.5 rounded-lg border border-border/30 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowUpDown className="h-3 w-3" />
              Sort by {sort === "views" ? "earnings" : "views"}
            </button>
          </div>
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-border/20 text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Clip</th>
                <th className="py-2 pr-3 font-medium">Creator</th>
                <th className="py-2 pr-3 font-medium">Platform</th>
                <th className="py-2 pr-3 text-right font-medium">Views</th>
                <th className="py-2 pr-3 text-right font-medium">Earned</th>
                <th className="py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {clips.map((clip) => {
                const StatusIcon = statusIcon[clip.status];
                return (
                  <tr key={clip.title} className="border-b border-border/10 last:border-0 hover:bg-secondary/20">
                    <td className="py-3 pr-3 font-medium">{clip.title}</td>
                    <td className="py-3 pr-3 text-muted-foreground">{clip.creator}</td>
                    <td className="py-3 pr-3 text-muted-foreground">{clip.platform}</td>
                    <td className="py-3 pr-3 text-right">{formatViews(clip.views)}</td>
                    <td className="py-3 pr-3 text-right font-semibold text-primary">${clip.earnings.toFixed(2)}</td>
                    <td className="py-3 text-right">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusStyle[clip.status]}`}>
                        <StatusIcon className="h-3 w-3" />
                        {clip.status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SpotlightCard>
    </div>
  );
}
