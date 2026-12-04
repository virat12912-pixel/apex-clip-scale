import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

// U-LOW-06: this page used to console.error on every 404 (log noise).
// A 404 is a normal navigation outcome, not an application error.
const NotFound = () => {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas bg-glow-cta relative overflow-hidden">
      <div className="text-center relative z-10 page-enter px-4 max-w-lg">
        <p className="type-eyebrow mb-4">Lost in the feed</p>
        <h1 className="type-hero text-gradient mb-4">404</h1>
        <p className="mb-2 text-2xl font-display font-bold">Page not found</p>
        <p className="mb-8 text-ink-secondary">The page you're looking for doesn't exist or has been moved.</p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Button asChild className="bg-gradient-primary hover:opacity-90 rounded-xl font-display font-bold btn-shimmer glow-primary-sm w-full sm:w-auto">
            <Link to="/">Return Home</Link>
          </Button>
          <Button asChild variant="outline" className="rounded-xl border-line bg-elevated hover:bg-raised w-full sm:w-auto">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
        <p className="mt-8 text-sm text-ink-muted">
          Looking for something else?{" "}
          <Link to="/campaigns" className="text-primary hover:underline font-medium">Browse campaigns</Link>
          {" · "}
          <Link to="/contact" className="text-primary hover:underline font-medium">Contact us</Link>
        </p>
      </div>
    </div>
  );
};

export default NotFound;
