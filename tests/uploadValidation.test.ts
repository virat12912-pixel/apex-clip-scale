import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  MAX_FINAL_SUBMISSION_FILE_SIZE,
  MAX_FINAL_SUBMISSION_VIDEO_SIZE,
  validateImageUpload,
  validateVideoUpload,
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

// Final-submission screen recordings are videos, not images (Ramon,
// 2026-12-04: a real recording was rejected with "Only image files").
describe("video upload validation (final submissions)", () => {
  it("accepts mp4 / mov / webm recordings under the cap", () => {
    assert.equal(validateVideoUpload(fakeFile("rec.mp4", "video/mp4", 1024)), null);
    assert.equal(validateVideoUpload(fakeFile("rec.MOV", "video/quicktime", 1024)), null);
    assert.equal(validateVideoUpload(fakeFile("rec.webm", "video/webm", 1024)), null);
  });

  it("rejects images and other non-video files", () => {
    assert.match(
      validateVideoUpload(fakeFile("shot.png", "image/png", 1024)) ?? "",
      /Only video files/,
    );
    assert.match(
      validateVideoUpload(fakeFile("page.html", "text/html", 1024)) ?? "",
      /Only video files/,
    );
  });

  it("rejects files over the 100 MB cap and empty files", () => {
    assert.match(
      validateVideoUpload(
        fakeFile("big.mp4", "video/mp4", MAX_FINAL_SUBMISSION_VIDEO_SIZE + 1),
      ) ?? "",
      /too large/,
    );
    assert.match(
      validateVideoUpload(fakeFile("empty.mp4", "video/mp4", 0)) ?? "",
      /empty/,
    );
  });

  it("accepts a video with no filename extension (mobile photo pickers)", () => {
    assert.equal(validateVideoUpload(fakeFile("VID_20261204", "video/mp4", 1024)), null);
  });
});
