import {
  UserPlus,
  Search,
  Film,
  DollarSign,
  Megaphone,
  Users,
  BarChart3,
  Rocket,
  Shield,
  Zap,
  TrendingUp,
  BookOpen,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useScrollReveal } from "@/hooks/useScrollReveal";

const creatorSteps = [
  {
    icon: UserPlus,
    title: "Sign Up Free",
    description: "Create your account in seconds. Choose creator or brand — no fees, no commitments.",
  },
  {
    icon: Search,
    title: "Browse Campaigns",
    description: "Discover paid campaigns from brands looking for creators like you. Filter by niche and budget.",
  },
  {
    icon: Film,
    title: "Create & Post",
    description: "Make content your way. Post brand-approved assets or use your own creative style.",
  },
  {
    icon: DollarSign,
    title: "Get Paid",
    description: "Earn for every 1,000 views. Track earnings in real-time and withdraw anytime.",
  },
];

const brandSteps = [
  {
    icon: Rocket,
    title: "Apply as a Brand",
    description: "Tell us about your brand and campaign goals. We'll get you set up in no time.",
  },
  {
    icon: Megaphone,
    title: "Launch a Campaign",
    description: "Set your budget, target audience, and creative direction. We handle the rest.",
  },
  {
    icon: Users,
    title: "Creators Promote You",
    description: "Verified creators make content featuring your brand and post it to their audiences.",
  },
  {
    icon: BarChart3,
    title: "Track Results",
    description: "Monitor views, engagement, and ROI in real-time from your dashboard.",
  },
];

const creatorBenefits = [
  { icon: DollarSign, title: "Get Paid Per View", desc: "Creators, streamers, and musicians earn for every 1,000 views." },
  { icon: TrendingUp, title: "Grow Your Audience", desc: "Access campaigns that match your niche and content style." },
  { icon: BookOpen, title: "Free Training", desc: "Expert guidance to help you succeed, no matter your platform." },
];

const brandBenefits = [
  { icon: BarChart3, title: "Real-Time Analytics", desc: "Track views, clicks, and conversions live." },
  { icon: Shield, title: "Pay for Performance", desc: "Only pay when creators deliver real results." },
  { icon: Zap, title: "Fast Matching", desc: "Get matched with the right creators instantly." },
];

const TimelineStep = ({ step, index }: { step: typeof creatorSteps[0]; index: number }) => {
  const isEven = index % 2 === 0;

  // No scroll-reveal here on purpose: the steps re-mount on every tab
  // switch, and replaying an observer-driven reveal read as a flash.
  // The wrapper below carries one short fade-up per tab instead.
  return (
    <div className="relative flex items-center gap-6 md:gap-10">
      {/* Desktop: alternating layout */}
      <div className={`hidden md:flex items-center w-full ${isEven ? "" : "flex-row-reverse"}`}>
        {/* Content card */}
        <div className={`flex-1 ${isEven ? "text-right pr-10" : "text-left pl-10"}`}>
          <div
            className={`inline-block rounded-2xl border border-border/40 bg-card/40 p-6 transition-all duration-300 hover:border-platinum/40 hover:-translate-y-1 backdrop-blur-sm ${
              isEven ? "ml-auto" : "mr-auto"
            }`}
          >
            <step.icon className="w-5 h-5 text-platinum mb-3" />
            <h3 className="text-lg font-bold mb-2">{step.title}</h3>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-xs">{step.description}</p>
          </div>
        </div>

        {/* Center timeline dot */}
        <div className="relative flex-shrink-0">
          <div className="w-10 h-10 rounded-full bg-platinum/15 border-2 border-platinum flex items-center justify-center timeline-dot">
            <span className="text-xs font-bold text-platinum">{index + 1}</span>
          </div>
        </div>

        {/* Empty spacer */}
        <div className="flex-1" />
      </div>

      {/* Mobile: simple layout */}
      <div className="md:hidden flex items-start gap-4 w-full">
        <div className="relative flex-shrink-0">
          <div className="w-10 h-10 rounded-full bg-platinum/15 border-2 border-platinum flex items-center justify-center timeline-dot">
            <span className="text-xs font-bold text-platinum">{index + 1}</span>
          </div>
        </div>
        <div className="flex-1 pb-8">
          <step.icon className="w-5 h-5 text-platinum mb-2" />
          <h3 className="text-base font-bold mb-1.5">{step.title}</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">{step.description}</p>
        </div>
      </div>
    </div>
  );
};

