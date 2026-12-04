// Static regression guards for the SQL fixes (B-05, B-15, B-18). These do
// not run a database — they fail if a later edit reverts the fix in the
// migration files. Live application is verified by the DB agent's gate.
import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function readSql(name: string): string {
  return readFileSync(join(process.cwd(), "supabase", name), "utf8");
}

describe("accounting SQL fixes (B-05, B-15)", () => {
  // A-ARCH-07 (2026-12-04): the accounting migration was moved from
  // supabase/pending-migrations/ into supabase/migrations/ (applied
  // live; content unchanged).
  const pending = readSql("migrations/20261108020000_atomic_accounting.sql");

  it("reconciles spent_budget through one helper used by all three RPCs", () => {
    assert.match(
      pending,
      /CREATE OR REPLACE FUNCTION public\.campaign_accepted_spend\(p_campaign uuid\)/,
    );
    // No remaining raw submissions-sum recompute of campaign spend.
    assert.equal(
      (pending.match(/SELECT coalesce\(sum\(earnings\),0\) INTO (spent|resulting|campaign_spent)/g) ?? []).length,
      0,
    );
    assert.equal(
      (pending.match(/public\.campaign_accepted_spend\(/g) ?? []).length >= 4,
      true,
    );
    assert.equal(pending.includes("intentionally diverges"), false);
  });

  it("review-final accepts admin OR platform_admin", () => {
    assert.match(
      pending,
      /accounting_review_final[\s\S]*?has_role\(auth\.uid\(\),'platform_admin'\)/,
    );
  });
});

describe("idempotency scoping (B-18)", () => {
  const migration = readSql(
    "migrations/20261201080005_fix_b18_scope_idempotency_keys.sql",
  );

  it("scopes the unique index and the RPC replay lookup per user", () => {
    assert.match(
      migration,
      /CREATE UNIQUE INDEX balance_transactions_idempotency_key_uidx\s+ON public\.balance_transactions \(user_id, idempotency_key\)/,
    );
    assert.match(
      migration,
      /WHERE idempotency_key = p_idempotency_key AND user_id = p_user_id/,
    );
    assert.match(migration, /DROP INDEX IF EXISTS public\.balance_transactions_idempotency_key_uidx/);
  });
});

describe("reserved-budget release (B-04)", () => {
  const migration = readSql(
    "migrations/20261201080010_fix_b04_release_campaign_reservation.sql",
  );

  it("releases the reservation on completion and on delete, with a backfill", () => {
    assert.match(
      migration,
      /CREATE OR REPLACE FUNCTION public\.release_campaign_reservation\(\) RETURNS trigger/,
    );
    assert.match(
      migration,
      /AFTER UPDATE OF status ON public\.campaigns/,
    );
    assert.match(
      migration,
      /BEFORE DELETE ON public\.campaigns/,
    );
    // Only on the transition INTO 'completed'.
    assert.match(
      migration,
      /NEW\.status = 'completed' AND OLD\.status IS DISTINCT FROM 'completed'/,
    );
    // Release is capped at the recorded pending_spend so the books balance.
    assert.match(
      migration,
      /release_total := least\(release_total, v_campaign\.total_budget\)/,
    );
    // Spend is read through the shared accepted-spend helper.
    assert.match(migration, /campaign_accepted_spend\(v_campaign\.id\)/);
    // One-time backfill for already-completed campaigns.
    assert.match(migration, /Backfill \(B-04\)/);
  });
});

describe("edge-function auth CI check (B-12)", () => {
  it("passes on the current tree", async () => {
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync("node", ["scripts/check-edge-auth.mjs"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    assert.match(out, /Edge-function auth check passed for \d+ functions/);
  });
});
