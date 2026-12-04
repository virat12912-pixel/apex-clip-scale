import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  autoPaymentReference,
  effectivePaymentReference,
} from "../src/lib/paymentReference";
import { buildProcessPayoutBody } from "../src/hooks/useProcessPayout";

const root = process.cwd();
const src = (p: string) => readFileSync(join(root, "src", p), "utf8");

// Local noon on 2026-12-04, so the local date is Dec 4 in every timezone.
const createdAt = new Date(2026, 11, 4, 12, 0, 0).toISOString();
const payout = { id: "90723315-6d6f-4d94-91a1-d06e04c54270", created_at: createdAt };

describe("auto payment reference", () => {
  it("formats as AMP-YYYYMMDD-XXXXXX from the payout date and id", () => {
    assert.equal(autoPaymentReference(payout), "AMP-20261204-907233");
  });

  it("is deterministic for the same payout", () => {
    assert.equal(
      autoPaymentReference(payout),
      autoPaymentReference({ ...payout }),
    );
  });

  it("differs between payouts (different id, same date)", () => {
    assert.notEqual(
      autoPaymentReference(payout),
      autoPaymentReference({
        id: "1c917b00-6d29-4fe2-b6e3-5dd2aa9e24e4",
        created_at: createdAt,
      }),
    );
  });

  it("differs between payouts (same id, different date)", () => {
    assert.notEqual(
      autoPaymentReference(payout),
      autoPaymentReference({
        id: payout.id,
        created_at: new Date(2026, 11, 5, 12, 0, 0).toISOString(),
      }),
    );
  });

  it("uppercases the id suffix", () => {
    assert.equal(
      autoPaymentReference({
        id: "abcdef-1234-5678-90ab-cdef12345678",
        created_at: createdAt,
      }),
      "AMP-20261204-ABCDEF",
    );
  });
});

describe("effective payment reference", () => {
  it("uses what the admin typed, trimmed", () => {
    assert.equal(
      effectivePaymentReference("  PAYPAL-BATCH-99  ", payout),
      "PAYPAL-BATCH-99",
    );
  });

  it("falls back to the auto reference when the box is cleared", () => {
    assert.equal(effectivePaymentReference("", payout), "AMP-20261204-907233");
    assert.equal(
      effectivePaymentReference("   ", payout),
      "AMP-20261204-907233",
    );
    assert.equal(
      effectivePaymentReference(undefined, payout),
      "AMP-20261204-907233",
    );
  });

  it("never returns an empty string", () => {
    assert.ok(effectivePaymentReference("", payout).length > 0);
    assert.ok(effectivePaymentReference(undefined, payout).length > 0);
  });
});

describe("process-payout request body", () => {
  it("sends payment_reference when marking paid", () => {
    assert.deepEqual(
      buildProcessPayoutBody({
        payoutId: payout.id,
        action: "paid",
        paymentReference: "AMP-20261204-907233",
      }),
      {
        payout_id: payout.id,
        action: "paid",
        payment_reference: "AMP-20261204-907233",
      },
    );
  });

  it("omits payment_reference for approve and reject", () => {
    assert.deepEqual(
      buildProcessPayoutBody({ payoutId: payout.id, action: "approve" }),
      { payout_id: payout.id, action: "approve" },
    );
    assert.deepEqual(
      buildProcessPayoutBody({ payoutId: payout.id, action: "reject" }),
      { payout_id: payout.id, action: "reject" },
    );
  });

  it("omits payment_reference for paid without one (server then refuses)", () => {
    assert.deepEqual(
      buildProcessPayoutBody({ payoutId: payout.id, action: "paid" }),
      { payout_id: payout.id, action: "paid" },
    );
  });
});

describe("verify gate dropped on the user-detail payouts tab", () => {
  it("no longer blocks Approve behind payment verification", () => {
    const detail = src("pages/AdminUserDetail.tsx");
    assert.ok(
      !detail.includes("Verify payment first"),
      "\"Verify payment first\" gate is still present",
    );
  });

  it("keeps verification visible as information only", () => {
    const detail = src("pages/AdminUserDetail.tsx");
    assert.ok(detail.includes("Payment Unverified"), "unverified badge gone");
    assert.ok(detail.includes("Verify Payment Method"), "verify button gone");
  });

  it("both payout pages use the auto reference", () => {
    assert.ok(
      src("pages/AdminUserDetail.tsx").includes("autoPaymentReference"),
      "user detail does not use the auto reference",
    );
    assert.ok(
      src("pages/AdminCampaignPayouts.tsx").includes("autoPaymentReference"),
      "payouts list does not use the auto reference",
    );
  });
});
