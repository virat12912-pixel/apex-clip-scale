import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unverifiedAuthorMessage, formatSubmitSummary } from "../src/lib/submitMessages";
import { mapErrorToUserMessage } from "../src/lib/errorMapping";
import { readNotOwned, readFunctionErrorBody } from "../src/hooks/useSubmissions";

const root = process.cwd();
const src = (p: string) => readFileSync(join(root, "src", p), "utf8");

// Ownership message — Ramon's exact spec (2026-12-04): names the clip's
// real author account and tells the creator to verify it.
describe("unverifiedAuthorMessage", () => {
  it("names the clip's author handle and the Social Accounts step", () => {
    assert.equal(
      unverifiedAuthorMessage("scene.archivee"),
      "This video is from @scene.archivee. You haven't verified this account yet. Please verify it in Social Accounts to submit it.",
    );
  });

  it("strips a leading @ instead of doubling it", () => {
    assert.ok(unverifiedAuthorMessage("@someone").startsWith("This video is from @someone."));
  });

  it("never invents a handle when the author is unknown", () => {
    const msg = unverifiedAuthorMessage(null);
    assert.equal(
      msg,
      "This video is from an account you haven't verified yet. Please verify it in Social Accounts to submit it.",
    );
    assert.ok(!msg.includes("@"));
  });
});

// Summary grammar — "1 needs attention", not "1 need attention".
describe("formatSubmitSummary", () => {
  it("uses correct agreement for 0/1 and plural counts", () => {
    assert.equal(formatSubmitSummary(0, 1).title, "0 clips submitted, 1 needs attention");
    assert.equal(formatSubmitSummary(1, 1).title, "1 clip submitted, 1 needs attention");
    assert.equal(formatSubmitSummary(2, 3).title, "2 clips submitted, 3 need attention");
    assert.equal(formatSubmitSummary(1, 0).title, "Clips submitted!");
  });
});

// Double-mapping guard — the submit flow maps a raw error to a friendly
// message, wraps it ("Could not save <url>: <friendly> ...") and throws,
// and the UI maps the thrown error AGAIN. The friendly text must survive
// the second mapping instead of collapsing to the generic banner.
describe("mapErrorToUserMessage double-mapping guard", () => {
  it("returns the specific duplicate message for a wrapped friendly message", () => {
    assert.equal(
      mapErrorToUserMessage({
        message:
          "Could not save https://www.instagram.com/reel/DfmahqMvLej/: This clip was already submitted. Please try again — do not resubmit the clips that already went through.",
      }),
      "This clip was already submitted.",
    );
  });

  it("returns the specific duplicate message for a process 409 phrase", () => {
    assert.equal(
      mapErrorToUserMessage({ message: "This clip has already been processed" }),
      "This clip was already submitted.",
    );
  });

  it("extracts the ownership sentence out of a wrapped message", () => {
    assert.equal(
      mapErrorToUserMessage({
        message:
          "Could not save https://www.instagram.com/reel/DfrnmB0o2cR/: This video is from @scene.archivee. You haven't verified this account yet. Please verify it in Social Accounts to submit it. Please try again.",
      }),
      "This video is from @scene.archivee. You haven't verified this account yet. Please verify it in Social Accounts to submit it. Please try again.",
    );
  });

  it("still maps the raw Postgres constraint without leaking it", () => {
    assert.equal(
      mapErrorToUserMessage({
        message:
          'duplicate key value violates unique constraint "submissions_one_active_clip_per_creator"',
      }),
      "This clip was already submitted.",
    );
  });
});

