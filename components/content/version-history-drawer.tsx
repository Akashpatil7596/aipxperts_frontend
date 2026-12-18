"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage } from "@/lib/api";
import {
  SNAPSHOT_FIELDS,
  contentKeys,
  formatDateTime,
  formatRelative,
  type ContentItem,
  type ContentSnapshot,
  type ContentVersion,
} from "@/lib/content";
import type { Paginated } from "@/lib/types";
import { StatusBadge } from "./status-badge";

const PAGE_SIZE = 20;

const FIELD_LABELS: Record<(typeof SNAPSHOT_FIELDS)[number], string> = {
  title: "Title",
  slug: "Slug",
  body: "Body",
  contentType: "Type",
  category: "Category",
};

export function VersionHistoryDrawer({
  open,
  onClose,
  item,
  liveVersionNumber,
  hasUnsavedEdits,
  onRestored,
}: {
  open: boolean;
  onClose: () => void;
  item: ContentItem;
  liveVersionNumber: number | null;
  hasUnsavedEdits: boolean;
  onRestored: (item: ContentItem) => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const canRestore = hasPermission("content.restore");

  const [expanded, setExpanded] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<ContentVersion | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const versions = useInfiniteQuery({
    queryKey: contentKeys.versions(tenantId, item._id),
    queryFn: async ({ pageParam, signal }) =>
      (
        await api.get<Paginated<ContentVersion>>(`/content/${item._id}/versions`, {
          params: { page: pageParam, limit: PAGE_SIZE },
          signal,
        })
      ).data,
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.limit < last.total ? last.page + 1 : undefined),
    enabled: open,
  });

  const restore = useMutation({
    mutationFn: async (version: ContentVersion) =>
      (await api.post<ContentItem>(`/content/${item._id}/versions/${version._id}/restore`)).data,
    onSuccess: async (restored, version) => {
      queryClient.setQueryData(contentKeys.item(tenantId, item._id), restored);
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });
      toast.success(
        `Restored v${version.versionNumber}`,
        `Saved as new version v${restored.currentVersionNumber}. Earlier versions are kept.`,
      );
      setRestoring(null);
      onRestored(restored);
    },
    // 400: already matches the current content; 409: its slug is now taken, or a concurrent edit.
    onError: (error) => setRestoreError(getErrorMessage(error)),
  });

  const all = versions.data?.pages.flatMap((p) => p.items) ?? [];
  const total = versions.data?.pages[0]?.total ?? 0;

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title="Version history"
        description={
          <>
            Every save is kept. Restoring copies an old version into a new one.
            {total > 0 && <span className="ml-1 text-slate-400">({total} versions)</span>}
          </>
        }
      >
        {versions.isPending ? (
          <SkeletonRows rows={5} />
        ) : versions.isError ? (
          <ErrorState
            title="Couldn't load the history"
            error={versions.error}
            onRetry={() => void versions.refetch()}
            retrying={versions.isFetching}
          />
        ) : all.length === 0 ? (
          <EmptyState icon="audit" title="No versions" />
        ) : (
          <ol className="divide-y divide-slate-100">
            {all.map((v) => {
              const isCurrent = v._id === item.currentVersionId;
              const isLive = v._id === item.publishedVersionId;
              const isOpen = expanded === v._id;
              const changes = isCurrent ? [] : changedFields(v.snapshot, item);
              return (
                <li key={v._id} className={isCurrent ? "bg-indigo-50/40" : undefined}>
                  <div className="flex items-start gap-3 px-5 py-4">
                    <span
                      className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full font-mono text-xs font-semibold ${
                        isCurrent ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      v{v.versionNumber}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isCurrent && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700">
                            Current
                          </span>
                        )}
                        {isLive && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                            Live
                          </span>
                        )}
                        <StatusBadge status={v.reviewStatus} />
                      </div>
                      <p className="mt-1 truncate text-sm font-medium text-slate-900">{v.snapshot.title}</p>
                      <p className="text-xs text-slate-500">
                        {v.authorId?.name ?? "Deleted user"} ·{" "}
                        <time dateTime={v.createdAt} title={formatDateTime(v.createdAt)}>
                          {formatRelative(v.createdAt)}
                        </time>
                        {v.restoredFromVersionNumber !== null && (
                          <span className="text-slate-600"> · Restored from v{v.restoredFromVersionNumber}</span>
                        )}
                      </p>
                      {!isCurrent && (
                        <p className="mt-1 text-xs text-slate-500">
                          {changes.length === 0
                            ? "Same content as the current version"
                            : `Differs from current: ${changes.map((f) => FIELD_LABELS[f]).join(", ")}`}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : v._id)}
                          aria-expanded={isOpen}
                          className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                        >
                          {isOpen ? "Hide content" : "View content"}
                        </button>
                        <Link
                          href={`/content/${item._id}/versions/${v._id}`}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          Open version
                        </Link>
                        {canRestore && !isCurrent && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreError(null);
                              setRestoring(v);
                            }}
                            className="text-xs font-medium text-slate-700 hover:text-slate-900"
                          >
                            Restore this version
                          </button>
                        )}
                      </div>

                      {isOpen && <SnapshotPreview snapshot={v.snapshot} changes={changes} />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {versions.hasNextPage && (
          <div className="p-4 text-center">
            <Button
              variant="secondary"
              onClick={() => void versions.fetchNextPage()}
              loading={versions.isFetchingNextPage}
            >
              Load older versions
            </Button>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={restoring !== null}
        title={`Restore v${restoring?.versionNumber}?`}
        confirmLabel={`Restore v${restoring?.versionNumber}`}
        busy={restore.isPending}
        error={restoreError}
        onConfirm={() => restoring && restore.mutate(restoring)}
        onClose={() => setRestoring(null)}
        message={
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              Creates <strong>v{item.currentVersionNumber + 1}</strong> with the content of v
              {restoring?.versionNumber}. Nothing in the history is overwritten or deleted.
            </li>
            <li>The new version starts as a draft and needs review before it can be published.</li>
            {liveVersionNumber !== null && (
              <li>The live version (v{liveVersionNumber}) stays live until a new version is published.</li>
            )}
            {hasUnsavedEdits && (
              <li className="font-medium text-amber-800">Your unsaved edits in the editor will be discarded.</li>
            )}
          </ul>
        }
      />
    </>
  );
}

function changedFields(snapshot: ContentSnapshot, item: ContentItem) {
  return SNAPSHOT_FIELDS.filter((f) => {
    if (f === "body" && item.body === undefined) return false;
    return (snapshot[f] ?? null) !== (item[f] ?? null);
  });
}

function SnapshotPreview({
  snapshot,
  changes,
}: {
  snapshot: ContentSnapshot;
  changes: (typeof SNAPSHOT_FIELDS)[number][];
}) {
  const mark = (f: (typeof SNAPSHOT_FIELDS)[number]) =>
    changes.includes(f) ? "bg-amber-50 ring-1 ring-amber-200 ring-inset" : "";
  return (
    <dl className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm">
      {(["title", "slug", "contentType", "category"] as const).map((f) => (
        <div key={f} className={`flex gap-3 rounded px-1 ${mark(f)}`}>
          <dt className="w-16 shrink-0 text-slate-500">{FIELD_LABELS[f]}</dt>
          <dd className={`min-w-0 break-words text-slate-900 ${f === "slug" ? "font-mono text-xs leading-5" : ""}`}>
            {snapshot[f] || <span className="text-slate-400">—</span>}
          </dd>
        </div>
      ))}
      <div className={`rounded px-1 ${mark("body")}`}>
        <dt className="flex items-center gap-1 text-slate-500">
          <Icon name="content" className="h-3.5 w-3.5" /> Body
        </dt>
        <dd className="mt-1 max-h-60 overflow-y-auto text-sm whitespace-pre-wrap text-slate-700">
          {snapshot.body || <span className="text-slate-400">Empty</span>}
        </dd>
      </div>
    </dl>
  );
}
