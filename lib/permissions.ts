import type { Permission } from "./types";

/** How permissions are grouped and labeled in the role matrix. */
export const PERMISSION_GROUPS: {
  label: string;
  permissions: { key: Permission; label: string; description: string }[];
}[] = [
  {
    label: "Content",
    permissions: [
      { key: "content.create", label: "Create", description: "Create content items and language variants" },
      { key: "content.edit", label: "Edit", description: "Edit content, which saves a new version" },
      { key: "content.delete", label: "Delete", description: "Delete content items" },
      { key: "content.restore", label: "Restore", description: "Restore an older version as a new version" },
    ],
  },
  {
    label: "Review",
    permissions: [
      { key: "review.submit", label: "Submit", description: "Submit a version for review" },
      { key: "review.approve", label: "Approve", description: "Approve or reject submitted versions" },
    ],
  },
  {
    label: "Publishing",
    permissions: [
      { key: "publish.publish", label: "Publish", description: "Publish approved versions now" },
      { key: "publish.schedule", label: "Schedule", description: "Schedule and cancel publication" },
      { key: "publish.unpublish", label: "Unpublish", description: "Take published content offline" },
    ],
  },
  {
    label: "Administration",
    permissions: [
      { key: "users.manage", label: "Users & roles", description: "Manage users, roles and permissions" },
      { key: "audit.view", label: "Audit log", description: "View the tenant's audit log" },
    ],
  },
];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) =>
  g.permissions.map((p) => p.key),
);

export function samePermissions(a: readonly Permission[], b: readonly Permission[]): boolean {
  return a.length === b.length && a.every((p) => b.includes(p));
}

/** Sorted in matrix order, so saved lists look tidy and compare stably. */
export function sortPermissions(list: Iterable<Permission>): Permission[] {
  const set = new Set(list);
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}
