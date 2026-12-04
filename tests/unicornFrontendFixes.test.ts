import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const src = (p: string) => readFileSync(join(root, "src", p), "utf8");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".tsx") || p.endsWith(".ts")) out.push(p);
  }
  return out;
}

// U-LOW-08: hero stats were hardcoded marketing claims with no live
// source. They must not come back as invented numbers.
describe("hero stats (U-LOW-08)", () => {
  it("contains no hardcoded views/creators/payout-rate claims", () => {
    const hero = src("components/landing/HeroSection.tsx");
    assert.ok(!hero.includes("2.4M+"), "2.4M+ claim is back");
    assert.ok(!hero.includes("500+"), "500+ claim is back");
    assert.ok(!hero.includes("98%"), "98% claim is back");
    assert.ok(!hero.includes("Views Delivered"), "Views Delivered claim is back");
    assert.ok(!hero.includes("Payout Rate"), "Payout Rate claim is back");
  });
});

// A-ARCH-06: dead surface deleted; the live landing section kept.
describe("dead code (A-ARCH-06)", () => {
  it("deleted files are gone", () => {
    for (const f of [
      "src/pages/AdminPayouts.tsx",
      "src/pages/Launch.tsx",
      "src/components/dashboard/ClientBalanceSection.tsx",
      "src/hooks/useClientBalance.ts",
    ]) {
      assert.ok(!existsSync(join(root, f)), `${f} still exists`);
    }
  });

  it("LaunchCampaignSection is live (rendered by Index), not dead", () => {
    assert.ok(
      src("pages/Index.tsx").includes("LaunchCampaignSection"),
      "Index no longer renders LaunchCampaignSection",
    );
    assert.ok(existsSync(join(root, "src/components/landing/LaunchCampaignSection.tsx")));
  });

  it("no file still references the deleted modules", () => {
    for (const file of walk(join(root, "src"))) {
      const body = readFileSync(file, "utf8");
      assert.ok(!body.includes("useClientBalance"), `${file} still imports useClientBalance`);
      assert.ok(!body.includes("ClientBalanceSection"), `${file} still imports ClientBalanceSection`);
      assert.ok(!body.includes("pages/AdminPayouts"), `${file} still imports AdminPayouts`);
      assert.ok(!body.includes("pages/Launch"), `${file} still imports Launch page`);
    }
  });
});

// U-MED-05: footer anchor resolves to a rendered section id.
describe("footer campaigns anchor (U-MED-05)", () => {
  it("Index renders a section with id=campaigns", () => {
    assert.ok(
      src("components/landing/CampaignsPreviewSection.tsx").includes('id="campaigns"'),
      "CampaignsPreviewSection lost id=campaigns",
    );
    assert.ok(src("pages/Index.tsx").includes("CampaignsPreviewSection"));
    assert.ok(src("components/landing/Footer.tsx").includes('#campaigns'));
  });
});

// U-MED-07: contrast — no low-opacity muted-foreground text remains.
describe("accessibility (U-MED-07)", () => {
  it("no text-muted-foreground/30-60 text remains anywhere in src", () => {
    const bad = /text-muted-foreground\/(30|40|50|60)\b/;
    for (const file of walk(join(root, "src"))) {
      const body = readFileSync(file, "utf8");
      assert.ok(!bad.test(body), `${file} still has low-contrast muted text`);
    }
  });

  it("prefers-reduced-motion lives in the imported stylesheet", () => {
    const css = src("index.css");
    assert.ok(css.includes("prefers-reduced-motion: reduce"), "reduced-motion rule missing from index.css");
    assert.ok(css.includes("opacity: 1 !important"), "reduced-motion rule must reset opacity or content stays invisible");
    assert.ok(readFileSync(join(root, "src/main.tsx"), "utf8").includes("./index.css"));
  });

  it("the reject-reason field has a real Label association", () => {
    const page = src("pages/ClientUserSubmissions.tsx");
    assert.ok(page.includes('htmlFor="reject-reason"'));
    assert.ok(page.includes('id="reject-reason"'));
  });
});

