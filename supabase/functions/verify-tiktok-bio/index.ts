import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, getOwnedSocialAccount, jsonResponse } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { checkRateLimitDb } from "../_shared/rate-limit-db.ts";
import { fetchProfileBioViaViewsScraper } from "../_shared/scraper-api.ts";

// Fetch TikTok bio through our own views-scraper API (Scrapling profile
// read — free, no provider key). FIRST in the ladder.
async function fetchBioViaViewsScraper(username: string): Promise<string | null> {
  const viaScraper = await fetchProfileBioViaViewsScraper("tiktok", username);
  if (viaScraper?.bio) console.log("Found bio via views-scraper");
  return viaScraper?.bio ?? null;
}

// Fetch TikTok bio using ReefAPI (the site's own key) — profile endpoint.
// 2 credits per call. Returns the profile bio (signature).
async function fetchBioViaReefAPI(username: string): Promise<string | null> {
  try {
    const apiKey = Deno.env.get("REEF_API_KEY");
    if (!apiKey) {
      console.log("REEF_API_KEY not configured, skipping ReefAPI");
      return null;
    }
    const cleanUsername = username.replace(/^@/, "");
    console.log("Fetching TikTok profile via ReefAPI:", cleanUsername);
    const response = await fetch("https://api.reefapi.com/tiktok/v1/user_profile", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "Accept": "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ username: cleanUsername }),
    });
    if (!response.ok) {
      console.error("ReefAPI error:", response.status);
      await response.text();
      return null;
    }
    const data = await response.json();
    const bio = data?.data?.bio ?? data?.data?.user?.signature ?? null;
    if (bio !== null && bio !== undefined) {
      console.log("Found bio via ReefAPI");
      return bio;
    }
    return null;
  } catch (error) {
    console.error("ReefAPI error:", error);
    return null;
  }
}

serve(async (req) => {
  const corsHeaders = corsHeadersForRequest(req);
  if (req.method === 'OPTIONS') {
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
    const userLimit = await checkRateLimitDb(auth.serviceClient, `verify-tiktok-bio:${auth.user.id}`, 10);
    if (!userLimit.allowed) {
      return jsonResponse({ success: false, error: "Rate limit exceeded. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(userLimit.retryAfterSeconds) });
    }
    const { account_id } = await req.json();
    const account = await getOwnedSocialAccount(auth.serviceClient, auth.user.id, account_id, "tiktok");
    if (!account) return jsonResponse({ success: false, error: "TikTok account was not found or is already verified" }, 400, corsHeaders);
    const accountLimit = await checkRateLimitDb(auth.serviceClient, `verify-tiktok-bio:${auth.user.id}:${account.id}`, 5);
    if (!accountLimit.allowed) {
      return jsonResponse({ success: false, error: "Rate limit exceeded for this account. Please wait a moment and try again." }, 429, { ...corsHeaders, "Retry-After": String(accountLimit.retryAfterSeconds) });
    }
    const cleanUsername = account.username.replace(/^@/, "").trim();
    if (!/^[A-Za-z0-9._]{1,24}$/.test(cleanUsername)) return jsonResponse({ success: false, error: "Invalid TikTok account" }, 400, corsHeaders);
    // FRAUD-2: a verified handle belongs to ONE creator. Check before any
    // bio fetch, so a second creator gets a fast 409 without burning
    // provider quota. The DB trigger guard_social_verified_unique is the
    // backstop for the verify race; an existing duplicate row (legacy
    // test data) is untouched by this check.
    const { data: alreadyVerified } = await auth.serviceClient
      .from("social_accounts")
      .select("id")
      .eq("platform", "tiktok")
      .ilike("username", cleanUsername)
      .eq("verified", true)
      .neq("user_id", auth.user.id)
      .limit(1)
      .maybeSingle();
    if (alreadyVerified) return jsonResponse({ success: false, error: "This account is already verified by another creator" }, 409, corsHeaders);
    console.log('Verifying TikTok bio for:', cleanUsername);

    // Check the verification code against EACH method's bio in order,
    // same as verify-instagram-bio: a code found in ANY method's bio
    // verifies the account; only fail with "code not found" once every
    // method's bio has been checked. Stop at the first match so we
    // don't spend extra provider credits.
    // LADDER IS SCRAPER-FIRST: our own scraper is free, so it runs
    // before ReefAPI. No request goes to any other scraper provider.
    const codeLower = account.verification_code.trim().toLocaleLowerCase();
    let fetchedAnyBio = false;
    let isVerified = false;
    const bioFetchers: Array<{ name: string; run: () => Promise<string | null> }> = [
      { name: "views-scraper", run: () => fetchBioViaViewsScraper(cleanUsername) },
      { name: "ReefAPI", run: () => fetchBioViaReefAPI(cleanUsername) },
    ];
    for (const fetcher of bioFetchers) {
      const bio = await fetcher.run();
      if (bio === null) continue;
      fetchedAnyBio = true;
      if (bio.toLocaleLowerCase().includes(codeLower)) {
        console.log(`Verification code found in bio via ${fetcher.name}`);
        isVerified = true;
        break;
      }
      console.log(`Verification code not in bio via ${fetcher.name}, trying next method`);
    }

    if (!fetchedAnyBio) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Could not fetch TikTok profile. Please make sure the username is correct and try again.',
          error_code: 'fetch_failed'
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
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
        .eq("platform", "tiktok")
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
          ? 'Verification successful! Code found in bio.'
          : `Code ${account.verification_code} not found in bio. Please add this exact code to your TikTok bio and try again.`
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Error in verify-tiktok-bio:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
