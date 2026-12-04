import { corsHeadersForRequest } from "./cors.ts";
import { authenticateRequest, hasRole, jsonResponse } from './security.ts';
import { createLogger } from './logger.ts';
import { z } from 'npm:zod@3';

const log = createLogger("accounting-handler");

// A5: safe, specific admin-facing reasons for the known application-level
// errors our own RPCs raise. L-06 still holds — anything NOT on this
// allowlist (raw Postgres/constraint internals) returns the generic
// message. These messages are raised deliberately by accounting_clip /
// accounting_request_payout / accounting_process_payout /
// accounting_review_final and contain no Postgres internals, so an admin
// can tell a closed-campaign failure from a budget-exhausted failure.
const SAFE_RPC_MESSAGES = new Set([
  "Creator wallet not found",
  "Wallet not found",
  "Invalid action",
  "Only pending clips can be approved",
  "Campaign is closed or paused; pending clips cannot be approved",
  "This campaign does not accept clips from this platform",
  "Campaign earnings are finalized or creator is disqualified",
  "Creator disqualified from this campaign",
  "Creator disqualified",
  "You are disqualified from this campaign",
  "Verified views must be positive",
  "Invalid metrics",
  "Campaign budget is exhausted",
  "Total approved views are below the campaign minimum for payout",
  "Paid clips cannot be reversed",
  "Clip already reviewed",
  "Cannot reverse clips with a processing or paid payout",
  "Insufficient available wallet funds to reverse; reconcile this campaign first",
  "Insufficient available balance",
  "Minimum payout is $10",
  "Final analytics approval required before payout",
  "Final submission is missing required verification screenshots",
  "A payout already exists for this campaign or overlaps an active global request",
  "Invalid payout destination",
  "Previous global payout needs campaign reconciliation before requesting a campaign payout",
  "Insufficient approved analytics earnings for global payout",
  "Payout has already been processed or is not in the required status",
  "Insufficient locked funds: full payout and other payout reservations must be covered. Nothing was marked paid; reconcile the wallet first",
  "Campaign wallet accounting needs reconciliation before disqualification",
  "Analytics already reviewed",
  "Cannot reconcile analytics while payout is processing or paid",
  "Insufficient available funds for analytics reconciliation",
  // Unicorn fraud batch (2026-12-04).
  "This video has already been approved for payment",
  "Payment reference is required to mark a payout paid",
  "This account is already verified by another creator",
  // Earning caps (Ramon, 2026-12-04).
  "Creator has reached the earning cap for this campaign",
]);

// UNI-D-03: a missing row is a 404, not a 409 — same clean message.
// These are the RPCs' own not-found messages; the allowlist below still
// maps every other known application error to 409.
const NOT_FOUND_RPC_MESSAGES = new Set([
  "Submission not found",
  "Payout not found",
  "Final submission not found",
]);

const uuid = z.string().uuid();
const clipSchema = z.object({ submission_id: uuid, verified_views: z.number().int().positive().safe().optional(), rejection_reason: z.string().max(1000).optional(), reason: z.string().max(1000).optional() });
const requestSchema = z.object({ user_id: uuid.optional(), amount: z.number().finite().positive(), payout_method: z.enum(['paypal','usdc_solana']), payout_email: z.string().trim().min(1).max(255), campaign_id: uuid.nullish(), discord_username: z.string().max(64).optional() });
const processSchema = z.object({ payout_id: uuid, action: z.enum(['approve','paid','reject']), admin_notes: z.string().max(1000).optional(), payment_reference: z.string().trim().min(1).max(255).optional() });
// Audit C-04: final review routes through the pending accounting_review_final
// RPC. Unlike accounting_clip (service_role only), that RPC checks
// auth.uid() for the admin role itself and is granted to `authenticated`,
// so it MUST be called with the caller's own JWT (auth.userClient), never
// the service-role client (which carries no auth.uid()).
const reviewFinalSchema = z.object({ final_submission_id: uuid, decision: z.enum(['approve','reject']), verified_views: z.number().int().positive().safe().optional(), admin_notes: z.string().max(1000).optional() });

export type AccountingOperation = 'approve' | 'reject' | 'delete' | 'request' | 'process' | 'review-final';

