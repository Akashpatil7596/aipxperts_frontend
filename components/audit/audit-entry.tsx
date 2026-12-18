"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/context/auth-context";
import { api, getErrorStatus } from "@/lib/api";
import {
  AUDIT_ACTION_META,
  AUDIT_CATEGORY_META,
  auditContentId,
  meta,
  type AuditAction,
  type AuditLogEntry,
} from "@/lib/audit";
import { contentKeys, formatDateTime, refName, type ContentItem } from "@/lib/content";

/** What the log knows about a content item: its title, or that it is gone. */
export interface ContentInfo {
  title: string | null;
  locale: string | null;
  deleted: boolean;
}

/**
 * Titles for the content the entries mention. Most records carry only ids, so
 * each distinct item is read once (and shared with the editor's cache).
 */
export function useContentInfo(entries: AuditLogEntry[] | undefined): Map<string, ContentInfo> {
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const ids = [...new Set((entries ?? []).map(auditContentId).filter((id): id is string => id !== null))];

  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: contentKeys.item(tenantId, id),
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await api.get<ContentItem>(`/content/${id}`, { signal })).data,
      staleTime: 60_000,
      // Deleted content is a 404: an answer, not a failure to retry.
      retry: (count: number, error: unknown) => getErrorStatus(error) !== 404 && count < 2,
    })),
  });

  const map = new Map<string, ContentInfo>();
  ids.forEach((id, i) => {
    const r = results[i];
    if (r.data) map.set(id, { title: r.data.title, locale: r.data.locale, deleted: false });
    else if (r.isError && getErrorStatus(r.error) === 404) map.set(id, { title: null, locale: null, deleted: true });
  });
  return map;
}

