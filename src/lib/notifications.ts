// H-2: notification type -> preference column mapping, shared by the
// create-notification edge function (server-side filter) and the frontend
// (NotificationBell destinations). A user who opts out of a category must
// not receive that category — the toggles in Settings must do something.
export type NotificationPreferenceColumn =
  | "email_notifications"
  | "submission_notifications"
  | "payout_notifications";

export function preferenceColumnForType(type: string): NotificationPreferenceColumn {
  if (type.includes("payout")) return "payout_notifications";
  if (type.includes("submission") || type.includes("final_submission")) {
    return "submission_notifications";
  }
  return "email_notifications";
}

/** Where a notification should take the user when clicked (F-15). */
export function destinationForNotification(type: string, relatedId?: string | null): string {
  if (type.includes("payout")) return "/earnings";
  if (type.includes("final_submission")) return "/earnings";
  if (type.includes("submission")) return "/my-submissions";
  if (type.includes("campaign")) return relatedId ? `/campaigns/${relatedId}` : "/campaigns";
  if (type.includes("brand")) return "/admin/brands";
  return "/dashboard";
}
