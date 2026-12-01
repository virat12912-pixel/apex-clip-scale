import { UserPlus, Search, Film, DollarSign, Megaphone, Users, BarChart3, Rocket } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

const creatorSteps = [
  {
    icon: UserPlus,
    title: "Sign up free",
    description: "Create your account in seconds. Choose creator or brand — no fees, no commitments.",
  },
  {
    icon: Search,
    title: "Browse campaigns",
    description: "Discover paid campaigns from brands looking for creators like you. Filter by niche and budget.",
  },
  {
    icon: Film,
    title: "Create & post",
    description: "Make content your way. Post brand-approved assets or use your own creative style.",
  },
  {
    icon: DollarSign,
    title: "Get paid",
    description: "Earn for every 1,000 views. Track earnings in real-time and withdraw anytime.",
  },
];

const brandSteps = [
  {
    icon: Rocket,
    title: "Apply as a brand",
    description: "Tell us about your brand and campaign goals. We'll get you set up in no time.",
  },
  {
    icon: Megaphone,
    title: "Launch a campaign",
    description: "Set your budget, target audience, and creative direction. We handle the rest.",
  },
  {
    icon: Users,
    title: "Creators promote you",
    description: "Verified creators make content featuring your brand and post it to their audiences.",
  },
  {
    icon: BarChart3,
    title: "Track results",
    description: "Monitor views, engagement, and ROI in real-time from your dashboard.",
  },
];

const HowItWorksSection = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"creators" | "brands">("creators");
  const steps = activeTab === "creators" ? creatorSteps : brandSteps;

  return (
    <section id="how-it-works" className="px-4 py-20 sm:py-24">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10">
          <span className="mb-4 block text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
            How it works
          </span>
          <h2 className="text-gradient text-3xl font-bold sm:text-4xl md:text-5xl">Get started in 4 steps</h2>
          <p className="mt-3 max-w-xl text-sm text-white/60 sm:text-base">
            Whether you're creating or launching — it's simple, fast, and free.
          </p>
        </div>

        {/* Tab toggle */}
        <div className="mb-8 flex w-fit items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1">
          <button
            onClick={() => setActiveTab("creators")}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition-all duration-300 ${
              activeTab === "creators" ? "bg-white text-black" : "text-white/60 hover:text-white"
            }`}
          >
            For Creators
          </button>
          <button
            onClick={() => setActiveTab("brands")}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition-all duration-300 ${
              activeTab === "brands" ? "bg-white text-black" : "text-white/60 hover:text-white"
            }`}
          >
            For Brands
          </button>
        </div>

        {/* Steps — flat numbered grid, no timeline */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, i) => (
            <div key={`${activeTab}-${step.title}`} className="surface-gradient rounded-xl p-6">
              <div className="mb-5 flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/[0.08]">
                  <step.icon className="h-5 w-5 text-white" />
                </span>
                <span className="text-gradient font-display text-5xl font-bold">0{i + 1}</span>
              </div>
              <h3 className="mb-2 font-display text-lg font-bold text-white">{step.title}</h3>
              <p className="text-sm leading-relaxed text-white/60">{step.description}</p>
            </div>
          ))}
        </div>

        {/* CTA button */}
        <div className="mt-10">
          <button
            onClick={() => navigate(activeTab === "creators" ? "/auth" : "/brand-application")}
            className="rounded-full bg-white px-10 py-4 text-sm font-bold text-black transition-all duration-300 hover:scale-105 hover:bg-white/90 active:scale-[0.98]"
          >
            {activeTab === "creators" ? "Start Clipping" : "Launch a Campaign"}
          </button>
        </div>
      </div>
    </section>
  );
};

export default HowItWorksSection;
