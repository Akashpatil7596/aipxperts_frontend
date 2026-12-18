/** Content types and helpers. Mirrors server/src/content. */

export const CONTENT_STATUSES = [
  "draft",
  "in_review",
  "approved",
  "rejected",
  "scheduled",
  "published",
] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export type ReviewStatus = "draft" | "in_review" | "approved" | "rejected";

/** A language variant of a content item. `body` is omitted from list responses. */
export interface ContentItem {
  _id: string;
  tenantId: string;
  translationGroupId: string;
  locale: string;
  title: string;
  slug: string;
  body?: string;
  contentType: string;
  category: string | null;
  createdBy: string;
  status: ContentStatus;
  currentVersionId: string;
  currentVersionNumber: number;
  /** What is live. Only publishing changes it; editing never does. */
  publishedVersionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContentSnapshot {
  title: string;
  slug: string;
  body: string;
  contentType: string;
  category: string | null;
}

/** A populated user reference. */
export interface PersonRef {
  _id: string;
  name: string;
  email: string;
}

/** A user reference: populated by some endpoints, a bare id from others. */
export type UserRef = PersonRef | string | null;

export type ReviewDecision = "approved" | "rejected" | "revoked";

export interface ReviewEvent {
  action: "submitted" | "approved" | "rejected" | "revoked";
  actorId: UserRef;
  reason: string | null;
  at: string;
}

export interface ContentVersion {
  _id: string;
  contentId: string;
  versionNumber: number;
  snapshot: ContentSnapshot;
  /** Populated author; null if the user was deleted. */
  authorId: PersonRef | null;
  reviewStatus: ReviewStatus;
  restoredFromVersionNumber: number | null;
  createdAt: string;
  submittedBy?: UserRef;
  submittedAt?: string | null;
  /** Who made the latest decision. */
  reviewerId?: UserRef;
  decision?: ReviewDecision | null;
  /** The rejection/revocation reason, or the approval comment. */
  reason?: string | null;
  decidedAt?: string | null;
  reviewHistory?: ReviewEvent[];
  publishedAt?: string | null;
}

/** GET /reviews/queue row: an item and its current version awaiting review. */
export interface QueueEntry {
  content: ContentItem;
  version: Pick<
    ContentVersion,
    "_id" | "versionNumber" | "authorId" | "submittedBy" | "submittedAt" | "decision" | "reason" | "decidedAt"
  >;
  /** The caller wrote or submitted it (blocked unless self-approval is allowed). */
  isOwnSubmission: boolean;
}

export function refId(ref: UserRef | undefined): string | null {
  if (!ref) return null;
  return typeof ref === "string" ? ref : ref._id;
}

/** A display name for a user reference; the API does not populate every one. */
export function refName(ref: UserRef | undefined, meId: string | undefined, fallback = "another user"): string {
  if (!ref) return fallback;
  if (refId(ref) === meId) return "you";
  return typeof ref === "string" ? fallback : ref.name;
}

export const SNAPSHOT_FIELDS = ["title", "slug", "body", "contentType", "category"] as const;

/** Mirrors the server's LOCALE_PATTERN: `en`, `pt`, `pt-BR`. */
export const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;

/** Offered in selectors. Any valid tag already in use is shown too. */
export const COMMON_LOCALES = [
  "en",
  "en-GB",
  "es",
  "fr",
  "de",
  "it",
  "pt",
  "pt-BR",
  "nl",
  "pl",
  "ja",
  "zh",
  "ko",
  "hi",
  "ar",
] as const;

const displayNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "language" })
    : null;

