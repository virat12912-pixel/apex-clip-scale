/**
 * Wordmark — the Amplify mark for the v3 monochrome system.
 * A white-gradient square with a black "A", plus "Amplify" in the
 * display face. The old purple diamond logo.png is not used in the
 * new chrome; the mark is pure black and white.
 */
import { Link } from "react-router-dom";

export function Wordmark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "h-11 w-11 text-2xl" : size === "sm" ? "h-7 w-7 text-sm" : "h-9 w-9 text-lg";
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-xl";
  return (
    <span className="flex items-center gap-2.5">
      <span
        className={`flex ${box} items-center justify-center rounded-lg font-display font-bold text-black`}
        style={{ background: "linear-gradient(180deg, #ffffff 0%, rgba(255,255,255,0.55) 100%)" }}
        aria-hidden="true"
      >
        A
      </span>
      <span className={`font-display font-bold tracking-tight text-white ${text}`}>Amplify</span>
    </span>
  );
}

export function Mark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "h-11 w-11 text-2xl" : size === "sm" ? "h-7 w-7 text-sm" : "h-9 w-9 text-lg";
  return (
    <span
      className={`flex ${box} shrink-0 items-center justify-center rounded-lg font-display font-bold text-black`}
      style={{ background: "linear-gradient(180deg, #ffffff 0%, rgba(255,255,255,0.55) 100%)" }}
      aria-hidden="true"
    >
      A
    </span>
  );
}

export function WordmarkLink({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <Link to="/" aria-label="Amplify home" className="shrink-0">
      <Wordmark size={size} />
    </Link>
  );
}
