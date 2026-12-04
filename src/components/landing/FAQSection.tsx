import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Link } from "react-router-dom";

const faqs = [
  {
    question: "Who can join Amplify?",
    answer: "Clippers and creators can create an account, connect their social accounts and explore campaigns available to them. Each campaign may set its own platform, account and content requirements. Brands start with the brand application so Amplify can review their goals and campaign fit.",
  },
  {
    question: "Do creators choose which campaigns to work on?",
    answer: "Yes. After signing in, creators can browse active campaigns, compare the brief and terms, and choose opportunities that fit their content and accounts. Submitting a clip means following that campaign's stated requirements.",
  },
  {
    question: "What makes a view or clip eligible?",
    answer: "Eligibility comes from the individual campaign terms. These can include the required platform, account ownership, caption or bio-link requirements, view thresholds, earning caps and remaining budget. A public view count by itself does not guarantee payment.",
  },
  {
    question: "How are submissions and views verified?",
    answer: "Creators submit the public post link. Amplify checks the linked account and applicable campaign requirements, retrieves platform view data where available, and keeps the submission through review. Pending metrics may be visible to the creator before they count toward approved campaign results.",
  },
  {
    question: "How are earnings calculated?",
    answer: "Each campaign defines its eligible-view rate and any minimum views, per-post cap or budget limits. Approved clip earnings follow those terms; pending estimates are not final approved earnings. Final verified campaign analytics can reconcile the amount used for payout.",
  },
  {
    question: "When can I request and receive a payout?",
    answer: "For a campaign payout, the required final analytics submission must be approved before the request unlocks. Requesting moves the eligible campaign amount into processing. It appears as paid only after Amplify processes the transfer. Current payout details and any timing questions are available in the app, the Terms, or through support.",
  },
  {
    question: "How do brand applications, budgets and fees work?",
    answer: "Brands submit their name, contact email and campaign goals for review. Campaign budget and applicable commercial terms are confirmed with Amplify during onboarding rather than assumed from a public price. Contact Amplify for current details before planning a launch.",
  },
  {
    question: "Is there a long-term commitment?",
    answer: "Creators choose which campaigns to participate in, subject to each campaign's terms. Any account, campaign or brand obligations should be checked in the applicable Terms before proceeding. If you are unsure about an ongoing commitment, contact support for clarification.",
  },
];

const FAQSection = () => {
  return (
    <section id="faq" className="landing-anchor landing-paper">
      <div className="landing-container landing-section grid gap-8 lg:grid-cols-[0.65fr_1.35fr] lg:gap-16">
        <div>
          <p className="landing-eyebrow mb-4">Operational questions</p>
          <h2 className="landing-title text-4xl sm:text-5xl">Before you post or launch.</h2>
          <p className="landing-body mt-5 max-w-md text-[15px]">
            The practical details of eligibility, verification, earnings and payouts — without promises the campaign terms cannot support.
          </p>
          <Link to="/contact" className="mt-6 inline-flex min-h-11 items-center text-sm font-semibold text-[hsl(var(--landing-paper-accent))] underline-offset-4 hover:underline">
            Ask Amplify a question →
          </Link>
        </div>

        <Accordion type="single" collapsible className="border-t border-[hsl(var(--landing-paper-border))]">
          {faqs.map((faq, index) => (
            <AccordionItem key={faq.question} value={`faq-${index}`} className="landing-paper-item">
              <AccordionTrigger className="landing-paper-trigger py-5 text-left font-sans text-[15px] font-semibold hover:no-underline sm:py-6 sm:text-base">
                {faq.question}
              </AccordionTrigger>
              <AccordionContent className="landing-paper-copy max-w-2xl pb-6 pr-6 text-sm leading-7">
                {faq.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
};

export default FAQSection;
