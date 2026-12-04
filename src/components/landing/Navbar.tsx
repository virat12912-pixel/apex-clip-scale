import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import logo from "@/assets/logo.png";

const navigation = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Campaigns", href: "#campaigns" },
  { label: "For clippers", href: "#for-clippers" },
  { label: "For brands", href: "#for-brands" },
  { label: "FAQ", href: "#faq" },
];

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isOpen) {
        setIsOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  return (
    <>
      <a
        href="#main-content"
        className="fixed left-4 top-3 z-[60] -translate-y-24 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform focus-visible:translate-y-0"
      >
        Skip to content
      </a>
      <nav aria-label="Main navigation" className="fixed inset-x-0 top-0 z-50 border-b border-border bg-background">
        <div className="landing-container flex h-[68px] items-center justify-between gap-4">
          <Link to="/" aria-label="Amplify home" className="flex shrink-0 items-center gap-2.5">
            <img src={logo} alt="" className="h-8 w-8" />
            <span className="font-display text-[22px] tracking-tight text-foreground">Amplify</span>
          </Link>

          <div className="hidden items-center gap-6 lg:flex">
            {navigation.map((item) => (
              <a key={item.href} href={item.href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                {item.label}
              </a>
            ))}
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            <Link to="/auth" className="landing-button landing-button-secondary hidden md:inline-flex">
              Sign in
            </Link>
            <Link to="/auth" className="landing-button landing-button-primary">
              Get started
            </Link>
          </div>

          <button
            ref={menuButtonRef}
            type="button"
            aria-label={isOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={isOpen}
            aria-controls="mobile-navigation"
            onClick={() => setIsOpen((open) => !open)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-secondary lg:hidden"
          >
            {isOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>

        {isOpen && (
          <div id="mobile-navigation" className="border-t border-border bg-background lg:hidden">
            <div className="landing-container flex flex-col py-3">
              {navigation.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setIsOpen(false)}
                  className="flex min-h-12 items-center border-b border-border/60 text-[15px] font-medium text-foreground"
                >
                  {item.label}
                </a>
              ))}
              <div className="grid grid-cols-2 gap-3 py-4">
                <Link to="/auth" onClick={() => setIsOpen(false)} className="landing-button landing-button-secondary">
                  Sign in
                </Link>
                <Link to="/auth" onClick={() => setIsOpen(false)} className="landing-button landing-button-primary">
                  Get started
                </Link>
              </div>
            </div>
          </div>
        )}
      </nav>
    </>
  );
};

export default Navbar;
