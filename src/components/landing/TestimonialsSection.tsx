import { FileText, ListChecks, WalletCards } from "lucide-react";

const principles = [
  {
    icon: FileText,
    title: "Terms before assumptions",
    description: "Campaign briefs define the platform, requirements, eligible-view rate, thresholds, caps and budget context that shape participation.",
  },
  {
    icon: ListChecks,
    title: "Trackable submission states",
    description: "A submitted link is not the same as an accepted clip. Review status keeps pending performance separate from approved campaign results.",
  },
  {
    icon: WalletCards,
    title: "Visible payout progress",
    description: "Final analytics approval, payout requests, processing and paid status are distinct steps, so creators can see where their campaign earnings stand.",
  },
];

const TestimonialsSection = () => {
  return (
    <section id="trust" className="landing-anchor landing-band border-b border-border">
      <div className="landing-container landing-section">
        <div className="max-w-3xl">
          <p className="landing-eyebrow mb-4">Clarity over inflated claims</p>
          <h2 className="landing-title text-4xl sm:text-5xl">Built around clear campaign terms and trackable submissions.</h2>
          <p className="landing-body mt-5 max-w-2xl text-[15px]">
            Performance-based does not mean every view is payable. Eligibility, campaign limits, submission review, final verification and payout status all matter.
          </p>
        </div>

        <div className="mt-10 grid border-y border-border lg:grid-cols-3">
          {principles.map((principle, index) => (
            <article key={principle.title} className={`py-7 lg:px-8 lg:py-9 ${index > 0 ? "border-t border-border lg:border-l lg:border-t-0" : ""} ${index === 0 ? "lg:pl-0" : ""}`}>
              <principle.icon className="h-5 w-5 text-primary" aria-hidden="true" />
              <h3 className="mt-5 font-sans text-base font-semibold text-foreground">{principle.title}</h3>
              <p className="landing-body mt-3 text-sm">{principle.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};

export default TestimonialsSection;
