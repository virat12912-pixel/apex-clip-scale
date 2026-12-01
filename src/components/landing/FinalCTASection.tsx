import { useNavigate } from "react-router-dom";
import { forwardRef } from "react";

const FinalCTASection = forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(
  (props, ref) => {
    const navigate = useNavigate();

    return (
      <section ref={ref} className="px-4 py-20 sm:py-24" {...props}>
        <div className="mx-auto max-w-7xl">
          <div className="cta-gradient relative overflow-hidden rounded-3xl border border-white/10 p-10 text-center sm:p-16">
            {/* Dot grid overlay */}
            <div className="absolute inset-0 dot-grid opacity-30 pointer-events-none" />

            <div className="relative z-10">
              <h2 className="text-gradient mb-4 text-3xl font-bold sm:text-4xl md:text-5xl">
                Clip. Post. Get paid.
              </h2>
              <p className="mx-auto mb-10 max-w-md text-sm text-white/60 sm:text-base">
                Join creators turning views into income — and brands getting seen by the
                audiences that matter.
              </p>

              <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
                <button
                  onClick={() => navigate("/auth")}
                  className="w-full rounded-full bg-white px-8 py-3.5 text-sm font-bold text-black transition-all duration-300 hover:scale-105 hover:bg-white/90 active:scale-[0.98] sm:w-auto"
                >
                  I'm a Creator →
                </button>
                <button
                  onClick={() => navigate("/brand-application")}
                  className="w-full rounded-full border border-white/25 px-8 py-3.5 text-sm font-bold text-white transition-all duration-300 hover:border-white/60 hover:bg-white/5 hover:scale-105 active:scale-[0.98] sm:w-auto"
                >
                  I'm a Brand →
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
