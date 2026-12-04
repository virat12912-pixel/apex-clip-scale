import { Link } from "react-router-dom";
import logo from "@/assets/logo.png";

const platformLinks = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Campaigns", href: "#campaigns" },
  { label: "Product preview", href: "#product" },
  { label: "Sign in", to: "/auth" },
];

const supportLinks = [
  { label: "Contact", to: "/contact" },
  { label: "Terms of Service", to: "/terms" },
  { label: "Privacy Policy", to: "/privacy" },
  { label: "FAQ", href: "#faq" },
];

const Footer = () => {
  return (
    <footer className="border-t border-border bg-background">
      <div className="landing-container grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[1.6fr_0.7fr_0.7fr] lg:py-14">
        <div>
          <Link to="/" aria-label="Amplify home" className="inline-flex items-center gap-2.5">
            <img src={logo} alt="" className="h-8 w-8" />
            <span className="font-display text-xl text-foreground">Amplify</span>
          </Link>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Performance-based short-form distribution connecting brands with clippers and creators.
          </p>
          <a href="mailto:clippingamplify@gmail.com" className="mt-5 inline-block text-sm font-medium text-foreground underline-offset-4 hover:underline">
            clippingamplify@gmail.com
          </a>
          <div className="mt-5 flex items-center gap-4">
            <a href="https://instagram.com/amplifyclipping" target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
              Instagram <span className="sr-only">(opens in a new tab)</span>
            </a>
            <a href="https://x.com/amplifyclipping" target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
              X / Twitter <span className="sr-only">(opens in a new tab)</span>
            </a>
          </div>
        </div>

        <nav aria-label="Footer platform links">
          <h2 className="font-sans text-xs font-semibold uppercase tracking-[0.16em] text-foreground">Platform</h2>
          <ul className="mt-5 space-y-3">
            {platformLinks.map((link) => (
              <li key={link.label}>
                {link.to ? (
                  <Link to={link.to} className="text-sm text-muted-foreground transition-colors hover:text-foreground">{link.label}</Link>
                ) : (
                  <a href={link.href} className="text-sm text-muted-foreground transition-colors hover:text-foreground">{link.label}</a>
                )}
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Footer support and legal links">
          <h2 className="font-sans text-xs font-semibold uppercase tracking-[0.16em] text-foreground">Support & legal</h2>
          <ul className="mt-5 space-y-3">
            {supportLinks.map((link) => (
              <li key={link.label}>
                {link.to ? (
                  <Link to={link.to} className="text-sm text-muted-foreground transition-colors hover:text-foreground">{link.label}</Link>
                ) : (
                  <a href={link.href} className="text-sm text-muted-foreground transition-colors hover:text-foreground">{link.label}</a>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-border">
        <div className="landing-container flex flex-col gap-2 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Amplify. All rights reserved.</p>
          <p>Campaign terms, eligibility and payout status apply.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
