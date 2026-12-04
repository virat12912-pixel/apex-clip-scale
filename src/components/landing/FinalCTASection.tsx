import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

const FinalCTASection = () => {
  return (
    <section className="bg-background">
      <div className="landing-container py-14 sm:py-20">
        <div className="grid gap-8 border-l-2 border-primary pl-6 sm:pl-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="landing-eyebrow mb-4">Start with the right campaign</p>
            <h2 className="landing-title max-w-2xl text-4xl sm:text-5xl">Make the next clip count.</h2>
            <p className="landing-body mt-4 max-w-xl text-[15px]">
              Find a campaign with terms that fit your content, or bring Amplify the brief you want clippers to distribute.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
            <Link to="/campaigns" className="landing-button landing-button-primary min-h-12 px-5">
              Explore clipping
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/brand-application" className="landing-button landing-button-secondary min-h-12 px-5">
              Launch a brand campaign
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};

export default FinalCTASection;
