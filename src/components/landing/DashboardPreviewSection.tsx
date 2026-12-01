import { useScrollReveal } from "@/hooks/useScrollReveal";
import { DemoDashboard } from "./DemoDashboard";

const DashboardPreviewSection = () => {
  const headerRef = useScrollReveal();
  const frameRef = useScrollReveal();

  return (
    <section className="py-24 sm:py-32 px-4 relative overflow-hidden">
      <div className="container relative max-w-5xl">
        <div ref={headerRef} className="scroll-reveal text-center mb-14">
          <span className="text-primary text-xs font-semibold tracking-[0.2em] uppercase mb-4 block">
            The Platform
          </span>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold mb-4">
            Your command center
          </h2>
          <p className="text-muted-foreground max-w-xl mx-auto text-sm sm:text-base">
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
