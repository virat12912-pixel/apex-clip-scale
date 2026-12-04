import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useScrollReveal } from "@/hooks/useScrollReveal";

const faqs = [
  { q: "Who can sign up as a creator?", a: "Anyone with a social media presence — from micro-influencers to full-time creators — is welcome. We support TikTok, Instagram, YouTube, and more." },
  { q: "How much does it cost to run a campaign?", a: "You set a rate per 1,000 verified views — for example, $12 per 1,000 views — and a total budget. You only pay for views that clear verification, and spend stops when the budget is used. There is no charge per post, per click or per conversion." },
  { q: "How do I get paid?", a: "Creators earn per 1,000 verified views at the campaign's rate. Once your balance reaches the $10 payout minimum, you can request a payout to your preferred method." },
  { q: "Can I choose the creators I work with?", a: "Yes. You can hand-pick creators or let our system match you with the best fits based on your campaign goals." },
  { q: "Is there a fee to join?", a: "Nope. It's 100% free to join and apply to campaigns." },
  { q: "Can I track results in real time?", a: "Absolutely. Our dashboard gives you live insights into performance — views, engagement, and content stats." },
  { q: "Do I need a large following?", a: "Not necessarily. We work with creators of all sizes. Brands care about engagement and authenticity, not just follower count." },
  { q: "Do I need to sign a long-term contract?", a: "No. You can run one-off campaigns or scale over time — completely on your terms." },
];

const FAQSection = () => {
  const headerRef = useScrollReveal();
  const listRef = useScrollReveal();

  return (
    <section id="faq" className="bg-glow-faq section-pad relative">
      <div className="container content-narrow relative">
        <div ref={headerRef} className="scroll-reveal section-intro section-intro--center">
          <span className="section-intro-eyebrow block">
            FAQ
          </span>
          <h2 className="section-intro-title">
            Got Questions?
          </h2>
          <p className="section-intro-copy">
            Everything you need to know about Amplify — for creators and brands.
          </p>
        </div>

        <div ref={listRef} className="scroll-reveal">
          <Accordion type="single" collapsible className="space-y-3">
            {faqs.map((faq, i) => (
              <AccordionItem
                key={i}
                value={`item-${i}`}
                className="faq-item border border-border/30 rounded-xl px-6 bg-card/30 hover:border-platinum/30 transition-all duration-300 data-[state=open]:border-platinum/40"
              >
                <AccordionTrigger className="text-left text-sm font-medium hover:no-underline py-5 hover:text-foreground transition-colors">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground text-sm pb-5 leading-relaxed">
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