/** "pt-BR" -> "Brazilian Portuguese". Falls back to the tag. */
export function localeName(tag: string): string {
  try {
    return displayNames?.of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** Suggestions for the free-text content type field (the API accepts any). */
export const COMMON_CONTENT_TYPES = ["article", "page", "news", "blog-post", "landing-page", "faq"];

export const STATUS_META: Record<ContentStatus, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-slate-100 text-slate-700 ring-slate-200" },
  in_review: { label: "In review", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  approved: { label: "Approved", className: "bg-sky-50 text-sky-800 ring-sky-200" },
  rejected: { label: "Rejected", className: "bg-red-50 text-red-700 ring-red-200" },
  scheduled: { label: "Scheduled", className: "bg-violet-50 text-violet-800 ring-violet-200" },
  published: { label: "Published", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
};

export const SORT_OPTIONS = [
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "updatedAt:asc", label: "Least recently updated" },
  { value: "createdAt:desc", label: "Newest" },
  { value: "createdAt:asc", label: "Oldest" },
  { value: "title:asc", label: "Title A–Z" },
  { value: "title:desc", label: "Title Z–A" },
  { value: "status:asc", label: "Status" },
] as const;

/** The server's 409 messages, which say which constraint clashed. */
export const CONFLICT = {
  slug: "This slug is already used in this locale",
  locale: "This content already has a variant in that locale",
  concurrent: "The content was changed by someone else; reload it and try again",
} as const;

export const contentKeys = {
  all: (tenantId: string | null) => ["content", tenantId] as const,
  list: (tenantId: string | null, params: object) => ["content", tenantId, "list", params] as const,
  item: (tenantId: string | null, id: string) => ["content", tenantId, "item", id] as const,
  versions: (tenantId: string | null, id: string) => ["content", tenantId, "versions", id] as const,
  version: (tenantId: string | null, id: string, versionId: string) =>
    ["content", tenantId, "version", id, versionId] as const,
  translations: (tenantId: string | null, id: string) =>
    ["content", tenantId, "translations", id] as const,
  /** Under "content", so every content invalidation refreshes the queue too. */
  reviewQueue: (tenantId: string | null, params: object) =>
    ["content", tenantId, "review-queue", params] as const,
  /** The newest versions, to find what can be published. Under `versions`, so it refreshes with them. */
  recentVersions: (tenantId: string | null, id: string) =>
    ["content", tenantId, "versions", id, "recent"] as const,
  schedules: (tenantId: string | null, id: string) => ["content", tenantId, "schedules", id] as const,
  publications: (tenantId: string | null, id: string, params: object) =>
    ["content", tenantId, "publications", id, params] as const,
  /** GET /schedules, across the tenant. */
  tenantSchedules: (tenantId: string | null, params: object) =>
    ["content", tenantId, "tenant-schedules", params] as const,
};

/* ---------- Publishing. Mirrors server/src/publishing. ---------- */

export const SCHEDULE_STATUSES = ["pending", "processing", "done", "cancelled", "skipped"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export interface PublishSchedule {
  _id: string;
  contentId: string;
  versionId: string;
  versionNumber: number;
  locale: string;
  runAt: string;
  status: ScheduleStatus;
  /** True while pending or processing; an item has at most one active schedule. */
  active: boolean;
  createdBy: UserRef;
  attempts: number;
  processedAt: string | null;
  /** Why it was skipped, or how it finished. */
  outcome: string | null;
  /** The last transient error, while it is being retried. */
  lastError: string | null;
  cancelledBy: UserRef;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /schedules row: the content is populated (null if it was purged). */
export interface TenantSchedule extends Omit<PublishSchedule, "contentId"> {
  contentId: Pick<ContentItem, "_id" | "title" | "slug" | "locale" | "contentType" | "status"> & {
    deletedAt: string | null;
  } | null;
}

export interface PublicationEntry {
  _id: string;
  contentId: string;
  locale: string;
  action: "published" | "unpublished";
  versionId: string;
  versionNumber: number;
  previousVersionId: string | null;
  /** Who acted; for a scheduled publish, who scheduled it. */
  actorId: UserRef;
  source: "manual" | "schedule";
  scheduleId: string | null;
  createdAt: string;
}

export const SCHEDULE_STATUS_META: Record<ScheduleStatus, { label: string; className: string }> = {
  pending: { label: "Upcoming", className: "bg-violet-50 text-violet-800 ring-violet-200" },
  processing: { label: "Publishing", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  done: { label: "Done", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  skipped: { label: "Skipped", className: "bg-orange-50 text-orange-800 ring-orange-200" },
  cancelled: { label: "Cancelled", className: "bg-slate-100 text-slate-700 ring-slate-200" },
};

const dateTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

/** "3 minutes ago", "yesterday"; full date past a week. */
export function formatRelative(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), "hour");
  if (abs < 7 * 86_400) return relative.format(Math.round(seconds / 86_400), "day");
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(iso));
}
