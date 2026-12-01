/**
 * Navbar — v3. Black glass bar, hairline white border, white
 * gradient hairline on top. No floating pill, no glow, no purple.
 */
import { Menu, X } from "lucide-react";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { WordmarkLink } from "@/components/Wordmark";

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { label: "Discover", href: "/#feed" },
    { label: "How it works", href: "/#how-it-works" },
    { label: "How we verify", href: "/#how-we-verify" },
    { label: "For brands", href: "/brand-application" },
    { label: "FAQ", href: "/#faq" },
  ];

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 border-b border-white/10 backdrop-blur-xl transition-all duration-300 ${
        scrolled ? "bg-black/90" : "bg-black/70"
      }`}
    >
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <WordmarkLink />

        <div className="hidden items-center gap-8 md:flex">
          {links.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className="text-sm text-white/60 transition-colors hover:text-white"
            >
              {item.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <button
            onClick={() => navigate("/auth")}
            className="px-4 py-2 text-sm font-medium text-white/70 transition-colors hover:text-white"
          >
            Sign in
          </button>
          <button
            onClick={() => navigate("/auth")}
            className="rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black transition-all duration-200 hover:bg-white/85"
          >
            Start clipping
          </button>
        </div>

        <button
          className="p-2 text-white/70 hover:text-white md:hidden"
          onClick={() => setIsOpen(!isOpen)}
          aria-label={isOpen ? "Close menu" : "Open menu"}
        >
          {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {isOpen && (
        <div className="border-t border-white/10 bg-black/95 backdrop-blur-xl md:hidden">
          <div className="space-y-3 px-4 py-4">
            {links.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="block py-1 text-sm text-white/70 hover:text-white"
                onClick={() => setIsOpen(false)}
              >
                {item.label}
              </a>
            ))}
            <div className="border-t border-white/10 pt-3">
              <button
                onClick={() => navigate("/auth")}
                className="w-full rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black"
              >
                Start clipping
              </button>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
};

export default Navbar;
