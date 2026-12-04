import { ArrowUpRight, Check } from "lucide-react";
import { Link } from "react-router-dom";

const audiences = [
  {
    id: "for-clippers",
    eyebrow: "For clippers & creators",
    title: "Choose the work. Publish the clip. Track the outcome.",
    description: "Use your own content style and social accounts to participate in campaigns whose requirements and eligible-view terms fit you.",
    items: [
      "Discover active campaigns after signing in",
      "Submit post links and follow each review status",
      "Track views, earnings, final analytics and payout progress",
    ],
    link: "/campaigns",
    cta: "Explore clipping",
  },
  {
    id: "for-brands",
    eyebrow: "For brands",
    title: "Turn a brief into distributed short-form content.",
    description: "Launch a performance-based campaign with defined requirements and budget, then review creator submissions as performance is verified.",
    items: [
      "Apply with your campaign goals and contact details",
      "Define platforms, requirements, budget and payout terms",
      "Review submissions and track accepted performance",
    ],
    link: "/brand-application",
    cta: "Launch a brand campaign",
  },
];

const WhoItsForSection = () => {
  return (
    <section id="features" className="landing-anchor landing-band border-b border-border">
      <div className="landing-container landing-section">
        <div className="max-w-2xl">
          <p className="landing-eyebrow mb-4">Two sides, one campaign record</p>
          <h2 className="landing-title text-4xl sm:text-5xl">Built for the people making and funding the clips.</h2>
        </div>

        <div className="mt-10 grid overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-2">
          {audiences.map((audience, index) => (
            <article
              id={audience.id}
              key={audience.id}
              className={`landing-anchor flex flex-col p-6 sm:p-8 lg:p-10 ${index === 0 ? "border-b border-border lg:border-b-0 lg:border-r" : "bg-secondary/30"}`}
            >
              <p className="landing-eyebrow">{audience.eyebrow}</p>
              <h3 className="mt-5 max-w-md font-display text-3xl font-normal leading-[1.05] tracking-tight text-foreground">{audience.title}</h3>
              <p className="landing-body mt-4 text-sm">{audience.description}</p>
              <ul className="mt-7 space-y-4">
                {audience.items.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm leading-relaxed text-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <Link to={audience.link} className="mt-8 inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-primary transition-colors hover:text-foreground">
                {audience.cta}
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};

export default WhoItsForSection;
