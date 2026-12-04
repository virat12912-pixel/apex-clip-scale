import { useNavigate } from "react-router-dom";
import { forwardRef } from "react";
import { ArrowRight } from "lucide-react";
import { useScrollReveal } from "@/hooks/useScrollReveal";

const FinalCTASection = forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(
  (props, ref) => {
    const navigate = useNavigate();
    const revealRef = useScrollReveal();

    return (
      <section ref={ref} className="section-pad-roomy relative overflow-hidden" {...props}>
        {/* Animated light layer (final CTA only, per the foundation engine). */}
        <div aria-hidden="true" className="bg-glow-layer animate-glow-drift bg-glow-cta" />
        <div className="container relative z-10 content-standard">
          <div
            ref={revealRef}
            className="scroll-reveal effect-metal-frame rounded-3xl bg-card p-10 sm:p-16 text-center relative overflow-hidden"
          >
            {/* Dot grid overlay */}
            <div className="absolute inset-0 dot-grid opacity-30 pointer-events-none" />

            <div className="relative z-10">
              <h2 className="type-h2 mb-4">
                Start Growing Today
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground mb-10 max-w-md mx-auto">
                Join 175K+ creators, streamers, musicians, and brands already earning and collaborating on Amplify.
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                {/* Featured action: the only chrome-flow surface in the
                    final CTA. The Brand button stays plain secondary. */}
                <button
                  onClick={() => navigate("/auth")}
                  className="btn-primary chrome-flow w-full sm:w-auto"
                >
                  I&apos;m a Creator
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  onClick={() => navigate("/brand-application")}
                  className="btn-secondary w-full sm:w-auto"
                >
                  I&apos;m a Brand
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }
);

FinalCTASection.displayName = "FinalCTASection";

export default FinalCTASection;
