import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  corsHeadersForOrigin,
  isAllowedOrigin,
} from "../supabase/functions/_shared/cors";

describe("scoped CORS origins (B-23)", () => {
  it("allows production, Lovable previews and local dev", () => {
    assert.equal(isAllowedOrigin("https://amplifyclipping.lovable.app"), true);
    assert.equal(isAllowedOrigin("https://abc123-preview.lovable.app"), true);
    assert.equal(isAllowedOrigin("http://localhost:5173"), true);
    assert.equal(isAllowedOrigin("http://127.0.0.1:3000"), true);
  });

  it("rejects lookalikes, plain http and unrelated origins", () => {
    assert.equal(isAllowedOrigin("https://amplifyclipping.lovable.app.evil.com"), false);
    assert.equal(isAllowedOrigin("https://evil-lovable.app"), false);
    assert.equal(isAllowedOrigin("http://amplifyclipping.lovable.app"), false);
    assert.equal(isAllowedOrigin("https://evil.com"), false);
    assert.equal(isAllowedOrigin(null), false);
    assert.equal(isAllowedOrigin(undefined), false);
    assert.equal(isAllowedOrigin("not a url"), false);
  });

  it("reflects an allowed origin and omits the header otherwise", () => {
    assert.equal(
      corsHeadersForOrigin("https://amplifyclipping.lovable.app")["Access-Control-Allow-Origin"],
      "https://amplifyclipping.lovable.app",
    );
    assert.equal(
      "Access-Control-Allow-Origin" in corsHeadersForOrigin("https://evil.com"),
      false,
    );
    assert.equal(
      "Access-Control-Allow-Origin" in corsHeadersForOrigin(null),
      false,
    );
  });
});
