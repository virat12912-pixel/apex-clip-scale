// Scoped CORS (audit B-23). Replaces the `Access-Control-Allow-Origin: *`
// every edge function used to send. The app is only ever called from:
//  * production: https://amplifyclipping.lovable.app
//  * Lovable preview deployments: https://*.lovable.app
//  * local dev: http://localhost:5173 / :3000 (and 127.0.0.1)
// Any other Origin gets no Access-Control-Allow-Origin header, so a
// malicious page cannot make credentialed cross-origin calls to a
// function that trusts a bearer (B-12 defence in depth). Requests with
// no Origin at all (curl, server-to-server, the cron) are unaffected —
// they never needed the header. Keep this list in sync with the
// published Lovable URL; a custom domain needs adding here first.
// Pure TS (no Deno imports) so the allow-list is unit-testable.
export const ALLOWED_ORIGINS: readonly string[] = [
  "https://amplifyclipping.lovable.app",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:3000",
];

/** Suffixes whose https subdomains are allowed (Lovable previews). */
export const ALLOWED_ORIGIN_SUFFIXES: readonly string[] = [".lovable.app"];

export const CORS_ALLOW_HEADERS =
  "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version";

export function isAllowedOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  if ((ALLOWED_ORIGINS as readonly string[]).includes(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:") return false;
    return ALLOWED_ORIGIN_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
  } catch {
    return false;
  }
}

/** CORS headers for a given Origin (null/absent = no Allow-Origin). */
export function corsHeadersForOrigin(origin: string | null | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": CORS_ALLOW_HEADERS,
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin as string;
  return headers;
}

/** CORS headers for an incoming request: reflect its Origin iff allowed. */
export function corsHeadersForRequest(req: Request): Record<string, string> {
  return corsHeadersForOrigin(req.headers.get("Origin"));
}
