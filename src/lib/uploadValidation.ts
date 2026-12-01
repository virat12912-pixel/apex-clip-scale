// Client-side upload validation (audit B-17). Storage buckets have no
// MIME-type / size validation server-side, so every upload call site must
// check before calling supabase.storage.upload. Profile avatars (2 MB)
// and campaign images (5 MB) already validate inline; this helper is the
// shared rule for the rest.
export const MAX_FINAL_SUBMISSION_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_IMAGE_EXTENSIONS: readonly string[] = [
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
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
