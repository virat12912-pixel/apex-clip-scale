import * as React from "react";

const MOBILE_BREAKPOINT = 768;

export function useIsMobile() {
  // MOBILE ROOT CAUSE: the state used to start as `undefined` (so the
  // hook returned false) and was only corrected in an effect AFTER the
  // first paint. On a phone that first paint rendered the sidebar
  // DOCKED — 16rem of nav squeezing the content into the remaining
  // width — and a frame later it snapped to the overlay sheet: the
  // whole page jumped and reflowed on every mobile load (and stayed
  // docked whenever the effect had not run yet). Read the width
  // synchronously on first render so the first paint already uses the
  // right sidebar mode; the effect still keeps it in sync on resize.
  const [isMobile, setIsMobile] = React.useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < MOBILE_BREAKPOINT : false,
  );

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    mql.addEventListener("change", onChange);
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return isMobile;
}
