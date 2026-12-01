import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  MAX_FINAL_SUBMISSION_FILE_SIZE,
  validateImageUpload,
} from "../src/lib/uploadValidation";

function fakeFile(name: string, type: string, size: number): File {
  return { name, type, size } as File;
}

describe("upload validation (B-17)", () => {
  it("accepts a normal image under the cap", () => {
    assert.equal(
      validateImageUpload(fakeFile("shot.png", "image/png", 1024)),
      null,
    );
  });

  it("rejects non-image MIME types", () => {
    assert.match(
      validateImageUpload(fakeFile("evil.png", "application/x-sh", 1024)) ?? "",
      /Only image files/,
    );
    assert.match(
      validateImageUpload(fakeFile("page.html", "text/html", 1024)) ?? "",
      /Only image files/,
    );
  });

  it("rejects extensions outside the allow-list even with an image MIME", () => {
    assert.match(
      validateImageUpload(fakeFile("script.svg", "image/svg+xml", 1024)) ?? "",
      /Only png, jpg, jpeg, webp, gif/,
    );
  });

  it("rejects files over the 10 MB cap and empty files", () => {
    assert.match(
      validateImageUpload(
        fakeFile("big.jpg", "image/jpeg", MAX_FINAL_SUBMISSION_FILE_SIZE + 1),
      ) ?? "",
      /too large/,
    );
    assert.match(
      validateImageUpload(fakeFile("empty.png", "image/png", 0)) ?? "",
      /empty/,
    );
  });
});
