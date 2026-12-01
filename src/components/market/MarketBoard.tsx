import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Campaign } from "@/hooks/useCampaigns";
import { MarketRow } from "./MarketRow";
import { formatMoney } from "@/lib/demoMarket";

type SortKey = "rate" | "remaining" | "ending";

/**
 * The market itself: a live board of full-width campaign rows.
 * Sort + search live in the board header; rows expand in place.
 */
export function MarketBoard({
  campaigns,
  isDemo,
  isLoading,
}: {
  campaigns: Campaign[];
  isDemo: boolean;
  isLoading?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("rate");

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = campaigns.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.niche || "").toLowerCase().includes(q),
    );
    const sorted = [...list];
    if (sort === "rate") sorted.sort((a, b) => b.rate_value - a.rate_value);
    if (sort === "remaining")
      sorted.sort(
        (a, b) => b.total_budget - b.spent_budget - (a.total_budget - a.spent_budget),
      );
    if (sort === "ending")
      sorted.sort(
        (a, b) =>
          new Date(a.end_date || 0).getTime() - new Date(b.end_date || 0).getTime(),
      );
    return sorted;
  }, [campaigns, query, sort]);

  const totalRemaining = campaigns.reduce(
    (s, c) => s + Math.max(0, c.total_budget - c.spent_budget),
    0,
  );

  return (
    <section id="market" aria-label="Live campaign market" className="mx-auto max-w-7xl px-0 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 px-4 pb-4 pt-8 sm:px-0">
        <div data-enter>
          <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.24em] text-primary">
            <span className="v4-live-dot inline-block h-2 w-2 rounded-full bg-primary" />
            Live market
            {isDemo && (
              <span className="rounded-sm border border-primary/40 px-1.5 py-0.5 text-[9px] text-primary">
                Demo — example data
              </span>
            )}
          </p>
          <h1 className="mt-3 font-display text-5xl font-semibold uppercase leading-[0.95] tracking-wide text-foreground sm:text-6xl">
            Attention,
            <br />
            <span className="text-primary">priced live.</span>
          </h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Every live campaign, its rate, and what is left in the pool — on
            one screen. Open a row, read the brief, post a clip, get paid per
            verified view. No applications, no follower minimums.
          </p>
        </div>
        <div className="text-right" data-enter>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Left in the market
          </p>
          <p className="v4-nums mt-1 font-display text-5xl font-semibold leading-none text-primary">
            {formatMoney(totalRemaining)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            {rows.length} live campaign{rows.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-y border-border/60 px-4 py-3 sm:px-0" data-enter>
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search campaigns…"
            aria-label="Search campaigns"
            className="h-10 w-full rounded-sm border border-border bg-white/[0.03] pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
          />
        </div>
        <div className="flex gap-1" role="group" aria-label="Sort campaigns">
          {(
            [
              ["rate", "Highest rate"],
              ["remaining", "Most budget left"],
              ["ending", "Ending soon"],
            ] as [SortKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSort(key)}
              aria-pressed={sort === key}
              className={`rounded-sm px-2 py-2 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors sm:px-3 sm:text-[11px] ${
                sort === key
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-0" aria-label="Loading market">
          {Array(4)
            .fill(0)
            .map((_, i) => (
              <div key={i} className="animate-pulse border-b border-border/60 px-4 py-6 sm:px-0">
                <div className="h-8 w-2/3 rounded bg-white/5" />
                <div className="mt-3 h-3 w-1/3 rounded bg-white/5" />
              </div>
            ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-16 text-center sm:px-0">
          <p className="font-display text-2xl uppercase tracking-wide text-foreground">
            No campaigns match
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Try a different search — or check back, new campaigns open daily.
          </p>
        </div>
      ) : (
        <div>
          {rows.map((c, i) => (
            <MarketRow key={c.id} campaign={c} index={i} isDemo={isDemo} defaultOpen={i === 0} />
          ))}
        </div>
      )}

      {isDemo && (
        <p className="px-4 py-4 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70 sm:px-0">
          Demo market — example campaigns and figures, shown so you can see
          the market before signing in. Real campaigns replace these once you
          are in.
        </p>
      )}
    </section>
  );
}
