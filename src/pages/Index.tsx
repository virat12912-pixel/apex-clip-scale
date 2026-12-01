import Navbar from "@/components/landing/Navbar";
import HeroSection from "@/components/landing/HeroSection";
import { StatsStrip } from "@/components/landing/StatsStrip";
import CampaignsPreviewSection from "@/components/landing/CampaignsPreviewSection";
import { TrustPipeline } from "@/components/landing/TrustPipeline";
import DashboardPreviewSection from "@/components/landing/DashboardPreviewSection";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import WhoItsForSection from "@/components/landing/WhoItsForSection";
import TestimonialsSection from "@/components/landing/TestimonialsSection";
import FAQSection from "@/components/landing/FAQSection";
import FinalCTASection from "@/components/landing/FinalCTASection";
import Footer from "@/components/landing/Footer";

const Index = () => {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-16">
        <HeroSection />
        <StatsStrip />
        <CampaignsPreviewSection />
        <TrustPipeline />
        <DashboardPreviewSection />
        <HowItWorksSection />
        <WhoItsForSection />
        <TestimonialsSection />
        <FAQSection />
        <FinalCTASection />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
