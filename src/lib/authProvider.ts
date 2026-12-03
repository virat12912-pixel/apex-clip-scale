/**
 * Auth-provider display rule (Ramon, 2026-12-04).
 *
 * A user who signed in via Discord or Google never typed their email into
 * the site; the provider handed it over. Showing that email in the UI
 * looks like leaking private info, so user-facing surfaces show only the
 * provider username (profiles.full_name) plus the provider label, never
 * the email. Email/password users keep seeing their email (they typed it
 * in). The one exception is Manage Users: the admin sees both name and
 * email there, plus a provider badge.
 *
 * The provider lives on profiles.auth_provider ('discord' | 'google' |
 * 'email'), recorded at profile creation by ensure_user_setup().
 */

/** The auth provider recorded on profiles.auth_provider. */
export type AuthProvider = "discord" | "google" | "email";

/** "Discord" / "Google" for OAuth providers, null for email users. */
export function providerLabel(provider: string | null | undefined): string | null {
  if (provider === "discord") return "Discord";
  if (provider === "google") return "Google";
  return null;
}

/** True when the account came from an OAuth provider (email was handed over, not typed in). */
export function isOAuthProvider(provider: string | null | undefined): boolean {
  return provider === "discord" || provider === "google";
}

/**
 * What the sidebar subtitle shows under the display name: the provider
 * label for OAuth users, the email for email/password users.
 */
export function sidebarSubtitle(provider: string | null | undefined, email: string | null | undefined): string {
  return providerLabel(provider) ?? email ?? "";
}
