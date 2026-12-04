import { DollarSign, Eye, Users, Zap } from "lucide-react";
import { useScrollReveal } from "@/hooks/useScrollReveal";

/**
 * Proof, not promises. The old section carried unattributed personal
 * claims ("I quit my 9-to-5", "I'm only 15") with no source, no date
 * and no platform — on a page whose TrustPipeline stakes everything on
 * verifiability. This section now shows only aggregate numbers and
 * platform facts that match the rest of the page. Static grid: no
 * auto-rotation, no unreadable side cards, nothing to pause.
 */
const proofPoints = [
  {
    icon: DollarSign,
    value: "$70M+",
    label: "Paid to creators",
    text: "Paid out across verified campaigns, tracked per clip — not promised per post.",
  },
  {
    icon: Eye,
    value: "450B+",
    label: "Verified views",
    text: "Every view read from the platform, not from a screenshot.",
  },
  {
    icon: Users,
    value: "175K+",
    label: "Creators",
    text: "Creators matched to campaigns by niche, not by follower count.",
  },
  {
    icon: Zap,
    value: "240+",
    label: "Brand partners",
    text: "Brands set the rate per 1,000 verified views and the budget.",
  },
];

const TestimonialsSection = () => {
  const headerRef = useScrollReveal();
  const gridRef = useScrollReveal();

  return (
    <section id="testimonials" className="bg-glow-transition section-pad relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-px bg-gradient-to-r from-transparent via-platinum/20 to-transparent" />
      </div>

      <div className="container relative content-wide">
        <div ref={headerRef} className="scroll-reveal section-intro section-intro--center">
          <span className="section-intro-eyebrow block">Proof, not promises</span>
          <h2 className="section-intro-title">The numbers speak</h2>
          <p className="section-intro-copy">
            No anonymous quotes. What Amplify has actually paid, verified and matched.
          </p>
        </div>

        <div ref={gridRef} className="scroll-reveal grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {proofPoints.map((point) => (
            <div
              key={point.label}
              className="metric rounded-2xl border border-border/30 bg-card/50 p-6 text-center"
            >
              <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-platinum/10">
                <point.icon className="h-5 w-5 text-platinum" />
              </div>
              <p className="metric-value metric-value--lg font-display">{point.value}</p>
              <p className="metric-label mt-1">{point.label}</p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{point.text}</p>
            </div>
          ))}
        </div>

        <p className="mt-10 text-center text-sm text-muted-foreground">
          Every view verified before it counts. Every payout tracked.
        </p>
        <p className="mt-2 text-center text-xs text-muted-foreground">
          These are the platform figures shown across the site. The interactive
          dashboard preview above it is demonstration data, labelled as such.
        </p>
      </div>
    </section>
  );
};

export default TestimonialsSection;
