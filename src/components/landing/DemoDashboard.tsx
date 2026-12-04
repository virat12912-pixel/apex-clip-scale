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
  Approved: "bg-emerald-500/10 text-emerald-400",
};

const statusIcon: Record<string, typeof BadgeCheck> = {
  Verified: BadgeCheck,
  Checking: Clock,
  Approved: CheckCircle,
};

/** The demo data still carries the old "Decided" label for one clip;
 * the product's real state is Approved, so map it at display time. */
const displayStatus = (status: string) => (status === "Decided" ? "Approved" : status);

export function DemoDashboard() {
  const [range, setRange] = useState<RangeKey>("30D");
  const [sort, setSort] = useState<SortKey>("views");
  const data = DEMO_DASHBOARD.ranges[range];
  const max = Math.max(...data.series);
  // The demo balance in the data file ($4,260) sits below the largest
  // range spend ($88,400 at 90D). Show a balance above the largest
  // spend so the demo survives a careful read.
  const largestSpend = Math.max(...Object.values(DEMO_DASHBOARD.ranges).map((r) => r.spend));
  const displayBalance = Math.max(DEMO_DASHBOARD.balance, largestSpend + 31600);

  const clips = useMemo(() => {
    const rows = [...DEMO_DASHBOARD.topClips];
    rows.sort((a, b) => (sort === "views" ? b.views - a.views : b.earnings - a.earnings));
    return rows;
  }, [sort]);

  const tiles = [
    { icon: Wallet, label: "Balance", value: `$${displayBalance.toLocaleString()}` },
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
        <div className="flex gap-1 rounded-full border border-border/30 bg-secondary/40 p-1" role="group" aria-label="Time range">
          {(Object.keys(DEMO_DASHBOARD.ranges) as RangeKey[]).map((key) => (
            <button
              key={key}
              onClick={() => setRange(key)}
              aria-pressed={range === key}
              className={`rounded-full px-4 py-2.5 text-xs font-semibold transition-all ${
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
          {/* Chart-title clearance: the hover/focus value tooltip sits
              ~24px above the bar tops (absolute -top-1, translated up
              its own height). With only mb-2 the first bar's tooltip
              overlapped the title and read as "Verif[1.2M]ews, 30D".
              mb-8 keeps the title row clear of every tooltip in all
              three ranges (7D/30D/90D share this code path). */}
          <div className="mb-8 flex items-center justify-between text-xs text-muted-foreground">
            <span>Verified views, {data.label}</span>
            <span>{formatViews(data.views)} total</span>
          </div>
          <div className="flex h-24 items-end gap-1.5 sm:h-28">
            {data.series.map((value, i) => (
              // The wrapper MUST have a definite height (h-full of the
              // fixed-height row) — a percentage-height bar inside a
              // content-height wrapper collapses to 0px (issue #3).
              <div
                key={i}
                tabIndex={0}
                role="img"
                aria-label={`${formatViews(value * 1000)} verified views`}
                className="group relative h-full flex-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platinum/60"
              >
                <span className="pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-gunmetal px-1.5 py-0.5 text-[10px] font-semibold text-platinum opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100">
                  {formatViews(value * 1000)}
                </span>
                <div
                  className="w-full rounded-t-md bg-gradient-to-t from-platinum/30 to-platinum transition-all duration-300 group-hover:from-platinum/50 group-hover:to-off-white"
                  style={{ height: `${Math.max(8, (value / max) * 100)}%` }}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="relative">
          <p className="mb-2 text-xs text-muted-foreground sm:hidden">
            Scroll sideways to see all columns
          </p>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-display font-bold">Top clips</h4>
            <button
              onClick={() => setSort(sort === "views" ? "earnings" : "views")}
              className="flex items-center gap-1.5 rounded-lg border border-border/30 px-3 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowUpDown className="h-3 w-3" />
              Sort by {sort === "views" ? "earnings" : "views"}
            </button>
          </div>
          <div className="table-shell">
          <table className="tbl min-w-[520px]">
            <thead>
              <tr>
                <th>Clip</th>
                <th>Creator</th>
                <th>Platform</th>
                <th className="tbl-num">Views</th>
                <th className="tbl-num">Earned</th>
                <th className="tbl-num">Status</th>
              </tr>
            </thead>
            <tbody>
              {clips.map((clip) => {
                const status = displayStatus(clip.status);
                const StatusIcon = statusIcon[status];
                return (
                  <tr key={clip.title}>
                    <td className="font-medium whitespace-nowrap">{clip.title}</td>
                    <td>{clip.creator}</td>
                    <td>{clip.platform}</td>
                    <td className="tbl-num">{formatViews(clip.views)}</td>
                    <td className="tbl-num">
                      <span className="font-semibold text-primary">${clip.earnings.toFixed(2)}</span>
                    </td>
                    <td className="tbl-num">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusStyle[status]}`}>
                        <StatusIcon className="h-3 w-3" />
                        {status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-card to-transparent sm:hidden"
          />
        </div>
      </SpotlightCard>
    </div>
  );
}
