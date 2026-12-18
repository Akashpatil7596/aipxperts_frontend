/** Audit log types and helpers. Mirrors server/src/audit. */

import type { UserRef } from "./content";

export const AUDIT_ACTIONS = [
  "content.created",
  "content.translation_created",
  "content.updated",
  "content.restored",
  "content.deleted",
  "review.submitted",
  "review.approved",
  "review.rejected",
  "review.approval_revoked",
  "publish.scheduled",
  "publish.schedule_cancelled",
  "publish.schedule_skipped",
  "publish.published",
  "publish.unpublished",
  "role.created",
  "role.updated",
  "role.deleted",
  "user.role_changed",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGET_TYPES = ["content", "content_version", "publish_schedule", "role", "user"] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export interface AuditLogEntry {
  _id: string;
  tenantId: string;
  /** Populated; null when the system acted (or the user was deleted). */
  actorId: UserRef;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  /** Action-specific: version numbers, changed fields, reasons. */
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type AuditCategory = "content" | "review" | "publish" | "access";

export const AUDIT_ACTION_META: Record<AuditAction, { label: string; category: AuditCategory }> = {
  "content.created": { label: "Content created", category: "content" },
  "content.translation_created": { label: "Translation added", category: "content" },
  "content.updated": { label: "Content edited", category: "content" },
  "content.restored": { label: "Version restored", category: "content" },
  "content.deleted": { label: "Content deleted", category: "content" },
  "review.submitted": { label: "Submitted for review", category: "review" },
  "review.approved": { label: "Approved", category: "review" },
  "review.rejected": { label: "Rejected", category: "review" },
  "review.approval_revoked": { label: "Approval revoked", category: "review" },
  "publish.scheduled": { label: "Publish scheduled", category: "publish" },
  "publish.schedule_cancelled": { label: "Schedule cancelled", category: "publish" },
  "publish.schedule_skipped": { label: "Schedule skipped", category: "publish" },
  "publish.published": { label: "Published", category: "publish" },
  "publish.unpublished": { label: "Unpublished", category: "publish" },
  "role.created": { label: "Role created", category: "access" },
  "role.updated": { label: "Role changed", category: "access" },
  "role.deleted": { label: "Role deleted", category: "access" },
  "user.role_changed": { label: "User's role changed", category: "access" },
};

export const AUDIT_CATEGORY_META: Record<AuditCategory, { label: string; className: string }> = {
  content: { label: "Content", className: "bg-slate-100 text-slate-700 ring-slate-200" },
  review: { label: "Review", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  publish: { label: "Publishing", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  access: { label: "Access", className: "bg-violet-50 text-violet-800 ring-violet-200" },
};

export const AUDIT_TARGET_LABELS: Record<AuditTargetType, string> = {
  content: "Content",
  content_version: "Version",
  publish_schedule: "Schedule",
  role: "Role",
  user: "User",
};

/** Actions grouped for a <select>. */
export const AUDIT_ACTION_GROUPS = (Object.keys(AUDIT_CATEGORY_META) as AuditCategory[]).map((category) => ({
  category,
  label: AUDIT_CATEGORY_META[category].label,
  actions: AUDIT_ACTIONS.filter((a) => AUDIT_ACTION_META[a].category === category),
}));

/** The content an entry is about, if any. */
export function auditContentId(entry: AuditLogEntry): string | null {
  if (entry.targetType === "content") return entry.targetId;
  const id = entry.metadata.contentId;
  return typeof id === "string" ? id : null;
}

/** Typed reads from the free-form metadata. */
export const meta = {
  str(entry: AuditLogEntry, key: string): string | null {
    const v = entry.metadata[key];
    return typeof v === "string" && v.length > 0 ? v : null;
  },
  num(entry: AuditLogEntry, key: string): number | null {
    const v = entry.metadata[key];
    return typeof v === "number" ? v : null;
  },
  list(entry: AuditLogEntry, key: string): string[] {
    const v = entry.metadata[key];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  },
};

export const auditKeys = {
  list: (tenantId: string | null, params: object) => ["audit", tenantId, params] as const,
};

export const dashboardKeys = {
  stats: (tenantId: string | null, locale: string) => ["dashboard", tenantId, locale] as const,
};
