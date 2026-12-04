import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, hasRole, jsonResponse } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";

interface CreateNotificationRequest {
  user_id: string;
  type: string;
  title: string;
  message: string;
  related_id?: string;
  // A-BG-02: stable dedup key for one logical notification. When present
  // the insert is an upsert on the key, so a retried invoke (e.g. the
  // outbox drainer retrying after a timeout) returns the existing row
  // instead of inserting a duplicate.
  idempotency_key?: string;
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const auth = await authenticateRequest(req);
    const authorization = req.headers.get("Authorization");
    const trustedServiceCall = authorization === `Bearer ${supabaseServiceKey}`;
    if (!auth && !trustedServiceCall) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    // B-14: banned callers cannot create notifications as themselves.
    // (The service-bearer path is server-to-server by design and has no
    // user, so the check does not apply to it.)
    if (!trustedServiceCall && auth?.banned) return jsonResponse({ error: "This account is banned" }, 403, corsHeaders);

    const body = await req.json() as CreateNotificationRequest;
    const { user_id, type, title, message, related_id } = body;
    const idempotencyKey = typeof body.idempotency_key === "string" && body.idempotency_key.length > 0
      ? body.idempotency_key.slice(0, 128)
      : null;

    if (typeof user_id !== "string" || typeof type !== "string" || typeof title !== "string" || typeof message !== "string" ||
        title.length < 1 || title.length > 160 || message.length < 1 || message.length > 2000 ||
        (related_id != null && (typeof related_id !== "string" || !/^[0-9a-f-]{36}$/i.test(related_id)))) {
      return jsonResponse({ error: "Invalid notification" }, 400, corsHeaders);
    }

    if (!trustedServiceCall) {
      if (!auth) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
      const isAdmin = await hasRole(supabase, auth.user.id, "admin") || await hasRole(supabase, auth.user.id, "platform_admin");
      if (user_id === auth.user.id && type === "payout_requested" && related_id) {
        const { data: payout } = await supabase.from("payouts").select("id, status").eq("id", related_id).eq("user_id", auth.user.id).maybeSingle();
        if (!payout || payout.status !== "pending") return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
      } else if (["submission_pending", "earnings_updated"].includes(type) && related_id && user_id === auth.user.id) {
        const { data: submission } = await supabase.from("submissions").select("creator_id, status").eq("id", related_id).maybeSingle();
        if (!submission || submission.creator_id !== auth.user.id || submission.status !== "pending") {
          return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
        }
      } else if (["submission_approved", "submission_rejected"].includes(type) && related_id) {
        const { data: submission } = await supabase.from("submissions").select("creator_id, campaign_id, status").eq("id", related_id).maybeSingle();
        if (!submission || submission.creator_id !== user_id ||
            (type === "submission_approved" && submission.status !== "approved") ||
            (type === "submission_rejected" && submission.status !== "rejected")) return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
        const isClientReviewer = await hasRole(supabase, auth.user.id, "client_admin") || await hasRole(supabase, auth.user.id, "client_manager");
        const { data: assignment } = await supabase.from("campaign_assignments").select("id").eq("campaign_id", submission.campaign_id).eq("user_id", auth.user.id).maybeSingle();
        if (!isAdmin && !(isClientReviewer && assignment)) return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
      } else if (["final_submission_approved", "final_submission_rejected"].includes(type) && related_id && isAdmin) {
        const { data: finalSubmission } = await supabase.from("final_submissions").select("user_id, status").eq("id", related_id).maybeSingle();
        if (!finalSubmission || finalSubmission.user_id !== user_id ||
            (type === "final_submission_approved" && finalSubmission.status !== "approved") ||
            (type === "final_submission_rejected" && finalSubmission.status !== "rejected")) return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
      } else if (["payout_approved", "payout_paid", "payout_rejected"].includes(type) && related_id && isAdmin) {
        const expectedStatus = type === "payout_approved" ? "approved" : type === "payout_paid" ? "paid" : "rejected";
        const { data: payout } = await supabase.from("payouts").select("user_id, status").eq("id", related_id).maybeSingle();
        if (!payout || payout.user_id !== user_id || payout.status !== expectedStatus) return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
      } else {
        return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
      }
    }

    // H-2: honour the recipient's notification preferences. The toggles
    // in Settings were saved but never read — a user who opted out of
    // payout notifications still got them. Map the type to its column and
    // skip disallowed types. If the preference columns do not exist yet
    // (P0 migration 20261121020001 unapplied live), the read fails and we
    // fall back to sending — a missing column must not silently drop
    // notifications the user never opted out of.
    const prefColumn = type.includes("payout")
      ? "payout_notifications"
      : (type.includes("submission") || type.includes("final_submission"))
        ? "submission_notifications"
        : "email_notifications";
    const { data: prefRow, error: prefError } = await supabase
      .from("profiles")
      .select("email_notifications, submission_notifications, payout_notifications")
      .eq("id", user_id)
      .maybeSingle();
    if (!prefError && prefRow && prefRow[prefColumn as keyof typeof prefRow] === false) {
      console.log(`Skipping notification for user ${user_id}: ${type} disabled by preference (${prefColumn})`);
      return new Response(
        JSON.stringify({ success: true, skipped: true, reason: `Recipient disabled ${prefColumn}` }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (prefError) {
      console.warn("Could not read notification preferences (columns may be unapplied); sending anyway:", prefError.message);
    }

    console.log(`Creating notification for user ${user_id}: ${type} - ${title}`);

    // A-BG-02: with an idempotency key the insert is a no-op when the key
    // already exists (retried invoke / retried drain) — return the
    // existing row with deduped:true instead of a second notification.
    // Without a key the behaviour is unchanged (plain insert).
    const row = {
      user_id,
      type,
      title,
      message,
      related_id: related_id || null,
      read: false,
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    };
    let data: Record<string, unknown> | null = null;
    let deduped = false;
    if (idempotencyKey) {
      // Fast path: the key already delivered — return the existing row.
      const { data: existing } = await supabase
        .from("notifications").select("*").eq("idempotency_key", idempotencyKey).maybeSingle();
      if (existing) {
        data = existing as unknown as Record<string, unknown>;
        deduped = true;
      } else {
        const { data: inserted, error } = await supabase
          .from("notifications").insert(row).select().single();
        if (error) {
          // Lost a race with a concurrent identical invoke: the unique
          // index rejected the second insert — read back the winner.
          if ((error as { code?: string }).code === "23505") {
            const { data: winner } = await supabase
              .from("notifications").select("*").eq("idempotency_key", idempotencyKey).maybeSingle();
            if (winner) {
              data = winner as unknown as Record<string, unknown>;
              deduped = true;
            }
          }
          if (!data) {
            console.error("Failed to create notification:", error);
            return jsonResponse({ error: "Unable to create notification" }, 500, corsHeaders);
          }
        } else {
          data = inserted as unknown as Record<string, unknown>;
        }
      }
    } else {
      const { data: inserted, error } = await supabase
        .from("notifications")
        .insert(row)
        .select()
        .single();
      if (error) {
        console.error("Failed to create notification:", error);
        return jsonResponse({ error: "Unable to create notification" }, 500, corsHeaders);
      }
      data = inserted as unknown as Record<string, unknown>;
    }

    console.log(`Notification created: ${data.id}`);

    return new Response(
      JSON.stringify({ success: true, notification: data, ...(deduped ? { deduped: true } : {}) }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    console.error("Error creating notification:", error);
    return jsonResponse({ error: "Unable to create notification" }, 500, corsHeaders);
  }
});
