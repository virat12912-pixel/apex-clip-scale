import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { providerLabel, isOAuthProvider, sidebarSubtitle } from "../src/lib/authProvider";

// Discord/Google display rule (Ramon, 2026-12-04): a user who signed in
// via Discord or Google never typed their email into the site — the
// provider handed it over — so user-facing surfaces show only the
// provider username plus the provider label, never the email. Manage
// Users (admin) still shows both. Email/password users keep their email.

describe("auth provider display rule", () => {
  it("labels Discord and Google users, never email users", () => {
    assert.equal(providerLabel("discord"), "Discord");
    assert.equal(providerLabel("google"), "Google");
    assert.equal(providerLabel("email"), null);
    assert.equal(providerLabel(null), null);
    assert.equal(providerLabel(undefined), null);
  });

  it("treats only Discord/Google as OAuth providers", () => {
    assert.equal(isOAuthProvider("discord"), true);
    assert.equal(isOAuthProvider("google"), true);
    assert.equal(isOAuthProvider("email"), false);
    assert.equal(isOAuthProvider(null), false);
  });

  it("shows the provider label, not the email, in the sidebar subtitle for OAuth users", () => {
    // Discord user "littzoro" (clipsmann0@gmail.com): the email must never appear.
    assert.equal(sidebarSubtitle("discord", "clipsmann0@gmail.com"), "Discord");
    assert.equal(sidebarSubtitle("google", "someone@gmail.com"), "Google");
    // Email users keep seeing the email they typed in.
    assert.equal(sidebarSubtitle("email", "ramonnn5788@gmail.com"), "ramonnn5788@gmail.com");
    // Unknown/missing provider falls back to the email (never a blank subtitle).
    assert.equal(sidebarSubtitle(null, "ramonnn5788@gmail.com"), "ramonnn5788@gmail.com");
  });
});
