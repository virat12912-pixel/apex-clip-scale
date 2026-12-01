// F-02: build-time guard — the published site must never ship silently
// backend-less again. Run as `prebuild` (fails the build when the Supabase
// env vars are missing) and from CI, which also verifies the check fails
// with the vars unset. The placeholder client in
// src/integrations/supabase/client.ts exists so a misconfigured build still
// renders; this check exists so it never *ships* that way unnoticed.
// Lovable's build environment must set VITE_SUPABASE_URL and
// VITE_SUPABASE_PUBLISHABLE_KEY (see README "Deploying the frontend").
const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"].filter(
  (k) => !process.env[k],
);
if (missing.length > 0) {
  console.error(
    `\n[supabase-env] MISSING required env var(s): ${missing.join(", ")}\n` +
      "The app cannot talk to Supabase without them. Set them in the build\n" +
      "environment (Lovable: project settings) and rebuild. Refusing to\n" +
      "produce a build that renders with sign-in and all data calls disabled.\n",
  );
  process.exit(1);
}
console.log("[supabase-env] VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY present.");
