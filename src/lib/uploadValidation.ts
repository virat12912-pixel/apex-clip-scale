// Client-side upload validation (audit B-17). Storage buckets have no
// MIME-type / size validation server-side, so every upload call site must
// check before calling supabase.storage.upload. Profile avatars (2 MB)
// and campaign images (5 MB) already validate inline; this helper is the
// shared rule for the rest.
export const MAX_FINAL_SUBMISSION_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
export const MAX_FINAL_SUBMISSION_VIDEO_SIZE = 100 * 1024 * 1024; // 100 MB

export const ALLOWED_IMAGE_EXTENSIONS: readonly string[] = [
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
];

export const ALLOWED_VIDEO_EXTENSIONS: readonly string[] = [
  "mp4",
  "mov",
  "webm",
  "m4v",
  "mkv",
];

/**
 * Returns a user-facing error message when the file must not be uploaded,
 * or null when it passes. Checks MIME type AND extension (either alone
 * is spoofable) and the size cap.
 */
export function validateImageUpload(
  file: File,
  maxBytes: number = MAX_FINAL_SUBMISSION_FILE_SIZE,
): string | null {
  if (!file || typeof file.type !== "string" || !file.type.startsWith("image/")) {
    return "Only image files can be uploaded.";
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
    return `Only ${ALLOWED_IMAGE_EXTENSIONS.join(", ")} images are allowed.`;
  }
  if (file.size <= 0) {
    return "That file looks empty.";
  }
  if (file.size > maxBytes) {
    return `File is too large. Maximum size is ${Math.round(maxBytes / 1024 / 1024)} MB.`;
  }
  return null;
}

/**
 * Video counterpart of validateImageUpload, for screen recordings
 * (final submissions). Same shape: MIME type AND extension, plus size.
 * Extension check is lenient about a missing extension: mobile photo
 * pickers sometimes hand back a video with no filename extension, and
 * the video/* MIME type is the reliable signal there — reject only when
 * an extension IS present and is not a video extension.
 */
export function validateVideoUpload(
  file: File,
  maxBytes: number = MAX_FINAL_SUBMISSION_VIDEO_SIZE,
): string | null {
  if (!file || typeof file.type !== "string" || !file.type.startsWith("video/")) {
    return "Only video files can be uploaded.";
  }
  const hasExtension = file.name.includes(".");
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (hasExtension && !ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
    return `Only ${ALLOWED_VIDEO_EXTENSIONS.join(", ")} videos are allowed.`;
  }
  if (file.size <= 0) {
    return "That file looks empty.";
  }
  if (file.size > maxBytes) {
    return `File is too large. Maximum size is ${Math.round(maxBytes / 1024 / 1024)} MB.`;
  }
  return null;
}
