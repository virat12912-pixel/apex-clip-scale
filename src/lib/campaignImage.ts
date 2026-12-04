/**
 * Campaign banner image URLs (B-LOW-01).
 *
 * Legacy rows can still store an image under the OLD project host
 * (`htkcortbngtlkjkmgbca.supabase.co/...`). The Wave 2 copy moved the
 * 6 live campaign images to the new project's bucket and every one
 * returns HTTP 200 there (verified live 2026-12-04); the stored URLs
 * are live data and are NOT rewritten here. What this module does is
 * make the UI degrade gracefully instead of rendering a broken grey
 * block:
 *
 * 1. `resolveCampaignImageUrl` re-points any old-project storage URL at
 *    the new project's bucket, so a copied object loads without a data
 *    fix.
 * 2. `CampaignImage` hides a failed image and renders a gradient
 *    placeholder with the campaign initial, so a missing object never
 *    shows as a broken image.
 */

export const OLD_SUPABASE_STORAGE_HOST = "htkcortbngtlkjkmgbca.supabase.co";
export const LIVE_SUPABASE_STORAGE_HOST = "ycvgjzbfsatzymqxbdpr.supabase.co";

export function resolveCampaignImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.includes(OLD_SUPABASE_STORAGE_HOST)) {
    return url.replace(OLD_SUPABASE_STORAGE_HOST, LIVE_SUPABASE_STORAGE_HOST);
  }
  return url;
}
