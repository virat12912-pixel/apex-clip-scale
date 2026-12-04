// Admin-only server-side campaign creation.
//
// Replaces the direct `campaigns` insert from the frontend. There is no
// brand funding flow on the site: brands reach out, money is handled
// off-site in the backend, and an admin sets the campaign up here. So
// this function never checks or touches any balance — no funding gate,
// no reservation, no ledger row. It only:
//
//   1. Authenticates the caller and requires the admin or platform_admin
//      role (brands cannot create campaigns).
//   2. Validates input with Zod, mirroring src/lib/validation.ts
//      campaignSchema (positive budget, RPM >= 0.01, positive min_views…).
//   3. Inserts the campaign with created_by = caller.
//
// Body: { name, description?, requirements?, niche?, platforms[],
//         rate_value, rate_unit?, min_views?, min_payout_views?,
//         max_earnings_per_post?, total_budget, duration_days?,
//         required_hashtags?, required_links?, image_url? }
// Returns 201 with the created campaign row.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, hasRole, jsonResponse } from "../_shared/security.ts";
import { createLogger } from "../_shared/logger.ts";
import { z } from "npm:zod@3";
import { corsHeadersForRequest } from "../_shared/cors.ts";

const log = createLogger("create-campaign");

const campaignSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  requirements: z.string().trim().max(2000).optional(),
  niche: z.string().trim().max(100).optional(),
  platforms: z.array(z.enum(["tiktok", "instagram", "youtube"])).min(1),
  rate_value: z.number().positive().min(0.01).max(10000),
  rate_unit: z.number().int().positive().default(1000),
  min_views: z.number().int().positive().min(1).max(100000000).default(1000),
  min_payout_views: z.number().int().positive().max(100000000).default(10000),
  max_earnings_per_post: z.number().positive().max(1000000).optional(),
  // Earning cap (per creator, per campaign, in dollars). Blank = no cap.
  earning_cap: z.number().positive().max(1000000).optional(),
  total_budget: z.number().positive().min(1).max(100000000),
  duration_days: z.number().int().positive().max(365).optional(),
  required_hashtags: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  required_links: z.array(z.string().url()).max(50).optional(),
  image_url: z.string().url().optional(),
});

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);

  try {
    const auth = await authenticateRequest(req);
    if (!auth) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    if (auth.banned) return jsonResponse({ error: "This account is banned" }, 403, corsHeaders);
    if (
      !await hasRole(auth.serviceClient, auth.user.id, "admin") &&
      !await hasRole(auth.serviceClient, auth.user.id, "platform_admin")
    ) {
      return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
    }

    const parsed = campaignSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ error: "Invalid request fields" }, 400, corsHeaders);
    const b = parsed.data;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // ── Insert the campaign. ──────────────────────────────────────────
    const endDate = b.duration_days
      ? new Date(Date.now() + b.duration_days * 24 * 60 * 60 * 1000).toISOString()
      : null;
    const { data: campaign, error: insertError } = await supabase
      .from("campaigns")
      .insert({
        name: b.name,
        description: b.description ?? null,
        requirements: b.requirements ?? null,
        platforms: b.platforms,
        niche: b.niche ?? null,
        rate_value: b.rate_value,
        rate_unit: b.rate_unit,
        min_views: b.min_views,
        min_payout_views: b.min_payout_views,
        max_earnings_per_post: b.max_earnings_per_post ?? null,
        earning_cap: b.earning_cap ?? null,
        total_budget: b.total_budget,
        spent_budget: 0,
        duration_days: b.duration_days ?? null,
        end_date: endDate,
        required_hashtags: b.required_hashtags ?? [],
        required_links: b.required_links ?? [],
        image_url: b.image_url ?? null,
        created_by: auth.user.id,
      })
      .select()
      .single();

    if (insertError || !campaign) {
      log.error("campaign insert failed", {
        user_id: auth.user.id,
        budget: b.total_budget,
        detail: insertError?.message,
      });
      return jsonResponse({ error: "Campaign creation failed" }, 500, corsHeaders);
    }

    // I-DB-11: campaign creation had no audit row (create-campaign is
    // the only create path — direct inserts are admin-RLS-blocked for
    // creators and the function is the admin path). The row is written
    // with the service-role client, which bypasses RLS the same way the
    // accounting RPCs' inserts do. Non-fatal: a logging failure must
    // not fail the creation itself.
    const { error: logError } = await supabase.from("admin_logs").insert({
      admin_id: auth.user.id,
      action: "create_campaign",
      target_type: "campaign",
      target_id: campaign.id,
      details: {
        name: b.name,
        total_budget: b.total_budget,
        rate_value: b.rate_value,
        platforms: b.platforms,
      },
    });
    if (logError) {
      log.error("create_campaign audit log failed", {
        user_id: auth.user.id,
        campaign_id: campaign.id,
        detail: logError.message,
      });
    }

    log.info("campaign created", {
      user_id: auth.user.id,
      campaign_id: campaign.id,
      budget: b.total_budget,
    });
    return jsonResponse({ success: true, campaign }, 201, corsHeaders);
  } catch (error) {
    log.error("create-campaign failed", { detail: error instanceof Error ? error.message : "unknown" });
    return jsonResponse({ error: "Campaign creation failed" }, 500, corsHeaders);
  }
});