// The fetch functions carry the ownership rejection as 403 + JSON body
// { error_code: "not_owned", author }. The hook must read it (and never
// retry it) instead of treating it as a generic fetch failure.
describe("readNotOwned / readFunctionErrorBody", () => {
  it("reads a not_owned body out of a 403 invoke response", async () => {
    const response = new Response(
      JSON.stringify({
        success: false,
        error: "The video must belong to one of your verified Instagram accounts",
        error_code: "not_owned",
        author: "scene.archivee",
      }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
    assert.deepEqual(await readNotOwned(null, response), { author: "scene.archivee" });
    assert.equal(
      (await readFunctionErrorBody(response))?.error,
      "The video must belong to one of your verified Instagram accounts",
    );
  });

  it("reads a not_owned body out of an already-parsed 200 payload", async () => {
    assert.deepEqual(
      await readNotOwned({ success: false, error_code: "not_owned", author: "someone" }, null),
      { author: "someone" },
    );
  });

  it("returns null for any other failure (no false ownership flag)", async () => {
    assert.equal(
      await readNotOwned({ success: false, error_code: "scrape_failed" }, null),
      null,
    );
    const response = new Response(JSON.stringify({ error: "boom" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(await readNotOwned(null, response), null);
    assert.equal(await readFunctionErrorBody(undefined), null);
    assert.equal(await readFunctionErrorBody(null), null);
  });
});

// No-save ordering (validate-before-insert) — the fetch and every
// validation check run before any insert happens; the only inserts are
// after validation passes, or when the fetch itself failed.
describe("no-save ordering (useSubmissions)", () => {
  it("fetches before inserting and inserts only via the helper", () => {
    const hook = src("hooks/useSubmissions.ts");
    // The per-clip loop fetches first (no submission id exists yet).
    assert.ok(hook.includes("Fetch FIRST (no submission id"));
    // No direct .insert( remains in the create loop — inserts go through
    // the helper, which is only called after validation or on fetch failure.
    assert.ok(!hook.includes('.from("submissions")\n          .insert(insertRow)'));
    assert.ok(hook.includes("const insertPendingRow = async ()"));
    // Validation failures carry their specific message and no save.
    assert.ok(hook.includes("NO-SAVE: below min_views is a validation failure"));
    assert.ok(hook.includes("NO-SAVE: unverified author"));
    assert.ok(hook.includes("NO-SAVE: caption rule failure"));
    assert.ok(hook.includes("NO-SAVE: bio-link rule failure"));
    // The ownership 403 is never retried.
    assert.ok(hook.includes("ownershipFailed"));
  });

  it("the submit summary uses the shared helper (correct grammar)", () => {
    const page = src("pages/CampaignDetail.tsx");
    assert.ok(page.includes("formatSubmitSummary(okCount, failCount)"));
    assert.ok(!page.includes("need attention`"), "old 'need attention' title is back");
  });
});

// Mobile overflow — regression guards for the root causes found on
// Ramon's phone (2026-12-04).
describe("mobile overflow root causes", () => {
  it("the required bio-link URL can break inside its flex row", () => {
    const page = src("pages/CampaignDetail.tsx");
    assert.ok(page.includes('className="min-w-0 break-all"'), "bio-link span lost min-w-0 break-all");
    assert.ok(page.includes("flex flex-wrap gap-2"), "platform selector no longer wraps");
    assert.ok(page.includes("min-w-0 flex-1"), "clip URL input lost its shrink");
    assert.ok(page.includes("whitespace-normal h-auto min-h-10"), "submit button is nowrap again");
  });

  it("useIsMobile reads the width on first render (no docked-sidebar flash)", () => {
    const hook = src("hooks/use-mobile.tsx");
    assert.ok(!hook.includes("useState<boolean | undefined>(undefined)"));
    assert.ok(hook.includes("window.innerWidth < MOBILE_BREAKPOINT"));
  });

  it("the admin refresh select cannot size the page past the viewport", () => {
    const admin = src("pages/AdminDashboard.tsx");
    assert.ok(admin.includes("w-full sm:w-auto min-w-0 max-w-full"), "refresh select lost its width cap");
    // Recent activity is two columns only when the content is wide.
    assert.ok(admin.includes('grid lg:grid-cols-2 gap-6'), "recent activity is 2-col too early again");
    assert.ok(admin.includes('className="text-sm font-medium break-all"'), "creator names can overflow again");
  });
});
