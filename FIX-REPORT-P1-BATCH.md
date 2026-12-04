# P1 Design-Audit Fix Batch — Report

**Date:** 2026-12-04 (IST)
**Repo:** `virat12912-pixel/apex-clip-scale`, branch `main`
**Source dir:** `~/workspace/apex-site-fix` (NOT the old build `~/apex-clip-scale`)
**Live site:** https://amplifyclipping.lovable.app
**Live Supabase:** `ycvgjzbfsatzymqxbdpr` (Tokyo)

## Scope (Ramon-approved)

Fix P1-3, P1-5, P1-6, P1-8 from `DESIGN-AUDIT-OUR-SITE.md`, plus Ramon's own
P1-4 Earnings fix (parts 1-5, sent in five follow-up messages with screenshots).

Out of scope (not touched): P1-1 (plan to present first), P1-2 (skip), P1-7,
P0-1 (leave as is), P0-3 (not a bug), P0-4 (confirmed critical, not yet built),
required_links fail-open, F18 leaderboard ranking, hCaptcha, email code.

## Files changed

| File | Change |
|---|---|
| `src/lib/formatNumber.ts` | Added `formatCompactMoney()` (`"$" + formatCompactNumber(n)`) |
| `src/pages/AdminUserDetail.tsx` | P1-3: `min-w-0` + `truncate` on stat cells, earnings via `formatCompactMoney`, DollarSign dropped from earnings cell |
| `src/pages/AdminUserSubmissions.tsx` | P1-3: same treatment |
| `src/pages/ClientUserSubmissions.tsx` | P1-3: same treatment |
| `src/pages/Earnings.tsx` | P1-4 (all 5 parts, see below) |
| `src/index.css` | P1-5: darker destructive fill, lighter text tokens, override layer |
| `src/App.tsx` | P1-6: Sonner import + `<Sonner />` mount removed |
| `src/pages/MySubmissionClips.tsx` | P1-6: 2 Sonner calls migrated to Radix `use-toast` |
| `src/hooks/use-toast.ts` | P1-6: `TOAST_LIMIT` 1 -> 3, `TOAST_DURATION = 5000` |
| `src/components/ui/toast.tsx` | P1-6: ToastClose `opacity-0` -> `opacity-100` |
| `src/components/ui/sonner.tsx` | P1-6: DELETED (zero references remain in `src`) |
| `src/components/ui/dialog.tsx` | P1-8: DialogContent viewport margin |
| `src/pages/AdminFinalReviews.tsx` | P1-8: lightbox capped at viewport |
| `tests/unicornFrontendFixes.test.ts` | Earnings grid test updated (wallet grid deleted, see below) |

## P1-3 — Stat strips (mobile overflow)

Fixed 3-col strips in `AdminUserDetail.tsx`, `AdminUserSubmissions.tsx`,
`ClientUserSubmissions.tsx`: each cell got `min-w-0`, values got `truncate`
(views value wrapped in `<span className="truncate">`, Eye icon `shrink-0`),
earnings now renders via `formatCompactMoney()` (`$12.3K`, `$600`, `$0`)
instead of a raw `$12,345.67` that could wrap/clip at 390px.
Live check at 390px is a browser job (parent) — code-side, no value can
exceed the cell width now.

## P1-4 — Earnings (Ramon's fix, parts 1-5)

1. **Wallet boxes removed:** "Pending balance (wallet)" ($1138.78) and
   "Paid out (wallet)" ($0.00) deleted.
2. **Stat cards removed:** "Available" and "Processing" deleted. Only
   **Total Earnings** and **Pending** remain (grid `sm:grid-cols-2`,
   skeleton `Array(2)`, gated on `walletLoading || payoutsLoading` so no
   $0.00 flash while payouts load).
3. **Total Earnings = money actually paid:** sum of payouts with status
   `"paid"` only. Expected earnings from accepted views are NOT money paid.
4. **Pending = requested, still unpaid:** sum of payouts with status
   `"pending"` or `"approved"`. A payout is never in both: paying it moves
   it from Pending to Total Earnings. State machine implemented exactly:
   campaign ends -> final review submitted -> accepted -> payout requested
   (Pending) -> marked paid (moves to Total Earnings, Pending reduced).
5. **Page order:** Total Earnings card, Pending card, My Campaigns section,
   then the "Payment details required" panel BELOW My Campaigns — and only
   when payment details are missing (`!hasPaymentDetails()`); if details
   are added the panel does not appear at all.

