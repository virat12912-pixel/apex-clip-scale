import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, hasRole, jsonResponse } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await authenticateRequest(req);
    if (!auth) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json();
    const { user_id, updates, action } = body;

    if (!await hasRole(supabase, auth.user.id, "admin") && !await hasRole(supabase, auth.user.id, "platform_admin")) {
      return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
    }
    // B-14: a banned admin cannot update users — including unbanning
    // themselves back into power.
    if (auth.banned) return jsonResponse({ error: "This account is banned" }, 403, corsHeaders);

    if (typeof user_id !== "string" || !/^[0-9a-f-]{36}$/i.test(user_id) ||
        (action !== undefined && !["delete_user", "update_user", "ban_user", "unban_user"].includes(action))) {
      return jsonResponse({ error: "Invalid request" }, 400, corsHeaders);
    }
    if (updates !== undefined && (typeof updates !== "object" || updates === null || Array.isArray(updates))) {
      return jsonResponse({ error: "Invalid updates" }, 400, corsHeaders);
    }
    // ban_user / unban_user / delete_user carry their meaning in `action`
    // and need no `updates` object; update_user does.
    if ((action === undefined || action === "update_user") && !updates) {
      return jsonResponse({ error: "Missing updates" }, 400, corsHeaders);
    }

    // B-24: ban_user / unban_user are real actions now. They used to be
    // dead — accepted, then ignored unless updates.is_banned was also
    // supplied, so a caller asking for a ban got a confusing
    // "No permitted profile changes" instead of a ban.
    const effectiveUpdates: Record<string, unknown> = { ...(updates ?? {}) };
    if (action === "ban_user") effectiveUpdates.is_banned = true;
    if (action === "unban_user") effectiveUpdates.is_banned = false;

    // B-24: self-change guard — nobody bans or deletes their own account.
    if (user_id === auth.user.id && (action === "delete_user" || action === "ban_user" || effectiveUpdates.is_banned === true)) {
      return jsonResponse({ error: "You cannot ban or delete your own account" }, 403, corsHeaders);
    }

    // B-24: last-admin guard — the last admin cannot be deleted or banned.
    if (action === "delete_user" || action === "ban_user" || effectiveUpdates.is_banned === true) {
      if (await isLastAdmin(supabase, user_id)) {
        return jsonResponse({ error: "Cannot remove the last admin" }, 403, corsHeaders);
      }
    }

    if (action === "delete_user") {
      const { error: deleteError } = await supabase.auth.admin.deleteUser(user_id);
      if (deleteError) return jsonResponse({ error: "Could not delete user" }, 400, corsHeaders);
      await supabase.from("admin_logs").insert({
        admin_id: auth.user.id,
        action: "delete_user",
        target_type: "user",
        target_id: user_id,
        details: {},
      });
      return jsonResponse({ success: true });
    }

    const allowedFields = ["is_banned", "payment_verified"];
    const safeUpdates: Record<string, boolean> = {};
    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(effectiveUpdates, field)) {
        if (typeof effectiveUpdates[field] !== "boolean") return jsonResponse({ error: "Invalid profile update" }, 400, corsHeaders);
        safeUpdates[field] = effectiveUpdates[field];
      }
    }
    if (Object.keys(safeUpdates).length === 0) return jsonResponse({ error: "No permitted profile changes" }, 400, corsHeaders);

    const { data, error } = await supabase
      .from("profiles")
      .update(safeUpdates)
      .eq("id", user_id)
      .select()
      .maybeSingle();

    if (error) {
      console.error("Failed to update profile via service role:", error);
      return new Response(
        JSON.stringify({ error: "Update failed" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    if (!data) {
      console.warn("Update affected 0 rows (possible RLS or missing id)", {
        user_id,
        updates,
      });
      return new Response(
        JSON.stringify({ error: "User not found" }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // Optionally log admin action if an Authorization header with admin id is provided
    try {
      const authHeader = req.headers.get("authorization");
      await supabase.from("admin_logs").insert({
        admin_id: auth.user.id,
        action: action || "admin_update_user",
        target_type: "user",
        target_id: user_id,
        details: safeUpdates,
      });
    } catch (logErr) {
      console.warn("Failed to write admin log from function:", logErr);
    }

    return new Response(JSON.stringify({ success: true, data }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    // B-24 / L-06: generic message out, detail in the server log only.
    console.error("Error in admin-update-user function:", error);
    return new Response(JSON.stringify({ error: "Update failed" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

/** True when the target holds the admin role and is the only admin. */
async function isLastAdmin(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<boolean> {
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (!roles?.some((r: { role: string }) => r.role === "admin")) return false;
  const { count } = await supabase
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin");
  return (count ?? 0) <= 1;
}
