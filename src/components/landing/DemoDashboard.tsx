/**
 * DemoDashboard — an interactive brand dashboard with made-up data.
 * This is Clipping's /brands/dashboard pattern, rebuilt for Amplify:
 * a brand sees the balance, verified views, spend and live clips, can
 * switch the time range, and can sort the clip table. Every figure is
 * an example, and the section says so on screen.
 *
 * v3 skin: glassy dark panel, white gradient bars, white chips.
 * Strictly monochrome.
 */
import { useMemo, useState } from "react";
import { Eye, DollarSign, Film, Wallet, ArrowUpDown, BadgeCheck, Clock, CheckCircle } from "lucide-react";
import { DEMO_DASHBOARD } from "@/lib/demo";
import { formatViews, formatMoneyShort } from "@/lib/payMath";

type RangeKey = "7D" | "30D" | "90D";
type SortKey = "views" | "earnings";

const statusStyle: Record<string, string> = {
  Verified: "bg-white text-black",
  Checking: "bg-white/10 text-white/70",
  Decided: "bg-white/20 text-white",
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
          <span className="rounded-md bg-white px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-black">
            Demo data — made up, to show how the dashboard works
          </span>
        </div>
        <div className="flex gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1">
          {(Object.keys(DEMO_DASHBOARD.ranges) as RangeKey[]).map((key) => (
            <button
              key={key}
              onClick={() => setRange(key)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                range === key ? "bg-white text-black" : "text-white/60 hover:text-white"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="surface-gradient rounded-2xl p-5 sm:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-xl font-bold text-white">{DEMO_DASHBOARD.brand}</h3>
            <p className="text-xs text-white/40">Brand dashboard — {data.label} view</p>
          </div>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-black">
            6 campaigns live
          </span>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((tile) => (
            <div key={tile.label} className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
              <tile.icon className="mb-2 h-4 w-4 text-white/60" />
              <div className="font-display text-xl font-bold text-white sm:text-2xl">{tile.value}</div>
              <div className="text-xs text-white/40">{tile.label}</div>
            </div>
          ))}
        </div>

        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between text-xs text-white/40">
            <span>Verified views, {data.label}</span>
            <span>{formatViews(data.views)} total</span>
          </div>
          <div className="flex h-24 items-end gap-1.5 sm:h-28">
            {data.series.map((value, i) => (
              <div key={i} className="group relative h-full flex-1">
                <div
                  className="w-full rounded-t-md bg-gradient-to-t from-white/25 to-white transition-all duration-300 group-hover:from-white/45 group-hover:to-white"
                  style={{ height: `${Math.max(8, (value / max) * 100)}%` }}
                  title={`${formatViews(value * 1000)} views`}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-display font-bold text-white">Top clips</h4>
            <button
              onClick={() => setSort(sort === "views" ? "earnings" : "views")}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-white/70 hover:bg-white hover:text-black"
            >
              <ArrowUpDown className="h-3 w-3" />
              Sort by {sort === "views" ? "earnings" : "views"}
            </button>
          </div>
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs text-white/40">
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
                  <tr key={clip.title} className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.03]">
                    <td className="py-3 pr-3 font-medium text-white">{clip.title}</td>
                    <td className="py-3 pr-3 text-white/50">{clip.creator}</td>
                    <td className="py-3 pr-3 text-white/50">{clip.platform}</td>
                    <td className="py-3 pr-3 text-right text-white/80">{formatViews(clip.views)}</td>
                    <td className="py-3 pr-3 text-right font-semibold text-white">${clip.earnings.toFixed(2)}</td>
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
      </div>
    </div>
  );
}
