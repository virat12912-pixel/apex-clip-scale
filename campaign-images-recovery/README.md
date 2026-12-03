# Campaign image recovery (U-HIGH-01) — 2026-12-03

## What happened

The enterprise audit recorded all 4 live campaign `image_url`s as dead
(`NoSuchKey` on the old project `htkcortbngtlkjkmgbca`). Re-checked
2026-12-03 ~12:55 IST, the old-project URLs return **HTTP 200 again**,
and the same objects also return 200 on the F19-target project
`okkdpeoykzkunkqiback`. Only the live project `ycvgjzbfsatzymqxbdpr`
still 400s (no copies there). The full object paths were recovered from
`~/workspace/apex-audit/fresh-dump-2026-12-01/campaigns.json`.

## Recovered bytes (downloaded from the old project, verified)

| Campaign | Object path in `campaign-images` | File here | Size | SHA-256 |
|---|---|---|---|---|
| Eclipse | `a59ac4e9-fe22-47e3-bcd6-3569de2b7258/1795244255359.jpg` | Eclipse.jpg | 767208 | 5bfc27129503c7ef0e40cafb7a0e22357f72a59d8920c8eb866f613dfe0824fb |
| She Viral | `a59ac4e9-fe22-47e3-bcd6-3569de2b7258/1772242474503.jpg` | SheViral.jpg | 507141 | 76fe949c75945d9e4599f74dc7555cf61faf6951bde19c3b6c816a922554a77f |
| Clip Gen | `a59ac4e9-fe22-47e3-bcd6-3569de2b7258/1790918850982.jpg` | ClipGen.jpg | 730435 | e9beeee11f79ec60fad41f4bb581987e5d6b0bc6780ddab67f56e9b068bdb6b8 |
| cs2 | `06989943-c179-4c4f-9875-c65142a121ae/1788320398214.jfif` | cs2.jfif | 153922 | 88f0fc199acafeaeabaad468e02ac58eeba7ca718dc7e234031216e695957c3a |
| Hh | `61b9c69a-52fe-48d6-8ecb-2ab511722394/1788321049945.jpg` | Hh.jpg | 393891 | f0c1a6807229c6a697265295bf8917fb593a432dfe6651f020d03be9b8e21b96 |
| Wrizz | `a59ac4e9-fe22-47e3-bcd6-3569de2b7258/1791588107049.webp` | Wrizz.webp | 28808 | c76e965422baaca5e604330a4dddcb444f77e08990adf5585ed50e7e01c1b3b7 |

Eclipse (767,208) and Wrizz (28,808) match the byte sizes F19 recorded
when it verified the copies — these are the same bytes.

## Still to do (needs a credential this agent does not have)

An anonymous upload to the live bucket is blocked by RLS
(`new row violates row-level security policy`), there is no Supabase CLI
on this VM, and the registered Supabase connector credential returns 401
on this project. So the copy + row update could NOT be completed here:

1. Upload the 6 files above to the live project's public
   `campaign-images` bucket **at the same object paths** (Supabase
   dashboard Storage upload, or `service_role` key + Storage API).
2. Update the 6 campaign rows' `image_url` to the live host:
   `https://ycvgjzbfsatzymqxbdpr.supabase.co/storage/v1/object/public/campaign-images/<path>`.
3. Verify each new URL returns HTTP 200.

## Why the image_urls were NOT nulled

The task allowed NULL only if the bytes were confirmed unrecoverable.
They are recovered (files above) and the stored old-project URLs
currently return 200, so NULLing would destroy working references.
Note the UI currently rewrites old-host URLs to the live host
(`src/lib/campaignImage.ts`) — until the copies land, campaigns show
the gradient fallback instead of the (currently working) old URLs.
That rewrite is the correct long-term direction and was left in place.

## UI side (done in code)

`CampaignImage` (onError → gradient + initial) is now wired on every
campaign-image render site, including `ClientSubmissions` (was a bare
`<img>`).
