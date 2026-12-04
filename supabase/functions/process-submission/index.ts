import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticateRequest, hashMetricsAssertion, jsonResponse, verifyMetricsAssertion } from "../_shared/security.ts";
import { canonicalClipKey } from "../_shared/normalize-clip-url.ts";
import { calculateAcceptedBudgetChange } from "../_shared/accepted-budget.ts";
import { fetchProfileBioViaViewsScraper } from "../_shared/scraper-api.ts";
import { createLogger } from "../_shared/logger.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";

const log = createLogger("process-submission");

// ─── Campaign requirement helpers (server mirror of
// src/lib/campaignRequirements.ts — keep the two in sync) ─────────────
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getMissingCaptionRequirements(
  caption: string | null | undefined,
  requirements: string[],
): string[] {
  const text = caption?.toLocaleLowerCase() ?? "";
  return requirements
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => {
      const pattern = new RegExp(
        `(?<![\\p{L}\\p{N}_])${escapeRegExp(item.toLocaleLowerCase())}(?![\\p{L}\\p{N}_])`,
        "u",
      );
      return !pattern.test(text);
    });
}

function normalizeUrl(value: string): string | null {
  try {
    const input = value.trim();
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

function isBioLinkRequirementSatisfied(
  platform: string,
  requiredLinks: string[],
  profile: { followersCount: number | null; bioLinks: string[] },
): boolean {
  const required = requiredLinks.map((item) => item.trim()).filter(Boolean);
  if (required.length === 0 || platform === "youtube") return true;
  // TikTok lets profiles below 1,000 followers submit without a website link.
  if (platform === "tiktok" && profile.followersCount !== null && profile.followersCount < 1000) return true;
  const profileLinks = profile.bioLinks.map(normalizeUrl).filter((link): link is string => link !== null);
  return required.every((item) => {
    const normalizedRequirement = normalizeUrl(item);
    return normalizedRequirement !== null && profileLinks.includes(normalizedRequirement);
  });
}

// ─── E3: clip-URL validation (server-side) ───────────────────────────
// The insert path is a direct PostgREST write, so junk rows ("" or
// "hello" as clip_url) can be created; this gate is the server-side
// enforcement point that rejects them with a clear error BEFORE any
// metrics verification or processing happens. (A DB CHECK on
// submissions.clip_url would close the insert itself; that migration
// is owned by another workstream — see the fix report.)
const CLIP_URL_HOSTS: Record<string, string[]> = {
  tiktok: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
  instagram: ["instagram.com", "www.instagram.com", "instagr.am", "www.instagr.am"],
  youtube: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"],
};

function validateClipUrl(clipUrl: unknown, platform: unknown): string | null {
  if (typeof clipUrl !== "string" || clipUrl.trim() === "") {
    return "Clip URL is required and must be a valid video link.";
  }
  const trimmed = clipUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Clip URL is not a valid URL. Paste the full link to the video.";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return "Clip URL must start with http:// or https://.";
  }
  const platformKey = typeof platform === "string" ? platform.toLowerCase() : "";
  const allowedHosts = CLIP_URL_HOSTS[platformKey];
  if (allowedHosts && !allowedHosts.includes(parsed.hostname.toLowerCase())) {
    return `Clip URL must be a ${platformKey} video link.`;
  }
  if (!allowedHosts && !parsed.hostname.includes(".")) {
    return "Clip URL is not a valid video link.";
  }
  // A bare domain with no video path is not a clip (e.g. instagram.com/).
  if (parsed.pathname.replace(/\/+$/, "") === "") {
    return "Clip URL must link to a specific video, not a profile or homepage.";
  }
  return null;
}

interface ProcessSubmissionRequest {
  submission_id: string;
  metrics_assertion?: string;
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await authenticateRequest(req);
    if (!auth) return jsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
    // M-27: banned callers cannot process submissions.
    if (auth.banned) return jsonResponse({ error: "This account is banned" }, 403, corsHeaders);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json() as ProcessSubmissionRequest;
    const { submission_id, metrics_assertion } = body;

    if (!submission_id) {
      return new Response(
        JSON.stringify({ error: "submission_id is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const targetStatus = "pending";
    log.info("processing submission", { submission_id, user_id: auth.user.id });

    // Get submission with campaign data
    const { data: submission, error: subError } = await supabase
      .from("submissions")
      .select("*, campaign:campaigns(*)")
      .eq("id", submission_id)
      .single();

    if (subError || !submission) {
      log.error("failed to fetch submission", { submission_id, detail: subError?.message });
      return new Response(
        JSON.stringify({ error: "Submission not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (submission.creator_id !== auth.user.id) {
      return jsonResponse({ error: "Forbidden" }, 403, corsHeaders);
    }
    if (submission.status !== "pending" || Number(submission.views) !== 0 || Number(submission.earnings) !== 0 || Number(submission.submitted_views ?? 0) !== 0) {
      return jsonResponse({ error: "Only newly created pending submissions can be processed" }, 409, corsHeaders);
    }
    // E3: reject empty / malformed clip URLs with a clear error before
    // any metrics verification — junk rows must fail here, not later
    // with a generic "metrics could not be verified".
    const clipUrlError = validateClipUrl(submission.clip_url, submission.platform);
    if (clipUrlError) {
      log.warn("invalid clip URL rejected", { submission_id, platform: submission.platform });
      return jsonResponse({ error: clipUrlError }, 400, corsHeaders);
    }
    // FRAUD-1: assertions are bound to the CANONICAL video identity, not
    // the raw URL spelling — a variant URL (?lang=en, trailing slash,
    // http, WWW, @Handle case) mints the same key as the original, so a
    // variant assertion cannot verify against a different row's URL.
    // H-04: the assertion is bound to this submission when it carries a
    // submissionId (verify rejects a bound assertion presented for a
    // different submission). Unbound assertions are still single-use:
    // see the duplicate-URL check below.
    const clipKey = canonicalClipKey(submission.clip_url, submission.platform);
    const metrics = await verifyMetricsAssertion(metrics_assertion, {
      userId: auth.user.id,
      videoUrl: clipKey ?? submission.clip_url.trim(),
      submissionId: submission_id,
    });
    if (!metrics) return jsonResponse({ error: "Metrics could not be verified. Please fetch the clip details again." }, 403, corsHeaders);
    const { views, likes, comments, caption, authorUsername } = metrics;

    // FRAUD-2 (defense in depth behind the fetch ownership check and the
    // one-verified-owner rule): the clip's author handle must belong to
    // one of the submitter's own verified accounts for this platform.
    // An assertion minted for someone else's video — e.g. via an admin
    // fetch, or a stale assertion from before an account changed hands —
    // cannot be processed here. Admins bypass (they fetch on behalf of
    // creators through the admin paths). A missing author handle cannot
    // be checked, so it is allowed through (the fetch functions always
    // carry it when the provider returned an author).
    if (typeof authorUsername === "string" && authorUsername) {
      const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: auth.user.id, _role: "admin" });
      if (!isAdmin) {
        const { data: ownedAccounts } = await supabase
          .from("social_accounts")
          .select("username")
          .eq("user_id", auth.user.id)
          .eq("platform", String(submission.platform ?? "").toLowerCase())
          .eq("verified", true);
        const normalizeHandle = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
        const ownsAuthor = (ownedAccounts ?? []).some(
          (account: { username: string }) => normalizeHandle(account.username) === normalizeHandle(authorUsername),
        );
        if (!ownsAuthor) {
          log.warn("clip author is not one of the submitter's verified accounts", { submission_id, user_id: auth.user.id, authorUsername });
          // Ownership rejection carries the clip's real author handle
          // (error_code "not_owned") so the submit flow can name the
          // account instead of showing a generic processing failure.
          return jsonResponse({ error: "The video must belong to one of your verified accounts", error_code: "not_owned", author: authorUsername }, 403, corsHeaders);
        }
      }
    }

    // H-04 single-use, FRAUD-1 global: one VIDEO may only ever produce
    // ONE processed row — same creator via a URL variant, another creator,
    // or another campaign. The check is on the canonical clip_key, not
    // the exact URL string. A replayed assertion for the same video —
    // e.g. two pending rows for the same clip submitted within the
    // assertion's 5-minute window — is rejected here even though the
    // per-row guard (views=0/earnings=0) would pass on the second row.
    // Rejected rows do not block a later legitimate resubmission of the
    // same URL. The assertion hash is also persisted on the processed row
    // (submissions.processed_assertion_hash), so a replay of the same
    // assertion string is rejected by hash as well.
    const assertionHash = typeof metrics_assertion === "string"
      ? (await hashMetricsAssertion(metrics_assertion)).slice(0, 16)
      : null;
    const { data: alreadyProcessed } = clipKey
      ? await supabase
        .from("submissions")
        .select("id")
        .eq("clip_key", clipKey)
        .neq("id", submission_id)
        .or("status.in.(approved,paid),and(status.eq.pending,views.gt.0)")
        .limit(1)
        .maybeSingle()
      : await supabase
        .from("submissions")
        .select("id")
        .eq("creator_id", auth.user.id)
        .eq("clip_url", submission.clip_url.trim())
        .neq("id", submission_id)
        .or("status.in.(approved,paid),and(status.eq.pending,views.gt.0)")
        .limit(1)
        .maybeSingle();
    if (alreadyProcessed) {
      log.warn("duplicate clip replay rejected", { submission_id, user_id: auth.user.id, assertion_hash: assertionHash, clip_key: clipKey });
      return jsonResponse({ error: "This clip has already been processed" }, 409, corsHeaders);
    }
    // H-04: reject a replay of the same assertion string by its hash.
    if (assertionHash) {
      const { data: hashReplay } = await supabase
        .from("submissions")
        .select("id")
        .eq("creator_id", auth.user.id)
        .eq("processed_assertion_hash", assertionHash)
        .neq("id", submission_id)
        .limit(1)
        .maybeSingle();
      if (hashReplay) {
        log.warn("assertion hash replay rejected", { submission_id, user_id: auth.user.id, assertion_hash: assertionHash });
        return jsonResponse({ error: "This clip has already been processed" }, 409, corsHeaders);
      }
    }

    const campaign = submission.campaign;
    if (!campaign) {
      return new Response(
        JSON.stringify({ error: "Campaign not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Check if campaign is active (allow processing for active campaigns)
    if (campaign.status !== "active") {
      log.info("campaign is not active", { campaign_id: campaign.id, status: campaign.status });
      return jsonResponse({ success: false, error: "Campaign is not accepting submissions" }, 409, corsHeaders);
    }

    // ─── Campaign rule enforcement (server-side) ──────────────────────
    // The client hook enforces these in the browser, but a direct API call
    // bypassed them all (E2E test: an Instagram reel earned $5 in a
    // TikTok-only campaign). They are enforced here, at the submit gate,
    // so no clip can be processed in violation. The approve path
    // (accounting_clip) re-checks platforms + min_views; hashtags and
    // links have no data available to the SQL RPC, so this gate is their
    // server-side enforcement point.
    const platform = String(submission.platform ?? "").toLowerCase();
    const requiredPlatforms: string[] = Array.isArray(campaign.platforms)
      ? campaign.platforms.map((p: unknown) => String(p).toLowerCase())
      : [];
    if (requiredPlatforms.length > 0 && !requiredPlatforms.includes(platform)) {
      log.info("platform rule rejected submission", { submission_id, platform, requiredPlatforms });
      return jsonResponse({ success: false, error: `This campaign only accepts clips from: ${requiredPlatforms.join(", ")}` }, 409, corsHeaders);
    }

    // Hashtags: the signed caption must contain every required hashtag.
    // A missing caption means an assertion minted before this fix — the
    // creator re-fetches and gets one that carries it.
    const requiredHashtags: string[] = Array.isArray(campaign.required_hashtags)
      ? campaign.required_hashtags.map((h: unknown) => String(h).trim()).filter(Boolean)
      : [];
    if (requiredHashtags.length > 0) {
      if (typeof caption !== "string") {
        return jsonResponse({ success: false, error: "Could not verify caption requirements. Please fetch the clip details again." }, 409, corsHeaders);
      }
      const missing = getMissingCaptionRequirements(caption, requiredHashtags);
      if (missing.length > 0) {
        log.info("hashtag rule rejected submission", { submission_id, missing });
        return jsonResponse({ success: false, error: `Missing caption: ${missing.join(", ")}` }, 409, corsHeaders);
      }
    }

    // Links: the author's profile bio must contain every required link.
    // YouTube is exempt (same as the client hook). The profile is read
    // through the scraper with a bounded deadline; if the read itself
    // fails (scraper down), the submission is allowed through with a
    // warning — blocking every submission on a scraper outage would be
    // worse, and the client hook is the primary enforcement in that path.
    const requiredLinks: string[] = Array.isArray(campaign.required_links)
      ? campaign.required_links.map((l: unknown) => String(l).trim()).filter(Boolean)
      : [];
    if (requiredLinks.length > 0 && (platform === "tiktok" || platform === "instagram")) {
      if (typeof authorUsername !== "string" || !authorUsername) {
        return jsonResponse({ success: false, error: "Could not verify profile link requirements. Please fetch the clip details again." }, 409, corsHeaders);
      }
      const profile = await fetchProfileBioViaViewsScraper(platform as "tiktok" | "instagram", authorUsername, 60_000);
      if (profile) {
        const satisfied = isBioLinkRequirementSatisfied(platform, requiredLinks, {
          followersCount: profile.followers,
          bioLinks: profile.bioLink ? [profile.bioLink] : [],
        });
        if (!satisfied) {
          log.info("bio-link rule rejected submission", { submission_id, authorUsername, requiredLinks });
          return jsonResponse({ success: false, error: `Missing bio link: add ${requiredLinks.join(", ")} to your clickable profile link area.` }, 409, corsHeaders);
        }
      } else {
        log.warn("bio-link rule could not be verified (profile read failed); allowing submission", { submission_id, authorUsername });
      }
    }

    // Pending submissions may show an estimate to their creator but must not
    // reserve or consume accepted campaign budget.
    const remainingBudget = Number(campaign.total_budget) - Number(campaign.spent_budget);
    if (remainingBudget <= 0) {
      return jsonResponse({ success: false, error: "Campaign budget is fully spent" }, 409, corsHeaders);
    }

    // C-08 / H-04: never divide by a zero (or negative) rate unit — that
    // would store Infinity/NaN earnings.
    if (!Number.isFinite(Number(campaign.rate_unit)) || Number(campaign.rate_unit) <= 0) {
      log.error("campaign rate_unit is misconfigured", { campaign_id: campaign.id, rate_unit: campaign.rate_unit });
      return jsonResponse({ success: false, error: "Campaign rate is misconfigured" }, 409, corsHeaders);
    }

    // Note: We always calculate earnings regardless of min_payout_views.
    // min_payout_views is only enforced at payout time (final submission review).
    // If the campaign ends and views are still below threshold, earnings get reversed.

    // Earning cap (per creator, per campaign): the creator's approved|paid
    // earnings in this campaign so far. The pending estimate must never
    // exceed the creator's remaining headroom.
    const { data: creatorSpentValue } = await supabase.rpc("creator_campaign_earnings", {
      p_creator: submission.creator_id,
      p_campaign: campaign.id,
    });
    const creatorSpent = Number(creatorSpentValue ?? 0);

    // Calculate earnings: (views / rate_unit) * rate_value, rounded to
    // cents (C-08) and capped at the remaining budget — the pending
    // estimate must never exceed what approval could pay out. The cap
    // uses the shared accepted-budget helper (B-13 / AGENTS.md): treat
    // the estimate as the delta an approval would apply, so the
    // accepted-only rule lives in one place instead of being reimplemented
    // inline here, in refresh-views and in accounting_clip. Its SQL twin
    // is public.campaign_accepted_spend in the atomic-accounting
    // migration; keep the two in sync.
    const round2 = (n: number) => Math.round(n * 100) / 100;
    let earnings = round2((views / campaign.rate_unit) * campaign.rate_value);

    // B3 / F17: a clip below the campaign's per-clip min_views earns $0 —
    // the pending estimate must reflect the approve-time outcome, not a
    // capped $5 that will approve to $0. (The caps below only ever lower
    // earnings, so setting 0 here survives them.)
    const minViews = Number(campaign.min_views ?? 0);
    if (views < minViews) {
      earnings = 0;
      log.info("below min_views: estimate set to $0", { submission_id, views, minViews });
    }

    // EARNING CAP — submit-time block: a single clip already worth more
    // than the whole campaign cap can never be submitted. Refuse it and
    // delete the just-created pending row, so no clip is saved (the
    // client checks this before inserting; this is the backstop for a
    // bypassed client and for a reprocess of a clip submitted before the
    // cap was set). Distinct from partial accept at review time, which
    // only counts a clip's headroom when the clip is UNDER the cap but
    // would push the creator's TOTAL over it.
    if (campaign.earning_cap != null && earnings > Number(campaign.earning_cap)) {
      log.info("single clip exceeds earning cap; refusing submit", {
        submission_id, earnings, earning_cap: campaign.earning_cap,
      });
      await supabase
        .from("submissions")
        .delete()
        .eq("id", submission_id)
        .eq("creator_id", auth.user.id)
        .eq("status", "pending");
      return jsonResponse({
        success: false,
        error: `This clip would earn more than the $${Number(campaign.earning_cap).toFixed(2)} earning cap for this campaign`,
      }, 409, corsHeaders);
    }

    // Apply max_earnings_per_post cap if set
    if (campaign.max_earnings_per_post && earnings > campaign.max_earnings_per_post) {
      earnings = Number(campaign.max_earnings_per_post);
      log.info("capped earnings at max_earnings_per_post", { submission_id, earnings });
    }

    // Cap at remaining budget AND the creator's remaining headroom via the
    // shared helper, then round again to keep 2 decimals.
    const capped = calculateAcceptedBudgetChange({
      status: "approved",
      totalBudget: Number(campaign.total_budget),
      spentBudget: Number(campaign.spent_budget),
      requestedDelta: earnings,
      earningCap: campaign.earning_cap != null ? Number(campaign.earning_cap) : null,
      creatorSpent,
    });
    if (capped.appliedDelta < earnings) {
      log.info("capped earnings at remaining budget or earning cap", { submission_id, earnings: capped.appliedDelta, remainingBudget, creatorSpent, earningCap: campaign.earning_cap });
    }
    earnings = round2(capped.appliedDelta);

    log.info("calculated earnings", { submission_id, earnings, views });

    // Update submission with views, likes, comments, and earnings
    const { data: updatedSubmission, error: updateSubError } = await supabase
      .from("submissions")
      .update({
        views: views,
        likes: likes,
        comments: comments,
        submitted_views: views,
        earnings: earnings,
        processed_assertion_hash: assertionHash,
        status: targetStatus,
      })
      .eq("id", submission_id)
      .eq("creator_id", auth.user.id)
      .eq("status", "pending")
      .eq("views", 0)
      .select("id")
      .maybeSingle();

    if (updateSubError || !updatedSubmission) {
      log.error("failed to update submission", { submission_id, detail: updateSubError?.message });
      if (updateSubError) return jsonResponse({ error: "Submission processing failed" }, 500, corsHeaders);
      return jsonResponse({ error: "Submission has already been processed" }, 409, corsHeaders);
    }

    // A-BG-02 (transactional outbox): the notification intent is written
    // to notification_outbox in the same invocation as the submission
    // update, instead of a single-attempt HTTP invoke of
    // create-notification after the commit. If that invoke failed, the
    // clip was processed and nobody was told, with no retry and no
    // record. The drainer (drain-notification-outbox, every 15 min via
    // pg_cron + end of every update-all-views run) delivers the row with
    // the stable idempotency key below, retries on failure, and dedups
    // on (user_id, type, related_id) via create-notification. A failed
    // outbox write must NOT fail the submission itself (same leniency
    // the old invoke had) — it is logged and the drainer has nothing
    // to deliver, which is no worse than the old behaviour.
    try {
      const notifTitle = targetStatus === "pending" ? "Clip Submitted!" : "Clip Approved!";
      const notifMessage = targetStatus === "pending"
        ? `Your clip is pending review. Estimated earnings: $${earnings.toFixed(2)} from ${views.toLocaleString()} views on "${campaign.name}".`
        : `Your clip earned $${earnings.toFixed(2)} from ${views.toLocaleString()} views on "${campaign.name}".`;
      const notifType = targetStatus === "pending" ? "submission_pending" : "earnings_updated";
      const { error: outboxError } = await supabase.from("notification_outbox").insert({
        user_id: submission.creator_id,
        type: notifType,
        title: notifTitle,
        message: notifMessage,
        related_id: submission_id,
        idempotency_key: `process-submission:${submission_id}:${notifType}`,
        status: "pending",
      });
      if (outboxError) {
        log.warn("failed to queue notification in outbox", { submission_id, detail: outboxError.message });
      }
    } catch (notifError) {
      log.warn("failed to queue notification", { submission_id, detail: notifError instanceof Error ? notifError.message : "unknown" });
    }

    log.info("successfully processed submission", { submission_id, earnings, views });

    return new Response(
      JSON.stringify({
        success: true,
        submission_id,
        views,
        likes,
        comments,
        earnings: earnings.toFixed(2),
        campaign_paused: false,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    // L-06: never return raw error details (Postgres/RPC internals) to the
    // caller — log them server-side and return a generic message.
    log.error("error processing submission", { detail: error instanceof Error ? error.message : "unknown" });
    return new Response(
      JSON.stringify({ error: "Submission processing failed" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
