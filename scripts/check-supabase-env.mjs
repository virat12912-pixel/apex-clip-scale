// F-02: build-time guard — the published site must never ship silently
// backend-less again. Run as `prebuild`.
// DEFAULT (Lovable builds): a missing var prints a loud warning and the
// build continues — the placeholder client in
// src/integrations/supabase/client.ts renders, and failing the build here
// blocked ALL publishing when the production build env lacked the vars.
// STRICT (CI only): set CHECK_SUPABASE_ENV_STRICT=1 and a missing var
// fails the build, so a misconfigured build never ships unnoticed.
// Lovable's build environment must set VITE_SUPABASE_URL and
// VITE_SUPABASE_PUBLISHABLE_KEY (see README "Deploying the frontend").
const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"].filter(
  (k) => !process.env[k],
);
if (missing.length > 0) {
  console.error(
    `\n[supabase-env] WARNING: missing env var(s): ${missing.join(", ")}\n` +
      "The app cannot talk to Supabase without them. Set them in the build\n" +
      "environment (Lovable: project settings) and rebuild. Continuing with\n" +
      "the placeholder client: sign-in and all data calls will be disabled\n" +
      "in this build.\n",
  );
  if (process.env.CHECK_SUPABASE_ENV_STRICT === "1") {
    process.exit(1);
  }
} else {
  console.log("[supabase-env] VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY present.");
}