**Live verification target (Management API SQL, 2026-12-04 ~11:08 IST):**
Ramon's `public.payouts` rows for user `91c1e19f-f622-4881-b0d5-ac2569c68af2`
(clipsmann0) are EMPTY (`[]`). Campaign G has $1138.78 expected earnings
but $0.00 paid. So after the fix Total Earnings must read **$0.00** and
Pending **$0.00**. (Browser check by parent.)

## P1-5 — Contrast (recomputed from the final built tokens)

| Pair | Ratio | WCAG AA |
|---|---|---|
| destructive-foreground (98%) on destructive fill (48%) | **4.66:1** | pass (>= 4.5) |
| primary-text (267 95% 78%) on background | **8.39:1** | pass |
| primary-text on card | **7.99:1** | pass |
| destructive-text (0 90% 70%) on background | **7.08:1** | pass |
| white on primary fill (buttons, unchanged 59%) | **5.21:1** | pass |

Changes: `--destructive` `0 84% 60%` -> `0 84% 48%` in `:root` and `.dark`;
new `--primary-text: 267 95% 78%` and `--destructive-text: 0 90% 70%` in both
blocks; `@layer utilities` override after `@tailwind utilities` re-points
`.text-primary` / `.text-destructive` (plus `hover:`, `focus:`,
`group-hover:`, `/60`, `/70`, `/80` variants) at the lighter text tokens.
Fills keep `--primary` (267 89% 59%) and the darkened `--destructive`.
A single token cannot satisfy both white-on-fill and text-on-dark (curves
cross at ~4.4), hence separate fill/text tokens.
Verified in the BUILT css (`dist/assets/index-CHA3oDK-.css`): every override
rule sits AFTER Tailwind's rule for the same selector, so the override wins
(plain `.text-primary` mine at char 55611 vs Tailwind 42797; hover mine
74929 vs 69723; group-hover last mine 81971 vs Tailwind 81026).

## P1-6 — One toast system

Sonner removed: `App.tsx` no longer mounts `<Sonner />`, `sonner.tsx`
deleted, zero `sonner`/`Sonner` references in `src`, zero matches in the
built bundle. Radix is the only system. `TOAST_LIMIT` 1 -> 3 with
stacking, `TOAST_DURATION = 5000` explicit, ToastClose `opacity-100`
(always visible, incl. touch). The 2 Sonner call sites in
`MySubmissionClips.tsx` migrated to Radix. Live two-toasts display is a
browser job (parent).

## P1-8 — Dialog viewport margin

`DialogContent`: `w-full max-w-lg ... sm:rounded-lg` ->
`w-full max-w-[calc(100vw-2rem)] ... rounded-lg sm:max-w-lg`
(1rem margin each side on mobile, 512px cap on desktop, rounded at all
widths). `AdminFinalReviews.tsx` lightbox: `max-w-3xl p-2 bg-card` ->
`max-w-[calc(100vw-2rem)] sm:max-w-3xl p-2 bg-card`. Other DialogContent
callers inherit the base cap via twMerge. AlertDialog left alone (separate
primitive, out of scope). Live 390px render is a browser job (parent).

## Checks

- `npx tsc -b`: **0 TS2304**; 6 pre-existing TS2345 (untouched, out of scope).
- `npx vitest run`: **135/135 pass**. (One test failed mid-batch:
  `unicornFrontendFixes.test.ts` "Earnings stat grids stack below sm"
  asserted the wallet-boxes grid string `grid grid-cols-1 sm:grid-cols-2
  gap-4 mb-6` — that grid was deleted per Ramon's P1-4 fix. Test updated
  to assert the stat-cards grid `grid grid-cols-1 sm:grid-cols-2 gap-4
  mb-8 stagger-enter` instead; same intent, new reality.)
- `npm run build`: clean. Bundle `dist/assets/index-fMUkE1fi.js`,
  md5 `0002fbf2ce0853ffde4f44daa9980e13`.
- Built bundle contains `max-w-[calc(100vw-2rem)]`, zero `sonner`,
  zero `Pending balance (wallet)` / `Paid out (wallet)`.

## Deploy

- GitHub commit SHA(s): _to fill after push_
- Lovable deployment ID: _to fill after deploy_
- Live bundle: _to fill after live verification_