// U-LOW-12: named small touch targets raised to >=44px.
describe("touch targets (U-LOW-12)", () => {
  it("no h-7/h-8 interactive controls remain on the named pages", () => {
    for (const f of [
      "pages/AdminSocialAccounts.tsx",
      "pages/AdminUsers.tsx",
      "pages/AdminUserDetail.tsx",
      "pages/SocialAccounts.tsx",
    ]) {
      // Decorative status icons (h-8 w-8 mx-auto) are not controls.
      const body = src(f)
        .split("\n")
        .filter((line) => !line.includes("mx-auto"))
        .join("\n");
      assert.ok(!body.includes("h-7 "), `${f} still has an h-7 control`);
      assert.ok(!body.includes('h-7"'), `${f} still has an h-7 control`);
      assert.ok(!body.includes("h-8 w-8"), `${f} still has an h-8 control`);
      assert.ok(!body.includes("h-8 "), `${f} still has an h-8 control`);
    }
    const sidebar = src("components/ui/sidebar.tsx");
    assert.ok(!sidebar.includes('"h-7 w-7"'), "SidebarTrigger still h-7");
    assert.ok(sidebar.includes('"h-11 w-11"'), "SidebarTrigger not raised to 44px");
  });
});

// U-LOW-05: no raw backend error reaches a creator from useSubmissions.
describe("creator-facing errors (U-LOW-05)", () => {
  it("useSubmissions never throws a raw error or raw data.error", () => {
    const hook = src("hooks/useSubmissions.ts");
    assert.ok(!hook.includes("throw error;"), "raw `throw error` remains");
    // Any data.error reaching a throw must pass through the mapper first.
    assert.ok(!hook.includes("throw new Error(data"), "raw `throw new Error(data.error)` remains");
    assert.ok(
      hook.includes("Could not check the account's profile link: ${mapErrorToUserMessage("),
      "profile-link failure must go through mapErrorToUserMessage",
    );
  });
});

// U-MED-06 / U-LOW-03: the named fixed grids now have sm: breakpoints.
describe("responsive grids (U-MED-06 / U-LOW-03)", () => {
  it("AdminSubmissions, ClientSubmissions, ClientDashboard use breakpoints", () => {
    for (const f of ["pages/AdminSubmissions.tsx", "pages/ClientSubmissions.tsx", "pages/ClientDashboard.tsx"]) {
      const body = src(f);
      assert.ok(/sm:/.test(body), `${f} still has zero responsive classes`);
    }
  });

  it("Earnings stat grids stack below sm", () => {
    // P1-4: the wallet boxes (the old mb-6 grid) were deleted; the stat
    // cards grid is the remaining Earnings grid and it stacks below sm.
    assert.ok(src("pages/Earnings.tsx").includes("grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8 stagger-enter"));
  });

  it("AdminFinalReviews review inputs stack below sm", () => {
    assert.ok(src("pages/AdminFinalReviews.tsx").includes("grid grid-cols-1 sm:grid-cols-2 gap-3"));
  });
});

// U-LOW-01: duplicate campaign names disambiguate by creation date.
describe("duplicate campaign names (U-LOW-01)", () => {
  it("admin, client and creator campaign lists show the creation date", () => {
    for (const f of [
      "pages/AdminSubmissions.tsx",
      "pages/ClientSubmissions.tsx",
      "pages/AdminCampaignPayouts.tsx",
      "pages/Campaigns.tsx",
    ]) {
      assert.ok(src(f).includes("Created {campaign.created_at"), `${f} shows no creation date`);
    }
  });
});

// F-NEW-05: newly approved brand gets what-happens-next copy.
describe("client empty state guidance (F-NEW-05)", () => {
  it("ClientDashboard empty state explains assignment + timing", () => {
    const page = src("pages/ClientDashboard.tsx");
    assert.ok(page.includes("will assign your first campaign"), "no assignment guidance");
    assert.ok(page.includes("one business day"), "no timing guidance");
    assert.ok(page.includes("nothing you need to do"), "no wait guidance");
  });
});
