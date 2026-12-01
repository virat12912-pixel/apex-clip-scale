import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const faqs = [
  { q: "Who can sign up as a creator?", a: "Anyone with a social media presence — from micro-influencers to full-time creators — is welcome. We support TikTok, Instagram, YouTube, and more." },
  { q: "How much does it cost to run a campaign?", a: "You set your own budget. You only pay for results — whether it's posts, clicks, or conversions." },
  { q: "How do I get paid?", a: "You'll receive payouts via your preferred method once you hit the minimum payout threshold." },
  { q: "Can I choose the creators I work with?", a: "Yes. You can hand-pick creators or let our system match you with the best fits based on your campaign goals." },
  { q: "Is there a fee to join?", a: "Nope. It's 100% free to join and apply to campaigns." },
  { q: "Can I track results in real time?", a: "Absolutely. Our dashboard gives you live insights into performance — views, engagement, and content stats." },
  { q: "Do I need a large following?", a: "Not necessarily. We work with creators of all sizes. Brands care about engagement and authenticity, not just follower count." },
  { q: "Do I need to sign a long-term contract?", a: "No. You can run one-off campaigns or scale over time — completely on your terms." },
];

const FAQSection = () => {
  return (
    <section id="faq" className="px-4 py-20 sm:py-24">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10">
          <span className="mb-4 block text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
            FAQ
          </span>
          <h2 className="text-gradient text-3xl font-bold sm:text-4xl md:text-5xl">Got questions?</h2>
          <p className="mt-3 max-w-xl text-sm text-white/60 sm:text-base">
            Everything you need to know about Amplify — for creators and brands.
          </p>
        </div>

        <div className="max-w-3xl">
          <Accordion type="single" collapsible className="space-y-3">
            {faqs.map((faq, i) => (
              <AccordionItem
                key={i}
                value={`item-${i}`}
                className="faq-item rounded-xl border border-white/10 bg-white/[0.03] px-6 transition-all duration-300 hover:border-white/20 data-[state=open]:border-white/30 data-[state=open]:shadow-[0_0_20px_hsl(0_0%_100%/0.07)]"
              >
                <AccordionTrigger className="py-5 text-left text-sm font-medium text-white transition-colors hover:text-white hover:no-underline">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-relaxed text-white/50">
                  {faq.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </section>
  );
};

export default FAQSection;
