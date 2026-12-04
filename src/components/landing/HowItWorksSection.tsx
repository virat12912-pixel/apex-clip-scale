import { ClipboardList, FileCheck2, Send, WalletCards } from "lucide-react";

const steps = [
  {
    icon: ClipboardList,
    number: "01",
    title: "Brand launches a campaign",
    description: "The brief sets the platform, creative direction, requirements, eligible-view payout terms and available budget.",
  },
  {
    icon: Send,
    number: "02",
    title: "Clippers create and publish",
    description: "A clipper chooses a suitable campaign, posts the clip on the required platform and submits the public post link.",
  },
  {
    icon: FileCheck2,
    number: "03",
    title: "Submission and views are checked",
    description: "Amplify checks the linked account and campaign requirements, retrieves view data where available, and reviews the submission.",
  },
  {
    icon: WalletCards,
    number: "04",
    title: "Eligible earnings move forward",
    description: "Approved performance counts under the campaign terms. Final analytics approval unlocks a payout request, which then moves through processing.",
  },
];

const HowItWorksSection = () => {
  return (
    <section id="how-it-works" className="landing-anchor landing-paper">
      <div className="landing-container landing-section">
        <div className="grid gap-5 lg:grid-cols-[1fr_0.72fr] lg:items-end">
          <div>
            <p className="landing-eyebrow mb-4">One connected workflow</p>
            <h2 className="landing-title max-w-2xl text-4xl sm:text-5xl lg:text-6xl">
              A clear line from brief to payout.
            </h2>
          </div>
          <p className="landing-body max-w-xl text-[15px] lg:justify-self-end">
            Both sides work from the same campaign record: what to make, what to submit, what has been reviewed and what happens next.
          </p>
        </div>

        <ol className="mt-10 border-y border-[hsl(var(--landing-paper-border))] sm:mt-12 lg:grid lg:grid-cols-4">
          {steps.map((step, index) => (
            <li
              key={step.number}
              className={`relative grid grid-cols-[2.5rem_1fr] gap-4 py-6 lg:block lg:px-6 lg:py-8 ${index > 0 ? "border-t border-[hsl(var(--landing-paper-border))] lg:border-l lg:border-t-0" : ""} ${index === 0 ? "lg:pl-0" : ""}`}
            >
              <div className="flex items-center justify-between lg:mb-8">
                <span className="font-sans text-xs font-semibold tracking-[0.16em] text-[hsl(var(--landing-paper-accent))]">{step.number}</span>
                <step.icon className="hidden h-5 w-5 text-[hsl(var(--landing-paper-accent))] lg:block" aria-hidden="true" />
              </div>
              <div>
                <step.icon className="mb-3 h-5 w-5 text-[hsl(var(--landing-paper-accent))] lg:hidden" aria-hidden="true" />
                <h3 className="font-sans text-base font-semibold leading-snug text-[hsl(var(--landing-paper-foreground))]">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[hsl(var(--landing-paper-muted))]">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>

        <p className="mt-5 max-w-3xl text-xs leading-relaxed text-[hsl(var(--landing-paper-muted))]">
          Pending estimates are not approved spend. Submission acceptance, campaign limits, final analytics review and payout processing are separate steps.
        </p>
      </div>
    </section>
  );
};

export default HowItWorksSection;
