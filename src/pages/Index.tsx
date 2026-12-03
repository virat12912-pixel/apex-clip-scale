import { useEffect } from "react";
import Navbar from "@/components/landing/Navbar";
import HeroSection from "@/components/landing/HeroSection";
import CampaignsPreviewSection from "@/components/landing/CampaignsPreviewSection";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import WhoItsForSection from "@/components/landing/WhoItsForSection";
import DashboardPreviewSection from "@/components/landing/DashboardPreviewSection";
import MetricsSection from "@/components/landing/MetricsSection";
import TestimonialsSection from "@/components/landing/TestimonialsSection";
import LaunchCampaignSection from "@/components/landing/LaunchCampaignSection";
import FAQSection from "@/components/landing/FAQSection";
import FinalCTASection from "@/components/landing/FinalCTASection";
import Footer from "@/components/landing/Footer";

const Index = () => {
  // B-LOW-04: after logout the landing page landed with the scroll
  // position retained from the app (the hero heading sat scrolled under
  // the fixed navbar, clipped at the top). The landing page always
  // starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-16">
        <HeroSection />
        {/* U-MED-05: CampaignsPreviewSection carries id="campaigns" —
            the footer's #campaigns anchor target. MetricsSection and
            LaunchCampaignSection were unrendered dead components. */}
        <CampaignsPreviewSection />
        <HowItWorksSection />
        <WhoItsForSection />
        <DashboardPreviewSection />
        <MetricsSection />
        <TestimonialsSection />
        <LaunchCampaignSection />
        <FAQSection />
        <FinalCTASection />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
