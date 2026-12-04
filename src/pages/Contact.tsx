import { Link } from "react-router-dom";
import { ArrowLeft, Mail, Clock, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import logo from "@/assets/logo.png";

const Contact = () => {
  return (
    <div className="min-h-screen bg-canvas bg-glow-faq text-foreground">
      <div className="content-narrow gutter-x section-pad mx-auto">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-ink-secondary hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </Link>

        <div className="flex items-center gap-3 mb-8">
          <img src={logo} alt="Amplify" className="w-8 h-8 rounded-md" />
          <h1 className="type-page-title font-display">Contact Us</h1>
        </div>

        <div className="space-y-6">
          {/* Launch CTA */}
          <div className="data-panel">
            <div className="data-panel-body space-y-3">
              <h2 className="type-section-title font-display">Want to launch a campaign?</h2>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Click below to fill out our onboarding form. Our team will review your application and get back to you within 24–48 hours.
              </p>
              <Link to="/brand-application">
                <Button className="bg-primary hover:bg-primary/90 text-primary-foreground font-medium mt-2">
                  Launch a Campaign
                </Button>
              </Link>
            </div>
          </div>

          {/* General Support */}
          <div className="data-panel">
            <div className="data-panel-body space-y-4">
              <h2 className="type-section-title font-display">General Support</h2>
              <div className="flex items-start gap-3">
                <Mail className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm text-foreground/90 font-medium">clippingamplify@gmail.com</p>
                  <p className="text-xs text-ink-muted mt-1">For general inquiries, support requests, and partnership opportunities.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm text-foreground/90 font-medium">24–48 hour response time</p>
                  <p className="text-xs text-ink-muted mt-1">We aim to respond to all inquiries within two business days.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Existing Clients */}
          <div className="data-panel">
            <div className="data-panel-body space-y-3">
              <h2 className="type-section-title font-display">Existing Clients</h2>
              <p className="text-sm text-ink-secondary leading-relaxed">
                If you're an existing client, please use the client portal for campaign reviews, content approvals, and performance tracking.
              </p>
              <Link to="/auth" className="inline-flex items-center gap-1.5 text-sm text-primary hover:text-primary/80 transition-colors font-medium">
                Open Client Portal <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Partnerships */}
          <div className="data-panel">
            <div className="data-panel-body space-y-3">
              <h2 className="type-section-title font-display">Partnerships</h2>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Interested in partnering with Amplify? Whether you're a creator network, agency, or platform — reach out and let's explore how we can work together.
              </p>
              <p className="text-sm text-foreground/90 font-medium">partnerships@amplifyclipping.com</p>
            </div>
          </div>
        </div>

        <nav className="mt-12 pt-6 border-t border-line-subtle flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Legal pages">
          <Link to="/terms" className="text-ink-secondary hover:text-foreground transition-colors">Terms of Service</Link>
          <Link to="/privacy" className="text-ink-secondary hover:text-foreground transition-colors">Privacy Policy</Link>
          <Link to="/auth" className="text-ink-secondary hover:text-foreground transition-colors">Sign in</Link>
        </nav>
      </div>
    </div>
  );
};

export default Contact;
