import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Motion system for the v4 live market (Agent Wave entrance discipline +
 * Lenis smooth scroll + GSAP scroll reveals).
 *
 * Fail-safe rule (from the reference): resting opacity is 1. GSAP sets the
 * hidden state itself at runtime, so if GSAP/Lenis fail to load the page
 * is never blank.
 */
let lenisInstance: Lenis | null = null;

export function useMarketMotion(enabled = true) {
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (!enabled || prefersReducedMotion()) return;

    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
    });
    lenisRef.current = lenis;
    lenisInstance = lenis;

    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenisRef.current = null;
      if (lenisInstance === lenis) lenisInstance = null;
    };
  }, [enabled]);

  return lenisRef;
}

export function scrollToLenis(target: string | number) {
  if (lenisInstance) lenisInstance.scrollTo(target as never);
  else if (typeof target === "string") {
    document.querySelector(target)?.scrollIntoView({ behavior: "smooth" });
  } else {
    window.scrollTo({ top: target, behavior: "smooth" });
  }
}

/**
 * Staggered entrance for a container's direct children, Agent Wave style:
 * blur-rise, cubic-bezier(0.16, 1, 0.3, 1), 1.05s, staggered delays.
 * Runs once on mount. No-op under reduced motion.
 */
export function useEntrance(
  ref: React.RefObject<HTMLElement | null>,
  deps: unknown[] = [],
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      const items = gsap.utils.toArray<HTMLElement>("[data-enter]");
      if (!items.length) return;
      gsap.fromTo(
        items,
        { opacity: 0, y: 22, filter: "blur(6px)" },
        {
          opacity: 1,
          y: 0,
          filter: "blur(0px)",
          duration: 1.05,
          ease: "cubic-bezier(0.16, 1, 0.3, 1)",
          stagger: 0.08,
          clearProps: "filter,transform",
          overwrite: "auto",
        },
      );
    }, el);
    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Scroll-triggered staggered reveal for `[data-reveal]` elements inside
 * the referenced container. Each element rises once when it enters the
 * viewport (80% line). Content stays visible if GSAP is absent — the
 * hidden state is set by GSAP, never by CSS.
 */
export function useScrollReveal(
  ref: React.RefObject<HTMLElement | null>,
  deps: unknown[] = [],
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((item) => {
        gsap.fromTo(
          item,
          { opacity: 0, y: 28 },
          {
            opacity: 1,
            y: 0,
            duration: 0.9,
            ease: "cubic-bezier(0.16, 1, 0.3, 1)",
            clearProps: "transform",
            scrollTrigger: {
              trigger: item,
              start: "top 88%",
              once: true,
            },
          },
        );
      });
    }, el);
    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Animated height for in-place expansion (market row open/close).
 * Measures scrollHeight and tweens; collapses back to 0. Returns a
 * function to run on toggle.
 */
export function animateHeight(
  el: HTMLElement | null,
  open: boolean,
  done?: () => void,
) {
  if (!el) return;
  if (prefersReducedMotion()) {
    el.style.height = open ? "auto" : "0px";
    done?.();
    return;
  }
  gsap.killTweensOf(el);
  if (open) {
    el.style.display = "block";
    gsap.fromTo(
      el,
      { height: 0, opacity: 0 },
      {
        height: el.scrollHeight,
        opacity: 1,
        duration: 0.55,
        ease: "cubic-bezier(0.16, 1, 0.3, 1)",
        onComplete: () => {
          el.style.height = "auto";
          done?.();
        },
      },
    );
  } else {
    gsap.to(el, {
      height: 0,
      opacity: 0,
      duration: 0.4,
      ease: "cubic-bezier(0.16, 1, 0.3, 1)",
      onComplete: () => {
        el.style.display = "none";
        done?.();
      },
    });
  }
}

/**
 * Count-up tween for a numeric element. `format` renders the value.
 * Used for rates, totals and KPI figures.
 */
export function tweenNumber(
  el: HTMLElement,
  to: number,
  format: (n: number) => string,
  duration = 1.2,
) {
  if (prefersReducedMotion()) {
    el.textContent = format(to);
    return;
  }
  const state = { v: 0 };
  gsap.to(state, {
    v: to,
    duration,
    ease: "power3.out",
    onUpdate: () => {
      el.textContent = format(state.v);
    },
  });
}
