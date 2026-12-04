import { ArrowRight, LockKeyhole } from "lucide-react";
import { Link } from "react-router-dom";

const campaignFields = [
  { label: "Platform", value: "TikTok, Instagram or YouTube requirements" },
  { label: "Brief", value: "Creative direction and campaign assets" },
  { label: "Requirements", value: "Caption, mention and bio-link rules where required" },
  { label: "Eligible-view terms", value: "Rate, view thresholds and any per-post cap" },
  { label: "Budget availability", value: "Total budget and approved-spend tracking" },
];

const CampaignsPreviewSection = () => {
  return (
    <section id="campaigns" className="landing-anchor border-b border-border bg-background">
      <div className="landing-container landing-section grid gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:items-center lg:gap-16">
        <div>
          <p className="landing-eyebrow mb-4">Inside a campaign</p>
          <h2 className="landing-title text-4xl sm:text-5xl">Know the terms before you clip.</h2>
          <p className="landing-body mt-5 max-w-lg text-[15px]">
            Every opportunity should answer the practical questions: where to post, what to include, which views qualify, how earnings are calculated and how much budget remains.
          </p>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-muted-foreground">
            Live campaign details are available to signed-in users. Public visitors are not shown private campaign records.
          </p>
          <Link to="/campaigns" className="landing-button landing-button-primary mt-7">
            Sign in to view campaigns
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <article className="border-y border-border bg-card px-5 py-6 sm:px-7" aria-label="Campaign details explained">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Campaign record</p>
              <h3 className="mt-1 font-sans text-lg font-semibold text-foreground">The details that shape your work</h3>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
              Sign-in required
            </span>
          </div>
          <dl className="divide-y divide-border">
            {campaignFields.map((field) => (
              <div key={field.label} className="grid gap-1 py-4 sm:grid-cols-[10rem_1fr] sm:gap-5">
                <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">{field.label}</dt>
                <dd className="text-sm leading-relaxed text-foreground">{field.value}</dd>
              </div>
            ))}
          </dl>
          <p className="border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
            Actual availability, requirements and commercial terms appear on each campaign inside the app.
          </p>
        </article>
      </div>
    </section>
  );
};

export default CampaignsPreviewSection;
