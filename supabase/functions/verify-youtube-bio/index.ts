import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, getOwnedSocialAccount, jsonResponse } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { checkRateLimitDb } from "../_shared/rate-limit-db.ts";
import { fetchProfileBioViaViewsScraper } from "../_shared/scraper-api.ts";

// Fetch YouTube channel description through our own views-scraper API.
// FIRST in the ladder. The scraper cannot read channel descriptions
// (yt-dlp is bot-blocked for YouTube on its host and Scrapling does not
// serve channel bios), so it fails fast and returns null — the caller
// then falls through to the YouTube Data API. The call is still made:
// scraper-first is the rule, and a fast null costs nothing.
async function fetchDescriptionViaViewsScraper(username: string): Promise<string | null> {
  const viaScraper = await fetchProfileBioViaViewsScraper("youtube", username);
  if (viaScraper?.bio) console.log("Found description via views-scraper");
  return viaScraper?.bio ?? null;
}

// Fetch YouTube channel description via the official YouTube Data API
// (free quota, not billed per call). Resolves the stored account name
// to a channel: a UC… id goes by `id`, a handle by `forHandle`, anything
// else falls back to the legacy `forUsername` lookup.
async function fetchDescriptionViaYouTubeApi(username: string): Promise<string | null> {
  try {
    const apiKey = Deno.env.get("YOUTUBE_API_KEY");
    if (!apiKey) {
      console.log("YOUTUBE_API_KEY not configured, skipping YouTube Data API");
      return null;
    }
    const clean = username.replace(/^@/, "").trim();
    const attempts: Array<{ label: string; query: string }> = [];
    if (/^UC[0-9A-Za-z_-]{22}$/.test(clean)) {
      attempts.push({ label: "id", query: `id=${encodeURIComponent(clean)}` });
    }
    attempts.push({ label: "forHandle", query: `forHandle=${encodeURIComponent("@" + clean)}` });
    attempts.push({ label: "forUsername", query: `forUsername=${encodeURIComponent(clean)}` });
    for (const attempt of attempts) {
      console.log(`Fetching YouTube channel via Data API (${attempt.label}):`, clean);
      const response = await fetch(
        `https://www.googleapis.com/youtube/v3/channels?part=snippet&${attempt.query}&key=${apiKey}`,
        { method: "GET" },
      );
      if (!response.ok) {
        console.error(`YouTube Data API error [${attempt.label}]:`, response.status);
        await response.text();
        continue;
      }
      const data = await response.json();
      const item = data?.items?.[0];
      if (!item) continue;
      const description = item?.snippet?.description ?? null;
      if (description !== null && description !== undefined) {
        console.log(`Found description via YouTube Data API (${attempt.label})`);
        return description;
      }
      return null;
    }
    return null;
  } catch (error) {
    console.error("YouTube Data API error:", error);
    return null;
  }
}

serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await authenticateRequest(req);
    if (!auth) return jsonResponse({ success: false, error: "Unauthorized" }, 401, corsHeaders);
    // M-27: banned callers cannot verify accounts.
    if (auth.banned) return jsonResponse({ success: false, error: "This account is banned" }, 403, corsHeaders);
    // V2: DB-backed per-user rate limit (enforced in Postgres, so it
    // holds across instances and under concurrency) with a stricter cap:
    // each verify burns a full scraper/provider profile read, so 10/min
    // per user and 5/min per account bound the quota burn.
    const userLimit = await checkRateLimitDb(auth.serviceClient, `verify-youtube-bio:${auth.user.id}`, 10);
    if (!userLimit.allowed) {
      return jsonResponse({ success: false, error: "Rate limit exceeded. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(userLimit.retryAfterSeconds) });
    }
    const { account_id } = await req.json();
    const account = await getOwnedSocialAccount(auth.serviceClient, auth.user.id, account_id, "youtube");
    if (!account) return jsonResponse({ success: false, error: "YouTube account was not found or is already verified" }, 400, corsHeaders);
    const accountLimit = await checkRateLimitDb(auth.serviceClient, `verify-youtube-bio:${auth.user.id}:${account.id}`, 5);
    if (!accountLimit.allowed) {
      return jsonResponse({ success: false, error: "Rate limit exceeded for this account. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(accountLimit.retryAfterSeconds) });
    }
    const rawUsername = account.username.replace(/^@/, "").trim();

    // Handle different YouTube URL formats: a full URL stores the
    // channel id / handle; a plain handle or id is used as-is.
    let cleanUsername = rawUsername;
    if (cleanUsername.includes("youtube.com") || cleanUsername.includes("youtu.be")) {
      const urlMatch = cleanUsername.match(/(?:youtube\.com\/(?:c\/|channel\/|user\/|@))([^/\s]+)/);
      if (urlMatch) cleanUsername = urlMatch[1];
    }
    // FRAUD-2: a verified handle belongs to ONE creator. Check before any
    // description fetch, so a second creator gets a fast 409 without
    // burning provider quota. The DB trigger
    // guard_social_verified_unique is the backstop for the verify race;
    // an existing duplicate row (legacy test data) is untouched by this
    // check.
    const { data: alreadyVerified } = await auth.serviceClient
      .from("social_accounts")
      .select("id")
      .eq("platform", "youtube")
      .ilike("username", cleanUsername)
      .eq("verified", true)
      .neq("user_id", auth.user.id)
      .limit(1)
      .maybeSingle();
    if (alreadyVerified) return jsonResponse({ success: false, error: "This account is already verified by another creator" }, 409, corsHeaders);
    console.log("Verifying YouTube channel for:", cleanUsername);

    // Check the verification code against EACH method's description in
    // order, same as verify-instagram-bio / verify-tiktok-bio: a code
    // found in ANY method's description verifies the account; only fail
    // with "code not found" once every method's description has been
    // checked. Stop at the first match.
    // LADDER IS SCRAPER-FIRST: our own scraper is free, so it runs
    // before the YouTube Data API. No request goes to any other
    // scraper provider.
    const codeLower = account.verification_code.trim().toLocaleLowerCase();
    let fetchedAnyDescription = false;
    let isVerified = false;
    const descriptionFetchers: Array<{ name: string; run: () => Promise<string | null> }> = [
      { name: "views-scraper", run: () => fetchDescriptionViaViewsScraper(cleanUsername) },
      { name: "YouTube Data API", run: () => fetchDescriptionViaYouTubeApi(cleanUsername) },
    ];
    for (const fetcher of descriptionFetchers) {
      const description = await fetcher.run();
      if (description === null) continue;
      fetchedAnyDescription = true;
      if (description.toLocaleLowerCase().includes(codeLower)) {
        console.log(`Verification code found in description via ${fetcher.name}`);
        isVerified = true;
        break;
      }
      console.log(`Verification code not in description via ${fetcher.name}, trying next method`);
    }

    if (!fetchedAnyDescription) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Could not fetch YouTube channel. Please make sure the channel name or handle is correct and try again.",
          error_code: "fetch_failed"
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // C-02: the verdict is written server-side, only on success, via the
    // service-role client. The frontend must no longer write `verified`
    // itself (a DB trigger rejects client writes); this is the only writer.
    if (isVerified) {
      const { data: marked, error: markError } = await auth.serviceClient
        .from("social_accounts")
        .update({ verified: true, verified_at: new Date().toISOString() })
        .eq("id", account.id)
        .eq("user_id", auth.user.id)
        .eq("platform", "youtube")
        .eq("verified", false)
        .select("id")
        .maybeSingle();
      if (markError || !marked) {
        console.error("Failed to mark social account verified:", markError);
        // FRAUD-2 race: another creator verified this handle between the
        // pre-check above and this UPDATE — the DB trigger
        // guard_social_verified_unique blocked it. Report the same 409.
        if (markError?.message?.includes("already verified by another creator")) {
          return jsonResponse({ success: false, error: "This account is already verified by another creator" }, 409, corsHeaders);
        }
        return new Response(
          JSON.stringify({ success: false, error: "Verification succeeded but could not be recorded. Please try again." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        verified: isVerified,
        bio: undefined,
        message: isVerified
          ? "Verification successful! Code found in channel description."
          : `Code ${account.verification_code} not found in channel description. Please add this exact code to your YouTube channel's About section and try again.`,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: unknown) {
    console.error("Error in verify-youtube-bio:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
