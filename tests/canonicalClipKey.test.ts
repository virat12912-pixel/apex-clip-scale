// FRAUD-1: the canonical clip key must collapse every URL variant of one
// video to the same identity, in both TS copies (edge shared module and
// src/lib/urlValidation.ts) — and the SQL twin in the migration must carry
// the same rules (checked live by the fraud verification run).
import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalClipKey as edgeKey } from "../supabase/functions/_shared/normalize-clip-url.ts";
import { canonicalClipKey as webKey } from "../src/lib/urlValidation.ts";

const VECTORS: Array<[string, string, string]> = [
  // [url, platform, expected key]
  ["https://www.tiktok.com/@zachking/video/7714348533188463902", "tiktok", "tiktok:7714348533188463902"],
  ["https://www.tiktok.com/@zachking/video/7714348533188463902/", "tiktok", "tiktok:7714348533188463902"],
  ["https://www.tiktok.com/@zachking/video/7714348533188463902?lang=en", "tiktok", "tiktok:7714348533188463902"],
  ["https://www.tiktok.com/@ZachKing/video/7714348533188463902?is_from_webapp=1", "tiktok", "tiktok:7714348533188463902"],
  ["http://tiktok.com/@zachking/video/7714348533188463902", "tiktok", "tiktok:7714348533188463902"],
  ["https://WWW.TIKTOK.COM/@ZACHKING/VIDEO/7714348533188463902", "tiktok", "tiktok:7714348533188463902"],
  ["https://www.instagram.com/reel/DdJtD6nPUdh/", "instagram", "instagram:DdJtD6nPUdh"],
  ["https://instagram.com/p/ABC-def_123/?igshid=xyz", "instagram", "instagram:ABC-def_123"],
  ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s", "youtube", "youtube:dQw4w9WgXcQ"],
  ["https://youtu.be/dQw4w9WgXcQ?si=abc", "youtube", "youtube:dQw4w9WgXcQ"],
  ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube", "youtube:dQw4w9WgXcQ"],
  // No extractable ID: normalized-URL fallback (short links).
  ["https://vm.tiktok.com/ZMh123Ab/", "tiktok", "tiktok:url:vm.tiktok.com/ZMh123Ab"],
  ["https://vm.tiktok.com/ZMh123Ab?lang=en", "tiktok", "tiktok:url:vm.tiktok.com/ZMh123Ab"],
];

describe("canonicalClipKey (FRAUD-1)", () => {
  for (const [url, platform, expected] of VECTORS) {
    it(`${platform} ${url} -> ${expected}`, () => {
      assert.equal(edgeKey(url, platform), expected);
      assert.equal(webKey(url, platform), expected);
    });
  }

  it("returns null for empty input", () => {
    assert.equal(edgeKey("", "tiktok"), null);
    assert.equal(edgeKey(null, "tiktok"), null);
    assert.equal(webKey(undefined, "youtube"), null);
  });

  it("different videos get different keys", () => {
    assert.notEqual(
      edgeKey("https://www.tiktok.com/@a/video/111", "tiktok"),
      edgeKey("https://www.tiktok.com/@a/video/222", "tiktok"),
    );
  });
});

describe("unicorn fraud-money migration markers", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase", "migrations", "20261204010000_unicorn_fraud_money.sql"),
    "utf8",
  );

  it("defines the canonical key function and the clip_key column", () => {
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.canonical_clip_key\(/);
    assert.match(sql, /ADD COLUMN IF NOT EXISTS clip_key text/);
  });

  it("drives accepted spend off the UNION of submission creators and final users (I-DB-02)", () => {
    assert.match(
      sql,
      /campaign_accepted_spend[\s\S]*?UNION[\s\S]*?final_submissions/,
    );
  });

  it("keeps the remainder payable: paid campaign payouts no longer block the next one (UNI-BIZ-01)", () => {
    // The one-campaign unique index must stop including 'paid'.
    assert.match(
      sql,
      /CREATE UNIQUE INDEX payouts_one_campaign ON public\.payouts\(user_id, campaign_id\)\s+WHERE campaign_id IS NOT NULL AND status IN \('pending','approved'\)/,
    );
    // 42702 regression (2026-12-04): the global-eligibility subquery must
    // qualify sum(pay.amount) — the bare sum(amount) is ambiguous with
    // the function's `amount` variable and every global payout died with
    // the generic "Accounting operation failed".
    assert.match(sql, /coalesce\(sum\(pay\.amount\),0\) AS paid_sum/);
    assert.doesNotMatch(sql, /coalesce\(sum\(amount\),0\) AS paid_sum/);
  });

  it("requires a payment reference to mark a payout paid (A-ARCH-05)", () => {
    assert.match(sql, /ADD COLUMN IF NOT EXISTS payment_reference text/);
    assert.match(sql, /Payment reference is required to mark a payout paid/);
  });

  it("flags metrics spikes and logs every refresh (FRAUD-8)", () => {
    assert.match(sql, /metrics_spike/);
    assert.match(sql, /metrics_refresh/);
  });

  it("blocks silent direct moves of submissions and logs the attempt (FRAUD-3)", () => {
    assert.match(sql, /blocked_submission_write/);
  });

  it("maps a short final insert to a clean message (UNI-BIZ-04)", () => {
    assert.match(sql, /Please provide all three video links/);
  });
});
