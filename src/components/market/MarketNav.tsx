import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { scrollToLenis } from "@/lib/motion";

/** Slim market top bar. No marketing nav — Market, How pay works, Sign in. */
export function MarketNav() {
  const { user, profile } = useAuth();
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2" aria-label="Amplify — live market">
          <span className="inline-block h-3 w-3 bg-primary" aria-hidden />
          <span className="font-display text-[22px] font-semibold uppercase leading-none tracking-[0.08em] text-foreground">
            Amplify
          </span>
          <span className="mt-0.5 hidden font-mono text-[10px] uppercase tracking-[0.22em] text-primary sm:inline">
            Live market
          </span>
        </Link>

        <nav className="hidden items-center gap-7 md:flex" aria-label="Primary">
          <button
            onClick={() => scrollToLenis("#market")}
            className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground"
          >
            Market
          </button>
          <button
            onClick={() => scrollToLenis("#how-pay-works")}
            className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground"
          >
            How pay works
          </button>
          <Link
            to="/launch"
            className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground"
          >
            Launch a campaign
          </Link>
        </nav>

        <div className="flex items-center gap-2.5">
          {user ? (
            <>
              <Link
                to="/dashboard"
                className="hidden font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground sm:inline"
              >
                Dashboard
              </Link>
              <Link
                to="/profile"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-primary font-display text-sm font-semibold text-primary-foreground"
                aria-label="Your profile"
              >
                {profile?.full_name?.charAt(0) || user.email?.charAt(0) || "U"}
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/auth"
                className="hidden font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground sm:inline"
              >
                Sign in
              </Link>
              <Link
                to="/auth"
                className="whitespace-nowrap rounded-sm bg-primary px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.98] sm:px-3.5 sm:text-[11px]"
              >
                Start clipping
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
