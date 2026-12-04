import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { pickPrimaryRole, CLIENT_ROLES, isClientRole } from "../src/lib/roles";

describe("role priority (B-22)", () => {
  it("picks admin over everything, platform_admin over brand", () => {
    assert.equal(pickPrimaryRole(["creator", "brand"]), "brand");
    assert.equal(pickPrimaryRole(["brand", "platform_admin"]), "platform_admin");
    assert.equal(pickPrimaryRole(["platform_admin", "admin"]), "admin");
  });

  it("orders client roles above creator and creator above clipper", () => {
    assert.equal(pickPrimaryRole(["creator", "client_manager"]), "client_manager");
    assert.equal(pickPrimaryRole(["client_viewer", "client_admin"]), "client_admin");
    assert.equal(pickPrimaryRole(["clipper", "creator"]), "creator");
  });

  it("returns null for no roles or unknown roles", () => {
    assert.equal(pickPrimaryRole([]), null);
    assert.equal(pickPrimaryRole(["superuser"]), null);
  });

  // B-BE-03: an approved brand reaches the client area — `brand` is a
  // client role, and a brand+client user keeps `brand` as primary
  // (which now passes the /client guard instead of bouncing).
  it("treats brand as a client role (B-BE-03)", () => {
    assert.deepEqual(CLIENT_ROLES, ["brand", "client_admin", "client_manager", "client_viewer"]);
    assert.equal(isClientRole("brand"), true);
    assert.equal(isClientRole("creator"), false);
    assert.equal(pickPrimaryRole(["brand", "client_admin"]), "brand");
    assert.equal(pickPrimaryRole(["creator", "brand"]), "brand");
  });
});
