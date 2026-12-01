import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ArrowUpRight, Check, Smartphone, Camera, Play } from "lucide-react";
import type { Campaign } from "@/hooks/useCampaigns";
import { formatCompact, formatMoney, formatRate, payForViews, timeLeft } from "@/lib/demoMarket";
import { animateHeight } from "@/lib/motion";
import { useAuth } from "@/hooks/useAuth";

const platformIcons: Record<string, React.ReactNode> = {
  tiktok: <Smartphone className="h-3.5 w-3.5" />,
  instagram: <Camera className="h-3.5 w-3.5" />,
  youtube: <Play className="h-3.5 w-3.5" />,
};

function requirementLines(req: string | null): string[] {
  if (!req) return [];
  return req
    .split(/\n|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
}

/**
 * One campaign as a full-width live row. Clicking expands it IN PLACE
 * (GSAP height animation) to the brief, requirements, worked pay maths
 * and the submit action. No drawer, no separate page needed to decide.
 */
export function MarketRow({
  campaign,
  index,
  isDemo,
  defaultOpen = false,
}: {
  campaign: Campaign;
  index: number;
  isDemo: boolean;
  defaultOpen?: boolean;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(defaultOpen);
  const panelRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      if (panelRef.current) {
        panelRef.current.style.display = defaultOpen ? "block" : "none";
        panelRef.current.style.height = defaultOpen ? "auto" : "0px";
        panelRef.current.style.opacity = defaultOpen ? "1" : "0";
      }
      return;
    }
    animateHeight(panelRef.current, open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  const remaining = Math.max(0, Number(campaign.total_budget) - Number(campaign.spent_budget));
  const usedPct = campaign.total_budget > 0
    ? Math.min(100, (Number(campaign.spent_budget) / Number(campaign.total_budget)) * 100)
    : 0;
  const isLive = campaign.status === "active";
  const reqs = requirementLines(campaign.requirements);
  const submitHref = isDemo || !user ? "/auth" : `/campaigns/${campaign.id}`;
  const submitLabel = isDemo || !user ? "Sign in to submit" : "Submit a clip";

  return (
    <article
      className={`v4-row border-b border-border/60 ${open ? "bg-white/[0.025]" : ""}`}
      data-reveal
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-4 text-left sm:gap-5 sm:px-6 sm:py-5 lg:grid-cols-[3rem_minmax(0,1.6fr)_auto_auto_auto_2rem]"
      >
        <span className="hidden font-mono text-xs text-muted-foreground/60 lg:block">
          {String(index + 1).padStart(2, "0")}
        </span>

        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-xl font-semibold uppercase leading-none tracking-wide text-foreground sm:text-2xl">
              {campaign.name}
            </span>
            {isDemo && (
              <span className="rounded-sm border border-primary/40 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.18em] text-primary">
                Demo
              </span>
            )}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className={`v4-live-dot inline-block h-1.5 w-1.5 rounded-full ${isLive ? "bg-primary" : "bg-amber-400"}`} />
              {isLive ? "Live" : campaign.status}
            </span>
            {campaign.niche && <span>{campaign.niche}</span>}
            {campaign.platforms?.map((p) => (
              <span key={p} className="flex items-center gap-1">
                {platformIcons[p]} {p}
              </span>
            ))}
            <span className="text-muted-foreground/70">{timeLeft(campaign)}</span>
          </span>
        </span>

        <span className="v4-row-rate text-right">
          <span className="v4-nums block font-display text-3xl font-semibold leading-none text-primary sm:text-4xl">
            ${Number(campaign.rate_value).toFixed(2)}
          </span>
          <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            per {formatCompact(campaign.rate_unit)} views
          </span>
        </span>

        <span className="hidden text-right lg:block">
          <span className="v4-nums block font-mono text-sm text-foreground">
            {formatMoney(Number(campaign.spent_budget))}
          </span>
          <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            paid out so far
          </span>
        </span>

        <span className="hidden w-36 text-right lg:block">
          <span className="v4-nums block font-mono text-sm text-foreground">
            {formatMoney(remaining)}
          </span>
          <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-white/10">
            <span
              className="block h-full bg-primary transition-all duration-700"
              style={{ width: `${Math.max(0, 100 - usedPct)}%` }}
            />
          </span>
          <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            budget left
          </span>
        </span>

        <ChevronDown
          className={`hidden h-5 w-5 text-muted-foreground transition-transform duration-300 lg:block ${open ? "rotate-180 text-primary" : ""}`}
        />
      </button>

      {/* Expanded panel — brief, requirements, pay maths, submit. */}
      <div
        ref={panelRef}
        className="overflow-hidden"
        style={{ display: defaultOpen ? "block" : "none", height: defaultOpen ? "auto" : 0 }}
      >
        <div className="grid gap-6 border-t border-border/40 px-4 py-6 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr] lg:gap-10">
          <div>
            <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
              The brief
            </p>
            <p className="max-w-xl text-[15px] leading-relaxed text-foreground/85">
              {campaign.description || "No brief provided yet."}
            </p>
            {campaign.required_hashtags?.length ? (
              <p className="mt-4 font-mono text-xs text-muted-foreground">
                Required tags:{" "}
                <span className="text-foreground">{campaign.required_hashtags.join(" ")}</span>
              </p>
            ) : null}
          </div>

          <div>
            <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
              Requirements
            </p>
            {reqs.length ? (
              <ul className="space-y-2">
                {reqs.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-foreground/85">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No special requirements.</p>
            )}
          </div>

          <div>
            <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
              What it pays — {formatRate(campaign)}
            </p>
            <div className="space-y-1.5 font-mono text-sm">
              <p className="flex justify-between gap-4">
                <span className="text-muted-foreground">100K verified views</span>
                <span className="v4-nums text-primary">{formatMoney(payForViews(campaign, 100_000))}</span>
              </p>
              <p className="flex justify-between gap-4">
                <span className="text-muted-foreground">1M verified views</span>
                <span className="v4-nums text-primary">{formatMoney(payForViews(campaign, 1_000_000))}</span>
              </p>
              <p className="flex justify-between gap-4">
                <span className="text-muted-foreground">Min. views to count</span>
                <span className="v4-nums text-foreground">{formatCompact(campaign.min_views)}</span>
              </p>
              {campaign.max_earnings_per_post ? (
                <p className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Max per clip</span>
                  <span className="v4-nums text-foreground">{formatMoney(campaign.max_earnings_per_post)}</span>
                </p>
              ) : null}
              {campaign.min_payout_views ? (
                <p className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Min. payout views</span>
                  <span className="v4-nums text-foreground">{formatCompact(campaign.min_payout_views)}</span>
                </p>
              ) : null}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                to={submitHref}
                className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-4 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.98]"
              >
                {submitLabel}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              {!isDemo && (
                <Link
                  to={`/campaigns/${campaign.id}`}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-border px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  Full campaign
                </Link>
              )}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground/80">
              Only views after submission count. Submitted → Checked → Decided,
              re-checked around the clock. Platform data, not screenshots.
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
