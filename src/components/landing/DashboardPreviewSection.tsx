import { useScrollReveal } from "@/hooks/useScrollReveal";
import { DemoDashboard } from "./DemoDashboard";

const DashboardPreviewSection = () => {
  const headerRef = useScrollReveal();
  const frameRef = useScrollReveal();

  return (
    <section className="bg-glow-dashboard section-pad relative overflow-hidden">
      <div className="container relative content-standard">
        <div ref={headerRef} className="scroll-reveal section-intro section-intro--center">
          <span className="section-intro-eyebrow block">
            The Platform
          </span>
          <h2 className="section-intro-title">
            Your command center
          </h2>
          <p className="section-intro-copy">
            Brands watch verified views and spend as it happens. Clippers watch the same numbers
            turn into money. Try it below. The figures are made up, the dashboard is real.
          </p>
        </div>

        <div ref={frameRef} className="scroll-reveal">
          <DemoDashboard />
        </div>
      </div>
    </section>
  );
};

export default DashboardPreviewSection;
