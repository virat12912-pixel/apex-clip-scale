import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const mig = (p: string) => readFileSync(join(root, "supabase", "migrations", p), "utf8");

// No auto-reopen (Ramon, 2026-12-04): an ended campaign stays ended.
// Rejecting a clip still reverses the budget, but must never flip a
// completed campaign back to active. Only a manual admin reopen may.
describe("no auto-reopen migration", () => {
  const sql = mig("20261204140000_no_auto_reopen_campaign.sql");

  it("redefines refresh_campaign_budget_status without the reopen branch", () => {
    assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.refresh_campaign_budget_status"));
    // The old UNI-BIZ-03 reopen branch must be gone from the new body:
    // no completed -> active flip, no clearing of budget_completed.
    assert.ok(!sql.includes("THEN 'active'::public.campaign_status"));
    assert.ok(!sql.includes("THEN false"));
  });

  it("still completes a campaign when spend reaches the budget", () => {
    assert.ok(sql.includes("WHEN v_spent >= v_total THEN 'completed'::public.campaign_status"));
    assert.ok(sql.includes("WHEN v_spent >= v_total THEN true"));
  });

  it("keeps the function locked down to service_role", () => {
    assert.ok(sql.includes("REVOKE ALL ON FUNCTION public.refresh_campaign_budget_status(uuid) FROM PUBLIC, anon, authenticated"));
    assert.ok(sql.includes("GRANT EXECUTE ON FUNCTION public.refresh_campaign_budget_status(uuid) TO service_role"));
  });

  it("clears budget_completed on a manual admin reopen via a trigger", () => {
    assert.ok(sql.includes("clear_budget_completed_on_manual_reopen"));
    assert.ok(sql.includes("BEFORE UPDATE ON public.campaigns"));
    assert.ok(sql.includes("NEW.budget_completed := false"));
  });
});
