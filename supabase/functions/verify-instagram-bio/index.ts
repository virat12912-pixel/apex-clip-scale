import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authenticateRequest, getOwnedSocialAccount, jsonResponse } from "../_shared/security.ts";
import { corsHeadersForRequest } from "../_shared/cors.ts";
import { fetchProfileViaViewsScraper } from "../_shared/scraper-api.ts";

function normalizeInstagramUsername(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .trim();
}

// Fetch Instagram bio using Apify (primary)
async function fetchBioViaApify(username: string): Promise<string | null> {
  const token = Deno.env.get('APIFY_API_TOKEN');
  if (!token) {
    console.log('APIFY_API_TOKEN not configured, skipping Apify');
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);

  try {
    console.log('Fetching Instagram profile via Apify:', username);
    const response = await fetch(
      'https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items?timeout=90',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ usernames: [username] }),
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      const body = await response.text();
      console.error(`Apify error [${response.status}]: ${body.slice(0, 400)}`);
      return null;
    }

    const items = await response.json();
    const item = Array.isArray(items) ? items[0] : null;
    if (!item) {
      console.error('Apify returned no profile items for', username);
      return null;
    }
    if (item.error) {
      console.error('Apify profile error:', item.error, item.errorDescription || '');
      return null;
    }

    const bio = item.biography ?? null;
    if (bio !== null) console.log('Found bio via Apify');
    return bio;
  } catch (error) {
    console.error('Apify request failed:', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// Fetch Instagram bio using SocialCrawl (1 credit per call)
async function fetchBioViaSocialCrawl(username: string): Promise<string | null> {
  const apiKey = Deno.env.get('SOCIALCRAWL_API_KEY');
  if (!apiKey) {
    console.log('SOCIALCRAWL_API_KEY not configured, skipping SocialCrawl');
    return null;
  }

  try {
    const cleanUsername = username.replace(/^@/, '');
    console.log('Fetching Instagram profile via SocialCrawl:', cleanUsername);
    const response = await fetch(
      `https://www.socialcrawl.dev/v1/instagram/profile?handle=${encodeURIComponent(cleanUsername)}`,
      {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
      },
    );

    if (!response.ok) {
      console.error('SocialCrawl error:', response.status);
      await response.text();
      return null;
    }

    const data = await response.json();
    const bio = data?.data?.author?.bio ?? null;
    if (bio !== null) console.log('Found bio via SocialCrawl');
    return bio;
  } catch (error) {
    console.error('SocialCrawl request failed:', error);
    return null;
  }
}

// Fetch Instagram bio using Scrape Creators API (fallback)

async function fetchInstagramBio(username: string): Promise<string | null> {
  try {
    const apiKey = Deno.env.get('SCRAPE_CREATORS_API_KEY');
    if (!apiKey) return null;
    const cleanUsername = username.replace(/^@/, '');
    const apiUrl = `https://api.scrapecreators.com/v1/instagram/profile?username=${encodeURIComponent(cleanUsername)}`;
    
    console.log('Fetching Instagram profile via Scrape Creators API:', cleanUsername);

    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
      },
    });

    if (!response.ok) {
      console.error('Scrape Creators API error:', response.status);
      const errorText = await response.text();
      console.error('Error response:', errorText);
      
      if (response.status === 429) {
        return null;
      }
      
      return null;
    }

    const data = await response.json();
    const bio = data?.data?.user?.biography || data?.data?.biography || null;
    
    if (bio !== null && bio !== undefined) {
      console.log('Found bio via Scrape Creators API');
      return bio;
    }

    return null;
  } catch (error) {
    console.error('Scrape Creators API error:', error);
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
    const { account_id } = await req.json();
    const account = await getOwnedSocialAccount(auth.serviceClient, auth.user.id, account_id, "instagram");
    if (!account) return jsonResponse({ success: false, error: "Instagram account was not found or is already verified" }, 400, corsHeaders);
    const cleanUsername = normalizeInstagramUsername(account.username);
    const cleanCode = account.verification_code.trim();
    if (!/^[A-Za-z0-9._]{1,30}$/.test(cleanUsername)) return jsonResponse({ success: false, error: "Invalid Instagram account" }, 400, corsHeaders);
    
    console.log('Verifying Instagram bio for:', cleanUsername);

    // Check the verification code against EACH method's bio in order.
    // Provider caches (e.g. SocialCrawl caches profiles for 900s) can
    // serve a STALE bio right after the user updated theirs, so a code
    // that is live in the bio may be missing from the first bio we get.
    // A code found in ANY method's bio verifies the account; only fail
    // with "code not found" once every method's bio has been checked.
    // Stop at the first match so we don't spend extra provider credits.
    const codeLower = cleanCode.toLocaleLowerCase();
    let fetchedAnyBio = false;
    let isVerified = false;
    const bioFetchers: Array<{ name: string; run: () => Promise<string | null> }> = [
      { name: "Apify", run: () => fetchBioViaApify(cleanUsername) },
      { name: "SocialCrawl", run: () => fetchBioViaSocialCrawl(cleanUsername) },
      { name: "ScrapeCreators", run: () => fetchInstagramBio(cleanUsername) },
      // Our own views-scraper API: it reads the profile bio text with its
      // browser (no provider key needed). Same ladder as the fetch
      // functions — the bio text is what the code check below searches.
      {
        name: "views-scraper",
        run: async () => {
          const viaScraper = await fetchProfileViaViewsScraper(cleanUsername);
          return viaScraper?.bio ?? null;
        },
      },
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
          error: 'Could not fetch Instagram profile. Please make sure the username is correct and try again.',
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
        .eq("platform", "instagram")
        .eq("verified", false)
        .select("id")
        .maybeSingle();
      if (markError || !marked) {
        console.error("Failed to mark social account verified:", markError);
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
          : 'Verification code not found in bio. Please add it and try again.'
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Error in verify-instagram-bio:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
