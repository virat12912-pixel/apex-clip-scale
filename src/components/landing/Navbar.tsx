import { Menu, X } from "lucide-react";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import logo from "@/assets/logo.png";

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Escape closes the mobile drawer.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  const links = [
    { label: "Campaigns", href: "/campaigns" },
    { label: "How It Works", href: "#how-it-works" },
    { label: "How We Verify", href: "#how-we-verify" },
    { label: "For Creators", href: "/auth" },
    { label: "For Brands", href: "/brand-application" },
    { label: "FAQ", href: "#faq" },
  ];

  return (
    <nav
      className={`glass-nav fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        scrolled ? "border-b border-line" : ""
      }`}
      aria-label="Main navigation"
    >
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-platinum/40 to-transparent" />
      <div className="container flex items-center justify-between h-16 px-4">
        <a href="/" className="flex items-center gap-2.5 group">
          <img src={logo} alt="Amplify" className="w-9 h-9 rounded-lg transition-transform group-hover:scale-105" />
          <span className="font-display font-bold text-xl">Amplify</span>
        </a>

        <div className="hidden lg:flex items-center gap-6 lg:gap-8">
          {links.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className="nav-underline text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              {item.label}
            </a>
          ))}
        </div>

        <div className="hidden lg:flex items-center gap-2">
          <button
            onClick={() => navigate("/auth")}
            className="text-sm font-medium text-muted-foreground hover:text-foreground px-3 py-2.5"
          >
            Sign in
          </button>
          {/* Featured action: the only chrome-flow surface in the nav. */}
          <button onClick={() => navigate("/auth")} className="btn-primary chrome-flow">
            Get Started
          </button>
        </div>

        <button
          className="lg:hidden flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
          onClick={() => setIsOpen(!isOpen)}
          aria-label={isOpen ? "Close menu" : "Open menu"}
          aria-expanded={isOpen}
          aria-controls="mobile-menu"
        >
          {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile drawer — always mounted, .mobile-drawer collapses it to
          zero height + invisible when closed (so closed links are
          never tabbable) and animates open/close on one timing. */}
      <div
        id="mobile-menu"
        className="mobile-drawer glass-nav lg:hidden border-t border-line-subtle"
        data-open={isOpen}
        aria-hidden={!isOpen}
      >
        <div className="container px-4 py-4 space-y-3">
          {links.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className="block text-sm text-muted-foreground hover:text-foreground transition-colors py-1"
              onClick={() => setIsOpen(false)}
            >
              {item.label}
            </a>
          ))}
          <div className="pt-3 border-t border-border/20 space-y-2">
            <button
              onClick={() => navigate("/auth")}
              className="btn-secondary w-full"
            >
              Sign in
            </button>
            <button onClick={() => navigate("/auth")} className="btn-primary chrome-flow w-full">
              Get Started
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
