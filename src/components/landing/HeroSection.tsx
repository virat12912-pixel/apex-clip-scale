import { ArrowRight, Check, Clapperboard, Eye, Megaphone, WalletCards } from "lucide-react";
import { Link } from "react-router-dom";

const workflow = [
  {
    icon: Megaphone,
    label: "Campaign",
    title: "Brief and eligible-view terms",
    description: "Platform, requirements, rate, limits and budget.",
  },
  {
    icon: Clapperboard,
    label: "Clip",
    title: "Created, published and submitted",
    description: "Clippers share the public post link for review.",
  },
  {
    icon: Eye,
    label: "Verification",
    title: "Account, requirements and views checked",
    description: "Pending clips stay outside approved campaign spend.",
  },
  {
    icon: WalletCards,
    label: "Earnings",
    title: "Eligible performance moves through review",
    description: "Final analytics and payout status determine availability.",
  },
];

const HeroSection = () => {
  return (
    <section className="border-b border-border bg-background">
      <div className="landing-container grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[1.04fr_0.96fr] lg:gap-16 lg:py-20">
        <div className="max-w-2xl">
          <p className="landing-eyebrow mb-5">Performance-based short-form distribution</p>
          <h1 className="landing-title text-[2.8rem] sm:text-6xl lg:text-[4.6rem]">
            Turn short-form clips into measurable distribution.
          </h1>
          <p className="landing-body mt-6 max-w-xl text-base sm:text-lg">
            Brands launch clipping campaigns with clear terms. Clippers create and publish, submit their post links, and earn from eligible views after the required checks and approvals.
          </p>
          <p className="mt-4 max-w-xl border-l-2 border-primary pl-4 text-sm font-medium leading-relaxed text-foreground sm:text-base">
            Clippers get paid for the views their clips win for brands — subject to campaign terms, verification and payout status.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to="/campaigns" className="landing-button landing-button-primary min-h-12 px-5">
              Explore clipping
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/brand-application" className="landing-button landing-button-secondary min-h-12 px-5">
              Launch a brand campaign
            </Link>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-muted-foreground">
            <span>Built for TikTok, Instagram and YouTube</span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Campaign-by-campaign terms
            </span>
          </div>
        </div>

        <div className="landing-shadow-sm overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-foreground">The Amplify workflow</p>
              <p className="mt-1 text-xs text-muted-foreground">From campaign brief to payout status</p>
            </div>
            <span className="shrink-0 rounded-sm border border-border px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Illustrative
            </span>
          </div>

          <ol className="divide-y divide-border">
            {workflow.map((item, index) => (
              <li key={item.label} className="grid grid-cols-[auto_1fr] gap-4 px-5 py-4 sm:px-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-secondary text-primary">
                  <item.icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">0{index + 1} / {item.label}</span>
                  </div>
                  <h2 className="mt-1 font-sans text-sm font-semibold leading-snug text-foreground">{item.title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="border-t border-border bg-secondary/40 px-5 py-3 text-[11px] leading-relaxed text-muted-foreground">
            A view count alone is not a payment guarantee. Eligibility and campaign limits apply.
          </p>
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
