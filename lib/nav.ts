import type { Permission } from "./types";

export type IconName =
  | "dashboard"
  | "content"
  | "approvals"
  | "publishing"
  | "users"
  | "roles"
  | "audit"
  | "tenants";

/**
 * Who may see a page. `anyOf` means at least one of the permissions; an empty
 * or missing list means every signed-in tenant member. The server enforces the
 * same rules: this only decides what is shown.
 */
export interface Access {
  anyOf?: Permission[];
  superAdminOnly?: boolean;
  /** The page reads tenant data, so a Super Admin must have picked a tenant. */
  tenantScoped?: boolean;
}

export interface NavItem extends Access {
  href: string;
  label: string;
  icon: IconName;
}

export interface NavSection {
  /** Omitted for the main, unlabeled group. */
  title?: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard", tenantScoped: true },
      { href: "/content", label: "Content", icon: "content", tenantScoped: true },
      {
        href: "/reviews",
        label: "Reviews",
        icon: "approvals",
        // The queue (GET /reviews/queue) requires review.approve.
        anyOf: ["review.approve"],
        tenantScoped: true,
      },
      {
        href: "/schedules",
        label: "Schedules",
        icon: "publishing",
        // GET /schedules is open to every tenant member: editors see when their content goes live.
        tenantScoped: true,
      },
    ],
  },
  {
    title: "Settings",
    items: [
      {
        href: "/settings/users",
        label: "Users",
        icon: "users",
        anyOf: ["users.manage"],
        tenantScoped: true,
      },
      {
        href: "/settings/roles",
        label: "Roles & Permissions",
        icon: "roles",
        anyOf: ["users.manage"],
        tenantScoped: true,
      },
      {
        href: "/audit",
        label: "Audit Log",
        icon: "audit",
        anyOf: ["audit.view"],
        tenantScoped: true,
      },
    ],
  },
  {
    title: "Platform",
    items: [{ href: "/admin/tenants", label: "Tenants", icon: "tenants", superAdminOnly: true }],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((s) => s.items);

export function canAccess(
  access: Access,
  user: { isSuperAdmin: boolean; permissions: readonly Permission[] },
): boolean {
  if (access.superAdminOnly) return user.isSuperAdmin;
  if (user.isSuperAdmin) return true;
  const required = access.anyOf ?? [];
  return required.length === 0 || required.some((p) => user.permissions.includes(p));
}

/** The nav item that owns a path, e.g. /settings/users/123 -> Users. */
export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
}