export function accountingHandler(operation: AccountingOperation) {
 return async (req: Request) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({error:'Method not allowed'},405,corsHeaders);
  try {
   const auth = await authenticateRequest(req);
   if (!auth) return jsonResponse({error:'Unauthorized'},401,corsHeaders);
   // M-27: banned callers are rejected from every money operation.
   if (auth.banned) return jsonResponse({error:'This account is banned'},403,corsHeaders);
   const body = await req.json();
   let rpc: string;
   let args: Record<string, unknown>;
   // accounting_review_final is the only RPC called as the user; the rest
   // run as service_role with an explicit p_actor.
   let useUserClient = false;
   if (operation === 'request') {
    const b = requestSchema.parse(body);
    if (b.user_id && b.user_id !== auth.user.id) return jsonResponse({error:'Invalid user context'},403,corsHeaders);
    rpc = 'accounting_request_payout';
    args = {p_user:auth.user.id,p_amount:b.amount,p_method:b.payout_method,p_destination:b.payout_email,p_campaign:b.campaign_id ?? null,p_discord:b.discord_username ?? null};
   } else if (operation === 'process') {
    const b = processSchema.parse(body);
    rpc = 'accounting_process_payout'; args = {p_actor:auth.user.id,p_payout:b.payout_id,p_action:b.action,p_notes:b.admin_notes ?? null,p_reference:b.payment_reference ?? null};
   } else if (operation === 'review-final') {
    // The RPC itself requires has_role(auth.uid(), 'admin') OR
    // 'platform_admin' (B-15); check up front so a non-admin gets a clean
    // 403 instead of an RPC error.
    if (!await hasRole(auth.serviceClient, auth.user.id, 'admin') && !await hasRole(auth.serviceClient, auth.user.id, 'platform_admin')) return jsonResponse({error:'Forbidden'},403,corsHeaders);
    const b = reviewFinalSchema.parse(body);
    if (b.decision === 'approve' && b.verified_views === undefined) return jsonResponse({error:'Verified views required'},400,corsHeaders);
    rpc = 'accounting_review_final';
    args = {p_final:b.final_submission_id,p_action:b.decision,p_views:b.verified_views ?? null,p_notes:b.admin_notes ?? null};
    useUserClient = true;
   } else {
    const b = clipSchema.parse(body);
    if (operation === 'approve' && b.verified_views === undefined) return jsonResponse({error:'Verified views required'},400,corsHeaders);
    rpc = 'accounting_clip'; args = {p_actor:auth.user.id,p_submission:b.submission_id,p_action:operation,p_views:b.verified_views ?? null,p_reason:b.rejection_reason ?? b.reason ?? null};
   }
   const client = useUserClient ? auth.userClient : auth.serviceClient;
   const {data,error} = await client.rpc(rpc,args);
   if (error) {
    // L-06: never return raw error.message (Postgres/RPC internals) to the
    // caller. Log the detail server-side, return a generic message — except
    // for the known safe application-level messages (A5 allowlist above),
    // which are returned verbatim so an admin sees the real reason.
    log.error("accounting RPC failed", { operation, rpc, code: error.code, detail: error.message, user_id: auth.user.id });
    if (error.code === '23505') return jsonResponse({error:'A payout already exists for this user and campaign.'},409,corsHeaders);
    if (error.message === 'Forbidden') return jsonResponse({error:'Forbidden'},403,corsHeaders);
    if (NOT_FOUND_RPC_MESSAGES.has(error.message)) return jsonResponse({error:error.message},404,corsHeaders);
    if (SAFE_RPC_MESSAGES.has(error.message)) return jsonResponse({error:error.message},409,corsHeaders);
    return jsonResponse({error:'Accounting operation failed'},409,corsHeaders);
   }
   log.info("accounting RPC succeeded", { operation, rpc, user_id: auth.user.id });
   return jsonResponse(data,200,corsHeaders);
  } catch (error) {
   // L-06: same rule in the catch path — generic message out, detail in logs.
   log.error("accounting handler error", { operation, detail: error instanceof Error ? error.message : "unknown" });
   return jsonResponse({error:error instanceof z.ZodError ? 'Invalid request fields' : 'Accounting operation failed'},400,corsHeaders);
  }
 };
}
