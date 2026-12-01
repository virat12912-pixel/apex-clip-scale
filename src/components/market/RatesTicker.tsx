import { useEffect, useMemo, useState } from "react";
import type { Campaign } from "@/hooks/useCampaigns";
import { formatCompact, formatMoney } from "@/lib/demoMarket";

/**
 * The live rates ticker: a seamless marquee (duplicated track) across the
 * top of the market. Rates jitter a little every few seconds so the strip
 * reads as a live tape, not a static banner.
 */
export function RatesTicker({
  campaigns,
  isDemo,
}: {
  campaigns: Campaign[];
  isDemo: boolean;
}) {
  const base = useMemo(
    () =>
      campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        rate: c.rate_value,
        unit: c.rate_unit,
      })),
    [campaigns],
  );
  const [rates, setRates] = useState<Record<string, number>>(() =>
    Object.fromEntries(base.map((b) => [b.id, b.rate])),
  );
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setRates(Object.fromEntries(base.map((b) => [b.id, b.rate])));
  }, [base]);

  useEffect(() => {
    const t = window.setInterval(() => {
      setRates((prev) => {
        const next = { ...prev };
        for (const b of base) {
          // Small live walk: ±1.5%, never below $0.50.
          const jitter = 1 + (Math.random() - 0.5) * 0.03;
          next[b.id] = Math.max(0.5, (next[b.id] ?? b.rate) * jitter);
        }
        return next;
      });
      setTick((v) => v + 1);
    }, 2800);
    return () => window.clearInterval(t);
  }, [base]);

  const totalRemaining = campaigns.reduce(
    (s, c) => s + Math.max(0, c.total_budget - c.spent_budget),
    0,
  );
  const totalPaid = campaigns.reduce((s, c) => s + c.spent_budget, 0);

  const items = base.map((b) => ({
    key: b.id,
    label: b.name,
    rate: rates[b.id] ?? b.rate,
    unit: b.unit,
  }));

  const strip = (suffix: string) => (
    <div className="flex shrink-0 items-center" aria-hidden={suffix === "b"}>
      <span className="mx-4 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-primary">
        <span className="v4-live-dot inline-block h-1.5 w-1.5 rounded-full bg-primary" />
        Live rates{isDemo ? " · demo" : ""}
      </span>
      {items.map((it) => (
        <span
          key={`${suffix}-${it.key}`}
          className="mx-4 flex items-baseline gap-1.5 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground"
        >
          <span className="text-foreground/90">{it.label}</span>
          <span key={tick} className="v4-tick-up v4-nums text-primary">
            ${it.rate.toFixed(2)}/{formatCompact(it.unit)}
          </span>
        </span>
      ))}
      <span className="mx-4 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
        <span className="text-foreground/90">{formatMoney(totalRemaining)} left in market</span>
        {" · "}
        <span className="text-primary v4-nums">{formatMoney(totalPaid)} paid out</span>
      </span>
      <span className="mx-4 text-primary/40">///</span>
    </div>
  );

  return (
    <div className="relative overflow-hidden border-b border-border/60 bg-black/60 py-2">
      <div className="v4-ticker-track">
        {strip("a")}
        {strip("b")}
      </div>
    </div>
  );
}
