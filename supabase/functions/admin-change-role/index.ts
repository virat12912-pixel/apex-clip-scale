import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeadersForRequest } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Verify the caller is an admin
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const token = authHeader.replace("Bearer ", "");
    const { data: claims, error: claimsError } = await callerClient.auth.getClaims(token);
    if (claimsError || !claims?.claims) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminId = claims.claims.sub as string;

    // Check caller is admin using service role
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey);

    const [{ data: isAdmin }, { data: isPlatformAdmin }] = await Promise.all([
      serviceClient.rpc("has_role", { _user_id: adminId, _role: "admin" }),
      serviceClient.rpc("has_role", { _user_id: adminId, _role: "platform_admin" }),
    ]);

    if (!isAdmin && !isPlatformAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden: admin only" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { user_id, new_role } = await req.json();

    if (!user_id || !new_role) {
      return new Response(
        JSON.stringify({ error: "Missing user_id or new_role" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const validRoles = [
      "creator", "brand", "admin", "client_admin",
      "client_manager", "client_viewer", "clipper", "platform_admin",
    ];

    if (!validRoles.includes(new_role)) {
      return new Response(JSON.stringify({ error: "Invalid role" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // B-14: a banned admin cannot change roles — including unbanning
    // themselves back into power.
    const { data: callerProfile } = await serviceClient
      .from("profiles")
      .select("is_banned")
      .eq("id", adminId)
      .maybeSingle();
    if (callerProfile?.is_banned === true) {
      return new Response(JSON.stringify({ error: "Forbidden: this account is banned" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // B-24: nobody changes their own role — an admin could otherwise
    // demote themselves and lock everyone out of admin recovery.
    if (user_id === adminId) {
      return new Response(JSON.stringify({ error: "You cannot change your own role" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Get current role for logging
    const { data: currentRole } = await serviceClient.rpc("get_user_role", {
      _user_id: user_id,
    });

    // B-24: cannot demote the last admin.
    if (currentRole === "admin" && new_role !== "admin") {
      const { count: adminCount } = await serviceClient
        .from("user_roles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin");
      if ((adminCount ?? 0) <= 1) {
        return new Response(JSON.stringify({ error: "Cannot demote the last admin" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Change role
    const { error: rpcError } = await serviceClient.rpc("upgrade_user_role", {
      _user_id: user_id,
      _new_role: new_role,
    });

    if (rpcError) {
      // B-24 / L-06: generic message out, detail in the server log only.
      console.error("Failed to change role:", rpcError);
      return new Response(JSON.stringify({ error: "Could not change role" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Log the action
    await serviceClient.from("admin_logs").insert({
      admin_id: adminId,
      action: "change_role",
      target_type: "user",
      target_id: user_id,
      details: { old_role: currentRole, new_role },
    });

    return new Response(
      JSON.stringify({ success: true, old_role: currentRole, new_role }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    // B-24 / L-06: generic message out, detail in the server log only.
    console.error("Error in admin-change-role:", error);
    return new Response(JSON.stringify({ error: "Could not change role" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
