# Payout Auto-Reference + Drop Verify Gate — Fix Report

**Date:** 2026-12-04 (IST)
**Repo:** `virat12912-pixel/apex-clip-scale`, branch `main`
**Source dir:** `~/workspace/apex-site-fix` (NOT the old build `~/apex-clip-scale`)
**Live site:** https://amplifyclipping.lovable.app
**Live Supabase:** `ycvgjzbfsatzymqxbdpr` (Tokyo)

## Scope (Ramon-approved, tapped "Yes, build it" 2026-12-04 ~13:41 IST)

Two payout-flow frictions Ramon hit as admin:

1. **Mark as Paid error on the user-detail page:** the Payouts tab in
   `AdminUserDetail.tsx` sent NO `payment_reference`, and the server
   (A-ARCH-05) refuses paid without one — "Payment reference is required
   to mark a payout paid". The main payouts page already had a reference
   input; the user-detail page was a second, unfixed Mark as Paid path.
2. **Verify gate on approve:** the same tab hid Approve/Reject behind
   payment verification ("Verify payment first" when
   `!user.payment_verified`). Ramon does not want both the verify gate
   AND the reference requirement.

**Decision (his):** keep the payment reference, but make it AUTOMATIC
so he never has to type it, and drop the verify-payment gate on approve.

## Auto reference format

`AMP-YYYYMMDD-XXXXXX` — `YYYYMMDD` is the payout's `created_at` date
(local date), `XXXXXX` is the first 6 characters of the payout id,
uppercased. Fully deterministic per payout, unique per payout.
Example: payout `90723315-...` requested 2026-12-04 →
`AMP-20261204-907233`.

The box comes pre-filled with the auto reference and stays editable:
Ramon can paste the real PayPal batch id / transaction hash over it.
If he clears the box, submit falls back to the auto reference — a paid
action never goes out empty.

## Files changed

| File | Change |
|---|---|
| `src/lib/paymentReference.ts` | NEW: `autoPaymentReference(payout)`, `effectivePaymentReference(typed, payout)` (typed value trimmed, else auto fallback, never empty) |
| `src/hooks/useProcessPayout.ts` | `ProcessPayoutInput` gains optional `paymentReference`; new exported `buildProcessPayoutBody()` includes `payment_reference` only when supplied, so approve/reject bodies are unchanged |
| `src/pages/AdminCampaignPayouts.tsx` | Reference Input pre-filled with `autoPaymentReference(payout)`; Mark Paid button enabled with the auto reference (empty-check removed); `handleMarkPaid` takes the payout row and uses `effectivePaymentReference` (no more "Payment reference required" toast branch) |
| `src/pages/AdminUserDetail.tsx` | Payouts tab: same auto-filled reference Input + Mark as Paid via the extended hook (sends `payment_reference`); verify gate removed — Approve/Reject render regardless of `payment_verified` (only a banned user still blocks action) |
| `tests/paymentReference.test.ts` | NEW: 14 tests (format, determinism, uniqueness, fallback, request body, gate removal) |
| `FIX-REPORT-PAYOUT-AUTO-REFERENCE.md` | This report |

## What was deliberately NOT changed

- **Server-side reference requirement** (`accounting-handler.ts`): the
  server still requires a non-empty `payment_reference` to mark a payout
  paid. The client now always supplies one (auto or pasted).
- **Approve/reject server logic:** untouched.
- **Verification as information:** the "Payment Unverified" badge, the
  Verify button on the user page, the "Verify Payment Method" button on
  the Payment tab, and the participant-card Verify Payment button on the
  payouts page all stay — they just no longer block any payout action.
- **Banned-user block:** a banned user still cannot be approved/rejected
  on the user-detail page. That gate is unrelated to verification.

## Checks

- `npx tsc -b`: **0 TS2304**; 6 pre-existing TS2345 (untouched, out of scope).
- `npx vitest run`: **191/191 pass** (177 before + 14 new).
- `npm run build`: clean. Main bundle `dist/assets/index-Beus9GA4.js`,
  md5 `23d0b7e9e627e0875820fb1421211468`. New chunk
  `dist/assets/paymentReference-CBl2xkiC.js`, md5
  `c2433227828453b4eeb8b021c422b350`, contains the `AMP-…` template with
  `id.slice(0,6).toUpperCase()`. "Verify payment first" is absent from
  the entire built output. "Mark as Paid" + "Payment reference" present
  in the AdminUserDetail chunk; `payment_reference` present in the
  AdminCampaignPayouts chunk.

## Deploy

- GitHub commit SHA(s): _pending_
- Lovable deployment ID: _pending_
- Live bundle: _pending_

## Still owed to a live browser pass (parent's job)

- Tap Mark as Paid on the $1000.00 approved payout (user-detail page):
  the reference box is pre-filled (AMP-20261204-…), one tap marks it
  paid, no typing.
- Same on the main payouts page: pre-filled reference, Mark Paid enabled.
- Approve a payout for a payment-unverified user: Approve/Reject buttons
  render and work with no verify step.
- Paste a real PayPal batch id over the auto reference and mark paid:
  the pasted value is what gets recorded.
