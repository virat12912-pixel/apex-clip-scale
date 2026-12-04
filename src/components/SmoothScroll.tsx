/**
 * SmoothScroll — Lenis smooth scrolling for the whole app.
 * Mounted once in App.tsx. Skipped entirely when the user prefers
 * reduced motion, so the page behaves like a normal page for them.
 *
 * Phase 9 additions (navigation):
 * - In-page anchor links (`#campaigns`, `#faq`, …) are routed through
 *   Lenis instead of a native jump fighting the lerped scroll
 *   (audit P2-14). The landing target stops 64px below the fixed
 *   navbar instead of under it.
 * - Route changes start at the top, instantly — a page transition
 *   should never feel like a scroll. Hash-only changes are excluded
 *   so anchor navigation is untouched.
 * - Landing with a hash in the URL (e.g. /#faq) lands below the
 *   navbar on first paint.
 * Nothing here hides content: Lenis only moves scroll position.
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import Lenis from "lenis";

/** Fixed navbar / app header height — anchor targets stop this far down. */
const NAV_OFFSET = 64;

export function SmoothScroll() {
  const lenisRef = useRef<Lenis | null>(null);
  const { pathname } = useLocation();
  const firstPathname = useRef(true);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    let raf = 0;
    const loop = (time: number) => {
      lenis.raf(time);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement).closest?.('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.length < 2) return;
      let target: Element | null = null;
      try {
        target = document.querySelector(href);
      } catch {
        return;
      }
      if (!target) return;
      e.preventDefault();
      lenis.scrollTo(target as HTMLElement, { offset: -NAV_OFFSET, duration: 1.0 });
    };
    document.addEventListener("click", onClick);

    if (window.location.hash) {
      let target: Element | null = null;
      try {
        target = document.querySelector(window.location.hash);
      } catch {
        target = null;
      }
      if (target) {
        lenis.scrollTo(target as HTMLElement, { offset: -NAV_OFFSET, immediate: true });
      }
    }

    return () => {
      document.removeEventListener("click", onClick);
      cancelAnimationFrame(raf);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  useEffect(() => {
    // Skip the first run: on mount the hash handling above owns the
    // scroll position, and a fresh load must not be yanked to the top.
    if (firstPathname.current) {
      firstPathname.current = false;
      return;
    }
    if (lenisRef.current) lenisRef.current.scrollTo(0, { immediate: true });
    else window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}
