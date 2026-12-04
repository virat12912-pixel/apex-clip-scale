import { Component, type ErrorInfo, type ReactNode } from "react";
import { logError } from "@/lib/errorMapping";
import { Button } from "@/components/ui/button";

/**
 * Global error boundary (A-OBS-03). A render crash anywhere below it
 * used to blank the whole app with nothing recorded. Now the crash is
 * reported to the backend via logError (frontend_errors table) and the
 * user gets a recovery screen instead of a black page.
 */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logError("ErrorBoundary", error);
    if (import.meta.env.DEV) {
      console.error("ErrorBoundary caught:", error, info.componentStack);
    }
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-4">
          <h1 className="text-2xl font-display font-bold">Something went wrong</h1>
          <p className="text-muted-foreground">
            The page hit an unexpected error. It has been reported — try
            reloading, and if it keeps happening, let us know what you
            were doing.
          </p>
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
        </div>
      </div>
    );
  }
}