type Tab = "creators" | "brands";

const HowItWorksSection = () => {
  const navigate = useNavigate();
  const headerRef = useScrollReveal();
  const benefitsRef = useScrollReveal();
  const [activeTab, setActiveTab] = useState<Tab>("creators");
  const steps = activeTab === "creators" ? creatorSteps : brandSteps;
  const benefits = activeTab === "creators" ? creatorBenefits : brandBenefits;

  return (
    <section id="how-it-works" className="section-pad relative">
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-px bg-gradient-to-r from-transparent via-platinum/20 to-transparent" />
      </div>

      <div className="container relative content-standard">
        <div ref={headerRef} className="scroll-reveal section-intro section-intro--center">
          <span className="section-intro-eyebrow block">How It Works</span>
          <h2 className="section-intro-title">Get started in 4 steps</h2>
          <p className="section-intro-copy">
            Whether you're creating or launching — it's simple, fast, and free.
          </p>
        </div>

        {/* One toggle for the whole section: the 4-step timeline and the
            benefit panel below both follow it. */}
        <div className="flex items-center justify-center gap-2 mb-16" role="group" aria-label="Show steps for">
          <button
            onClick={() => setActiveTab("creators")}
            aria-pressed={activeTab === "creators"}
            className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all duration-300 ${
              activeTab === "creators"
                ? "bg-primary text-primary-foreground"
                : "bg-secondary/50 text-muted-foreground hover:text-foreground hover:bg-secondary/80"
            }`}
          >
            For Creators
          </button>
          <button
            onClick={() => setActiveTab("brands")}
            aria-pressed={activeTab === "brands"}
            className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all duration-300 ${
              activeTab === "brands"
                ? "bg-primary text-primary-foreground"
                : "bg-secondary/50 text-muted-foreground hover:text-foreground hover:bg-secondary/80"
            }`}
          >
            For Brands
          </button>
        </div>

        {/* Timeline — one short fade per tab switch, steps themselves
            stay visible (no observer replay). */}
        <div className="relative" key={activeTab}>
          {/* Vertical line - desktop */}
          <div className="hidden md:block absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-px timeline-line" />
          {/* Vertical line - mobile */}
          <div className="md:hidden absolute left-5 top-0 bottom-0 w-px timeline-line" />

          <ol className="animate-fade-up space-y-8 md:space-y-12">
            {steps.map((step, i) => (
              <li key={step.title}>
                <TimelineStep step={step} index={i} />
              </li>
            ))}
          </ol>
        </div>

        {/* Benefit panel — what each side gets, under the same toggle. */}
        <div
          ref={benefitsRef}
          className="scroll-reveal mt-16 rounded-2xl border border-border/30 overflow-hidden bg-card/20 backdrop-blur-sm p-8 sm:p-10"
        >
          <h3 className="type-eyebrow mb-6 text-center">
            Why it works for {activeTab === "creators" ? "creators" : "brands"}
          </h3>
          <div className="space-y-5">
            {benefits.map((b) => (
              <div
                key={`${activeTab}-${b.title}`}
                className="group flex items-start gap-4 p-3 -mx-3 rounded-xl transition-all duration-300 hover:bg-platinum/5"
              >
                <div className="w-9 h-9 rounded-lg bg-platinum/10 flex items-center justify-center flex-shrink-0 transition-all duration-300 group-hover:bg-platinum/20">
                  <b.icon className="w-4 h-4 text-platinum" />
                </div>
                <div>
                  <p className="text-sm font-semibold mb-0.5">{b.title}</p>
                  <p className="text-xs text-muted-foreground">{b.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* CTA button */}
        <div className="text-center mt-14">
          <button
            onClick={() => navigate(activeTab === "creators" ? "/auth" : "/brand-application")}
            className="btn-primary w-full sm:w-auto"
          >
            {activeTab === "creators" ? "Start Clipping" : "Launch a Campaign"}
          </button>
        </div>
      </div>
    </section>
  );
};

export default HowItWorksSection;
