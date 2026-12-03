/**
 * Single source of truth for role -> nav / route mapping (H-30).
 *
 * The route guards in src/App.tsx and the sidebar in
 * src/components/app/AppSidebar.tsx MUST derive from these helpers —
 * duplicating the role lists in two places is what drifted before
 * (client_admin saw "Launch Campaign", platform_admin saw the Admin
 * section, and both bounced to /dashboard on every click).
 *
 * Route-guard truth (must stay in sync with src/App.tsx):
 *   /admin*  -> admin, platform_admin   (ADMIN_ROLES)
 *   /client* -> brand, client_admin, client_manager, client_viewer (CLIENT_ROLES)
 * Everything else is open to any authenticated role.
 *
 * B-BE-03: `brand` is in CLIENT_ROLES by design. Approving a brand
 * application grants the single `brand` role (via admin-change-role),
 * and the role store holds ONE role per user — `upgrade_user_role`
 * REPLACES the role row (UPDATE ... SET role), so "also grant a client
 * role" would discard `brand` itself. The minimal correct model is
 * therefore to treat an approved brand as a client-area user: the
 * /client guards and the client sidebar accept `brand`, and the
 * Dashboard redirects a brand to /client. Existing client roles are
 * unaffected; `brand` still outranks them in ROLE_PRIORITY only so a
 * brand+client user keeps `brand` as their primary role (which now
 * passes the client guard instead of bouncing to /dashboard).
 *
 * Campaign setup lives at /admin/create-campaign (admin only). Brands
 * never create campaigns — they apply via /brand-application and an
 * admin sets the campaign up. There is no /launch route anymore.
 */

export type AppRole =
  | "creator"
  | "brand"
  | "admin"
  | "client_admin"
  | "client_manager"
  | "client_viewer"
  | "clipper"
  | "platform_admin";

/** Roles that see creator/clipper KPIs and submission flows. */
export const CLIPPER_ROLES: AppRole[] = ["creator", "clipper"];

/** Roles that live under /client — including approved brands (B-BE-03). */
export const CLIENT_ROLES: AppRole[] = ["brand", "client_admin", "client_manager", "client_viewer"];

/**
 * Role priority (B-22). When a user holds several roles, the
 * highest-priority one is their primary role — admin first, then
 * platform_admin, brand, the client roles, creator, clipper. This
 * mirrors public.get_user_role in SQL
 * (supabase/migrations/20261201080008_fix_b22_role_priority.sql); the
 * two must stay in sync. It replaces the old alphabetical pick
 * (.order("role").limit(1)), which resolved brand + creator as brand
 * purely because "brand" sorts first.
 */
export const ROLE_PRIORITY: readonly AppRole[] = [
  "admin",
  "platform_admin",
  "brand",
  "client_admin",
  "client_manager",
  "client_viewer",
  "creator",
  "clipper",
];

/** Pick the highest-priority role from a list, or null when none match. */
export function pickPrimaryRole(roles: readonly string[]): AppRole | null {
  for (const role of ROLE_PRIORITY) {
    if (roles.includes(role)) return role;
  }
  return null;
}

/** Roles allowed on /admin* routes. F-06: platform_admin was assignable
 * but served no route/nav/dashboard and bounced silently to /dashboard.
 * It now shares the admin routes and the admin dashboard. */
export const ADMIN_ROLES: AppRole[] = ["admin", "platform_admin"];

export function isClipperRole(role: AppRole | null | undefined): role is "creator" | "clipper" {
  return role === "creator" || role === "clipper";
}

export function isClientRole(
  role: AppRole | null | undefined,
): role is "brand" | "client_admin" | "client_manager" | "client_viewer" {
  return (
    role === "brand" ||
    role === "client_admin" ||
    role === "client_manager" ||
    role === "client_viewer"
  );
}

export function isAdminRole(role: AppRole | null | undefined): role is "admin" | "platform_admin" {
  return role === "admin" || role === "platform_admin";
}

export function isPlatformAdminRole(role: AppRole | null | undefined): role is "platform_admin" {
  return role === "platform_admin";
}

export function isBrandRole(role: AppRole | null | undefined): role is "brand" {
  return role === "brand";
}

/** Sidebar "Admin" section visibility — must match the /admin* guards. */
export function hasAdminAccess(role: AppRole | null | undefined): boolean {
  return role === "admin" || role === "platform_admin";
}
