import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  /* Safelist (Stage 2): the Phase 1.4 component foundations + Phase 2
     background engine + Phase 3 signature classes are opt-in utilities
     defined in src/index.css for LATER stages to adopt — no page or
     component references them yet. Tailwind's JIT tree-shakes custom
     @layer classes that no scanned file mentions, so without this list
     the new system would silently vanish from the built CSS. Patterns
     are narrow (no core-utility prefix is matched) except where noted. */
  safelist: [
    /* Spacing / content scale */
    "section-pad", "section-pad-tight", "section-pad-roomy",
    "gutter-x",
    "content-narrow", "content-standard", "content-wide", "content-app",
    /* Type scale */
    "type-page-title", "type-section-title", "type-intro-title",
    "type-lead", "type-body", "type-caption", "type-micro", "type-label",
    /* Component foundations */
    "page-header", "page-header-title", "page-header-sub", "page-header-actions",
    "section-intro", "section-intro--center", "section-intro-eyebrow",
    "section-intro-title", "section-intro-copy",
    "metric", "metric-value", "metric-value--sm", "metric-value--lg",
    "metric-label", "metric-delta", "metric-delta--up", "metric-delta--down",
    "campaign-card", "campaign-card--featured", "campaign-card--compact", "campaign-card-body",
    "data-panel", "data-panel-header", "data-panel-title",
    "data-panel-body", "data-panel-body--flush",
    "table-shell", "tbl", "tbl-num",
    "status", "status-dot", "status-success", "status-warning",
    "status-error", "status-info", "status-neutral",
    "form-field", "form-label", "form-input", "form-hint", "form-error",
    "modal-panel", "modal-header", "modal-title", "modal-body", "modal-footer",
    "dropdown-menu", "dropdown-item",
    "nav-link", "nav-link--active", "nav-section-label",
    "empty-state", "empty-state-title", "empty-state-copy",
    "loading-state", "skeleton-block",
    "notify", "notify--success", "notify--warning", "notify--error", "notify--info",
    /* Surfaces + titanium borders */
    "surface-canvas", "surface-secondary", "surface-elevated", "surface-raised",
    "border-subtle", "border-standard", "border-highlight",
    "border-gradient", "border-glow-hover",
    /* Glass (floating surfaces only) */
    "glass-nav", "glass-dropdown", "glass-modal", "glass-status",
    /* Chrome flow (surface sheen) */
    "chrome-flow",
    /* Phase 9 motion system */
    "loading-line", "loading-line--determinate", "loading-mark",
    "mobile-drawer",
    "sidebar-nav-link", "sidebar-nav-link--active",
    "nav-underline",
    /* Modified v1 classes whose new behaviour must ship even though no
       component references them yet (hover-only slow chrome flow; glass
       frost reserved for floating surfaces). */
    "text-gradient-animated", "effect-chrome-flow", "effect-glass-frost",
    /* Background engine — patterns, all Stage 2-only names */
    { pattern: /^bg-glow-/ },
    "bg-metal-field", "bg-light-streak", "bg-grain", "bg-glow-layer",
    "animate-glow-drift",
  ],
  theme: {
    container: {
      center: true,
      padding: "1.5rem",
      screens: {
        "2xl": "1200px",
      },
    },
    extend: {
      fontFamily: {
        display: ["Anton", "Bebas Neue", "Arial Narrow", "sans-serif"],
        bebas: ["Bebas Neue", "Anton", "Arial Narrow", "sans-serif"],
        sans: ["Inter", "Manrope", "system-ui", "sans-serif"],
      },
      /* Type scale (Phase 1.2). Display sizes mirror .type-hero/.type-h2/
         .type-h3; the UI sizes are the shared scale for app pages. */
      fontSize: {
        "display-hero": ["clamp(3.5rem, 9vw, 7.5rem)", { lineHeight: "0.95", letterSpacing: "0.01em" }],
        "display-h2": ["clamp(2.25rem, 5vw, 4rem)", { lineHeight: "1", letterSpacing: "0.01em" }],
        "display-h3": ["clamp(1.75rem, 3.5vw, 2.5rem)", { lineHeight: "1.05", letterSpacing: "0.01em" }],
        lead: ["1.125rem", { lineHeight: "1.7" }],
        body: ["0.9375rem", { lineHeight: "1.65" }],
        caption: ["0.8125rem", { lineHeight: "1.5" }],
        micro: ["0.6875rem", { lineHeight: "1.4", letterSpacing: "0.08em" }],
      },
      /* Spacing scale (Phase 1.3, tightened Stage 5). `section` = the
         controlled section rhythm that replaces the blanket py-24
         sm:py-32; totals between adjacent section contents are
         96px mobile / 128px sm / 144px lg. */
      spacing: {
        section: "3rem",
        "section-sm": "4rem",
        "section-lg": "4.5rem",
        "section-roomy": "4.5rem",
        gutter: "1.5rem",
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        /* Semantic status — meaning-carrying states only, never decoration.
           Blue (--info) exists solely for the pre-existing "Posting" /
           info states. */
        success: "hsl(var(--success))",
        warning: "hsl(var(--warning))",
        info: "hsl(var(--info))",
        /* Blueprint surfaces — the canonical names (prefer these in new
           code; the v1 board names below stay as aliases). */
        canvas: "#08090A",
        elevated: "#111315",
        raised: "#17191C",
        ink: {
          DEFAULT: "#F1F2F3",
          secondary: "#A1A5AA",
          muted: "#70757B",
          disabled: "#4C5055",
        },
        metal: {
          white: "#E6E9EC",
          silver: "#BFC4C9",
          graphite: "#777E85",
        },
        /* Blueprint line tokens (raw rgba, per the blueprint). */
        line: {
          subtle: "rgba(255,255,255,0.07)",
          DEFAULT: "rgba(255,255,255,0.11)",
          highlight: "rgba(220,225,230,0.20)",
        },
        /* v1 board palette — repointed to the blueprint where they differ
           (see V2-BLUEPRINT-REPORT.md Stage 2 reconciliation table).
           Names are kept so the ~35 files using them need no edits. */
        obsidian: "#08090A", // was #070707 -> blueprint canvas
        matte: "#111315", // was #121212 -> blueprint elevated
        gunmetal: "#17191C", // was #1E1E1E -> blueprint raised
        charcoal: "#1D1F22", // was #2A2A2A -> one step above raised
        steel: "#33363A", // was #3F4246 -> highlight-border solid equivalent
        titanium: "#777E85", // was #6B7075 -> blueprint graphite
        silver: "#BFC4C9", // was #9C9CA8 -> blueprint silver
        platinum: "#C7CCD1", // retained: intermediate step in the blueprint ramp
        "warm-silver": "#E6E9EC", // was #E0E0D8 (warm tint) -> blueprint titanium white
        "off-white": "#F1F2F3", // was #F4F4F4 -> blueprint primary type
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0", opacity: "0" },
          to: { height: "var(--radix-accordion-content-height)", opacity: "1" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)", opacity: "1" },
          to: { height: "0", opacity: "0" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(20px) translateZ(0)" },
          "100%": { opacity: "1", transform: "translateY(0) translateZ(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0", transform: "translateZ(0)" },
          "100%": { opacity: "1", transform: "translateZ(0)" },
        },
        /* Ported from the fix config: used by ported pages for the
           decorative glow behind page headers (ClientDashboard,
           Dashboard, Profile, Auth). */
        "pulse-glow": {
          "0%, 100%": { opacity: "0.4", transform: "scale(1)" },
          "50%": { opacity: "0.7", transform: "scale(1.02)" },
        },
        "count-up": {
          "0%": { opacity: "0", transform: "translateY(10px) translateZ(0)" },
          "100%": { opacity: "1", transform: "translateY(0) translateZ(0)" },
        },
        "slide-up": {
          "0%": { opacity: "0", transform: "translateY(30px) translateZ(0)" },
          "100%": { opacity: "1", transform: "translateY(0) translateZ(0)" },
        },
        /* Ported from the fix config (no current usage in src — kept for
           parity so a ported page can use it without a config change). */
        "word-fade": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "15%": { opacity: "1", transform: "translateY(0)" },
          "85%": { opacity: "1", transform: "translateY(0)" },
          "100%": { opacity: "0", transform: "translateY(-8px)" },
        },
        /* Slow drift for selected lighting layers only (Phase 2). */
        "glow-drift": {
          "0%": { opacity: "0.55", transform: "translate3d(0, 0, 0)" },
          "100%": { opacity: "1", transform: "translate3d(0, -12px, 0)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.25s cubic-bezier(0.32, 0.72, 0, 1)",
        "accordion-up": "accordion-up 0.25s cubic-bezier(0.32, 0.72, 0, 1)",
        "fade-up": "fade-up 0.5s cubic-bezier(0.22, 1, 0.36, 1) forwards",
        "fade-in": "fade-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) forwards",
        "pulse-glow": "pulse-glow 4s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "count-up": "count-up 0.6s cubic-bezier(0.22, 1, 0.36, 1) forwards",
        "slide-up": "slide-up 0.5s cubic-bezier(0.22, 1, 0.36, 1) forwards",
        "word-fade": "word-fade 3s ease infinite",
        "glow-drift": "glow-drift 16s ease-in-out infinite alternate",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
