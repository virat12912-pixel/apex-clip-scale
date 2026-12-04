// report-frontend-error — frontend error reporting (A-OBS-03).
//
// Browser errors used to go nowhere (logError was console.error
// only), so production failures were found by humans, not by the
// system. src/lib/errorMapping.ts logError now POSTs here; the error
// is stored in frontend_errors (admin-visible in the DB, RLS
// admin-SELECT only) with route + stack + user context.
//
// Public by design, like a Sentry DSN: no auth is required, so an
// error on the login page (no session yet) still gets reported. The
// body is strictly validated and length-capped, and the insert runs
// with the service-role client — PostgREST has NO insert policy on
// frontend_errors, so a browser caller cannot write rows directly.
//
// verify_jwt = false in config.toml (public endpoint).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, jsonResponse } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";

const log = createLogger("report-frontend-error");

const MAX_MESSAGE = 2000;
const MAX_STACK = 8000;
const MAX_URL = 500;
const MAX_CONTEXT = 200;

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400, corsHeaders);
  }
  const b = body as Record<string, unknown>;
  if (typeof b?.message !== "string" || b.message.trim().length === 0) {
    return jsonResponse({ error: "message is required" }, 400, corsHeaders);
  }

  // Best-effort user attribution: if the caller sent a session, attach
  // the user id; an unauthenticated report is still stored (user_id null).
  let userId: string | null = null;
  try {
    const auth = await authenticateRequest(req);
    userId = auth?.user.id ?? null;
  } catch {
    userId = null;
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await supabase.from("frontend_errors").insert({
    message: (b.message as string).slice(0, MAX_MESSAGE),
    context: typeof b.context === "string" ? b.context.slice(0, MAX_CONTEXT) : null,
    stack: typeof b.stack === "string" ? b.stack.slice(0, MAX_STACK) : null,
    url: typeof b.url === "string" ? b.url.slice(0, MAX_URL) : null,
    user_agent: req.headers.get("user-agent")?.slice(0, 500) ?? null,
    user_id: userId,
  });
  if (error) {
    log.error("frontend_errors insert failed", { detail: error.message });
    return jsonResponse({ error: "Could not record error" }, 500, corsHeaders);
  }
  return jsonResponse({ success: true }, 200, corsHeaders);
});
