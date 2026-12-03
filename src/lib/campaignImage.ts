/**
 * Campaign banner image URLs (B-LOW-01).
 *
 * Verified 2026-12-03 via the public campaigns read: the live Eclipse
 * campaign still stores its image under the OLD project host
 * (`htkcortbngtlkjkmgbca.supabase.co/storage/v1/object/public/
 * campaign-images/...`), and that object 400s on BOTH the old host and
 * the new host at the same path — the F19 "copied to the new project"
 * fix did not land for this object. The stored URL is live data and is
 * NOT rewritten here; re-uploading the image (or correcting the row) is
 * still needed. What this module does is make the UI degrade gracefully
 * instead of rendering a broken grey block:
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
