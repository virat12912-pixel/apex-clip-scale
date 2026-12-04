/**
 * Amplify loading system (Phase 9) — one consistent loading language.
 *
 * - LoadingMark: small rotating geometric mark (diamond, transform-only).
 * - LoadingLine: thin metallic progress line. Indeterminate by default
 *   (a metal segment sweeps the track). Pass a real 0–100 value for a
 *   determinate bar — only ever from actual progress, never invented.
 * - LoadingState: the full centred state — mark + controlled text +
 *   optional line. The text names what is loading; it never bounces,
 *   cycles, or pretends to count up.
 *
 * Skeletons (ui/skeleton, ui/skeleton-card) stay the surface for
 * content-shaped loading; these pieces are the motion + text layer
 * that sits with them.
 */
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export function LoadingMark({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("loading-mark", className)} />;
}

export function LoadingLine({
  value,
  className,
}: {
  /** Real 0–100 progress. Omit for the indeterminate sweep. */
  value?: number;
  className?: string;
}) {
  if (value !== undefined) {
    const clamped = Math.max(0, Math.min(100, value));
    return (
      <div
        role="progressbar"
        aria-valuenow={Math.round(clamped)}
        aria-valuemin={0}
        aria-valuemax={100}
        className={cn("loading-line loading-line--determinate", className)}
        style={{ "--loading-progress": `${clamped}%` } as CSSProperties}
      />
    );
  }
  return (
    <div
      role="progressbar"
      aria-label="Loading"
      className={cn("loading-line", className)}
    />
  );
}

export function LoadingState({
  label,
  withLine = false,
  className,
}: {
  /** What is loading, in plain words ("Checking your session…"). */
  label: string;
  /** Show the thin metallic progress line under the text. */
  withLine?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn("loading-state flex-col gap-3 text-center", className)}
    >
      <LoadingMark />
      <span>{label}</span>
      {withLine && <LoadingLine className="w-40" />}
    </div>
  );
}