export function AuditActionBadge({ action }: { action: AuditAction }) {
  const info = AUDIT_ACTION_META[action];
  const category = AUDIT_CATEGORY_META[info?.category ?? "content"];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${category.className}`}
    >
      {info?.label ?? action}
    </span>
  );
}

/** "Ada Admin", "You", "System". */
export function auditActorName(entry: AuditLogEntry, meId: string | undefined): string {
  if (entry.actorId === null) {
    // The scheduler acts alone; otherwise the user has since been deleted.
    return entry.action === "publish.schedule_skipped" ? "System" : "A deleted user";
  }
  const name = refName(entry.actorId, meId, "A deleted user");
  return name === "you" ? "You" : name;
}

/** One entry as a sentence ("published v3 of “Pricing”") plus an optional detail line. */
export function AuditDescription({
  entry,
  content,
  roleName,
  userName,
}: {
  entry: AuditLogEntry;
  /** From useContentInfo. */
  content: Map<string, ContentInfo>;
  /** Names for role ids, when the viewer can list roles. */
  roleName?: (id: string | null) => string | null;
  /** Names for user ids, when the viewer can list users. */
  userName?: (id: string) => string | null;
}) {
  const contentId = auditContentId(entry);
  const v = meta.num(entry, "versionNumber");
  const reason = meta.str(entry, "reason");
  const comment = meta.str(entry, "comment");
  const versionLink = (label: string) => {
    if (entry.targetType === "content_version" && contentId) {
      return (
        <Link href={`/content/${contentId}/versions/${entry.targetId}`} className="font-medium text-indigo-600 hover:underline">
          {label}
        </Link>
      );
    }
    const versionId = meta.str(entry, "versionId");
    if (versionId && contentId) {
      return (
        <Link href={`/content/${contentId}/versions/${versionId}`} className="font-medium text-indigo-600 hover:underline">
          {label}
        </Link>
      );
    }
    return <span className="font-medium">{label}</span>;
  };
  const ver = v !== null ? versionLink(`v${v}`) : <span>a version</span>;
  const item = contentId ? (
    <ContentRef id={contentId} info={content.get(contentId)} fallback={meta.str(entry, "title") ?? meta.str(entry, "slug")} />
  ) : (
    <span>content</span>
  );
  const locale = meta.str(entry, "locale");
  const fields = meta.list(entry, "changedFields");

  let sentence: ReactNode;
  let detail: ReactNode = null;

  switch (entry.action) {
    case "content.created":
      sentence = <>created {item}{locale && <> ({locale})</>}</>;
      break;
    case "content.translation_created":
      sentence = <>added the {locale ?? "new"} translation {item}</>;
      break;
    case "content.updated":
      sentence = <>edited {item}, saving {ver}</>;
      if (fields.length) detail = <>Changed: {fields.join(", ")}</>;
      break;
    case "content.restored":
      sentence = (
        <>
          restored v{meta.num(entry, "restoredFromVersionNumber") ?? "?"} of {item} as {ver}
        </>
      );
      if (fields.length) detail = <>Changed: {fields.join(", ")}</>;
      break;
    case "content.deleted":
      sentence = (
        <>
          deleted {item}
          {locale && <> ({locale})</>}
        </>
      );
      break;
    case "review.submitted":
      sentence = <>submitted {ver} of {item} for review</>;
      break;
    case "review.approved":
      sentence = <>approved {ver} of {item}</>;
      if (comment) detail = <>“{comment}”</>;
      break;
    case "review.rejected":
      sentence = <>rejected {ver} of {item}</>;
      if (reason) detail = <>Reason: “{reason}”</>;
      break;
    case "review.approval_revoked":
      sentence = <>revoked the approval of {ver} of {item}</>;
      if (reason) detail = <>Reason: “{reason}”</>;
      break;
    case "publish.scheduled": {
      const runAt = meta.str(entry, "runAt");
      sentence = (
        <>
          scheduled {ver} of {item} to publish{runAt && <> on {formatDateTime(runAt)}</>}
        </>
      );
      break;
    }
    case "publish.schedule_cancelled": {
      const runAt = meta.str(entry, "runAt");
      sentence = (
        <>
          cancelled the schedule for {ver} of {item}
          {runAt && <> (was due {formatDateTime(runAt)})</>}
        </>
      );
      break;
    }
    case "publish.schedule_skipped":
      sentence = <>skipped the scheduled publish of {ver} of {item}</>;
      if (reason) detail = <>Reason: {reason}</>;
      break;
    case "publish.published":
      sentence = (
        <>
          published {ver} of {item}
          {meta.str(entry, "via") === "schedule" && <> on schedule</>}
        </>
      );
      break;
    case "publish.unpublished":
      sentence = <>unpublished {item} (it was showing {ver})</>;
      break;
    case "role.created": {
      const n = meta.list(entry, "permissions").length;
      sentence = (
        <>
          created the role <RoleRef name={meta.str(entry, "name")} /> with {n} permission{n === 1 ? "" : "s"}
        </>
      );
      break;
    }
    case "role.updated": {
      const rename = entry.metadata.name as { from?: string; to?: string } | undefined;
      const added = meta.list(entry, "permissionsAdded");
      const removed = meta.list(entry, "permissionsRemoved");
      const current = rename?.to ?? roleName?.(entry.targetId) ?? null;
      sentence = rename?.from ? (
        <>
          renamed the role <RoleRef name={rename.from} /> to <RoleRef name={rename.to ?? null} />
        </>
      ) : (
        <>
          changed the permissions of <RoleRef name={current} />
        </>
      );
      if (added.length || removed.length) {
        detail = (
          <span className="flex flex-wrap gap-1">
            {added.map((p) => (
              <code key={`+${p}`} className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">
                +{p}
              </code>
            ))}
            {removed.map((p) => (
              <code key={`-${p}`} className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700 line-through">
                {p}
              </code>
            ))}
          </span>
        );
      }
      break;
    }
    case "role.deleted":
      sentence = (
        <>
          deleted the role <RoleRef name={meta.str(entry, "name")} />
        </>
      );
      break;
    case "user.role_changed": {
      const from = roleName?.(meta.str(entry, "fromRoleId"));
      const to = roleName?.(meta.str(entry, "toRoleId"));
      const who = userName?.(entry.targetId);
      sentence = (
        <>
          changed the role of {who ? <span className="font-medium">{who}</span> : "a user"}
          {from || to ? (
            <>
              {" "}
              from <RoleRef name={from ?? null} /> to <RoleRef name={to ?? null} />
            </>
          ) : null}
        </>
      );
      break;
    }
    default:
      sentence = <>{AUDIT_ACTION_META[entry.action as AuditAction]?.label ?? entry.action}</>;
  }

  return (
    <>
      <span>{sentence}</span>
      {detail && <span className="mt-1 block text-xs break-words whitespace-pre-wrap text-slate-500">{detail}</span>}
    </>
  );
}

function ContentRef({ id, info, fallback }: { id: string; info: ContentInfo | undefined; fallback: string | null }) {
  if (info?.deleted) {
    return (
      <span className="font-medium text-slate-500">
        {fallback ? `“${fallback}”` : "a deleted item"} <span className="text-xs font-normal">(deleted)</span>
      </span>
    );
  }
  const label = info?.title ?? fallback;
  return (
    <Link href={`/content/${id}`} className="font-medium text-slate-900 hover:text-indigo-700 hover:underline">
      {label ? `“${label}”` : "content"}
    </Link>
  );
}

function RoleRef({ name }: { name: string | null }) {
  return <span className="font-medium">{name ?? "a role"}</span>;
}
