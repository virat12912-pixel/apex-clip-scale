import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { pickPrimaryRole } from "../src/lib/roles";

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
});
