import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { formatCompactNumber, dedupeById } from "../src/lib/formatNumber";
import { mapErrorToUserMessage } from "../src/lib/errorMapping";
import { resolveCampaignImageUrl } from "../src/lib/campaignImage";
import { isTimeoutLikeError } from "../src/hooks/useSubmissions";

describe("formatCompactNumber (B-ADMIN-05)", () => {
  it("formats K/M/B/T and never emits a 7-digit M figure", () => {
    assert.equal(formatCompactNumber(999), "999");
    assert.equal(formatCompactNumber(1500), "1.5K");
    assert.equal(formatCompactNumber(1_000_000), "1M");
    assert.equal(formatCompactNumber(2_500_000), "2.5M");
    // The reported bug: ~1,000,011,400 views rendered "1000011.4M".
    assert.equal(formatCompactNumber(1_000_011_400), "1B");
    assert.equal(formatCompactNumber(1_234_567_890), "1.2B");
    assert.equal(formatCompactNumber(2_000_000_000_000), "2T");
    assert.equal(formatCompactNumber(0), "0");
  });
});

describe("dedupeById (B-ADMIN-06)", () => {
  it("drops a repeated id but keeps two rows that share a name", () => {
    const rows = [
      { id: "a", name: "QA-SEC-TEST-CAMPAIGN-2" },
      { id: "a", name: "QA-SEC-TEST-CAMPAIGN-2" },
      { id: "b", name: "QA-SEC-TEST-CAMPAIGN-2" },
    ];
    assert.deepEqual(dedupeById(rows), [rows[0], rows[2]]);
  });
});

describe("duplicate submission error (B-MED-01)", () => {
  it("maps the raw Postgres constraint to a clean message", () => {
    assert.equal(
      mapErrorToUserMessage({
        message:
          'duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"',
      }),
      "This clip was already submitted.",
    );
    assert.equal(
      mapErrorToUserMessage({
        code: "23505",
        message: 'duplicate key value violates unique constraint "other_constraint"',
      }),
      "This record already exists.",
    );
    // No database internals leak through in either case.
    assert.ok(
      !mapErrorToUserMessage({ message: 'duplicate key value violates unique constraint "x"' }).includes("constraint"),
    );
  });

  // FR-NEW-5: a duplicate final names the final, not the clip, and
  // never leaks the constraint name.
  it("maps a duplicate final submission to a clean message", () => {
    assert.equal(
      mapErrorToUserMessage({
        code: "23505",
        message:
          'duplicate key value violates unique constraint "final_submissions_user_id_campaign_id_key"',
      }),
      "This final was already submitted.",
    );
    assert.ok(
      !mapErrorToUserMessage({
        message:
          'duplicate key value violates unique constraint "final_submissions_user_id_campaign_id_key"',
      }).includes("constraint"),
    );
  });
});

describe("campaign image URL resolution (B-LOW-01)", () => {
  it("re-points old-project storage URLs at the live project", () => {
    assert.equal(
      resolveCampaignImageUrl(
        "https://htkcortbngtlkjkmgbca.supabase.co/storage/v1/object/public/campaign-images/x/1.jpg",
      ),
      "https://ycvgjzbfsatzymqxbdpr.supabase.co/storage/v1/object/public/campaign-images/x/1.jpg",
    );
    assert.equal(resolveCampaignImageUrl(null), null);
    assert.equal(
      resolveCampaignImageUrl("https://example.com/a.png"),
      "https://example.com/a.png",
    );
  });
});

describe("timeout detection (B-CRIT-01)", () => {
  it("recognises abort/timeout failures", () => {
    assert.equal(isTimeoutLikeError(new Error("The operation was aborted")), true);
    assert.equal(isTimeoutLikeError(new Error("Request timed out")), true);
    assert.equal(isTimeoutLikeError(new Error("Network error")), false);
  });
});
