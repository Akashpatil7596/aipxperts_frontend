"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  ContentForm,
  StaleVersionError,
  type ContentFormValues,
} from "@/components/content/content-form";
import { PublicationHistory, PublishingPanel } from "@/components/content/publishing-panel";
import { SubmitForReviewButton } from "@/components/content/review-actions";
import { LocaleBadge, StatusBadge } from "@/components/content/status-badge";
import { TranslationsPanel } from "@/components/content/translations-panel";
import { VersionHistoryDrawer } from "@/components/content/version-history-drawer";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { Loading } from "@/components/ui/loading";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import {
  SNAPSHOT_FIELDS,
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  refName,
  type ContentItem,
  type ContentVersion,
} from "@/lib/content";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export function EditContentRoute() {
  const { id } = useParams<{ id: string }>();
  const { activeTenant } = useAuth();
  if (!OBJECT_ID.test(id)) return <NotFound />;
  // Fresh state per item and per tenant (drawer, dialogs, form baseline).
  return <EditContent key={`${activeTenant?.id}:${id}`} id={id} />;
}

function NotFound() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <EmptyState
        icon="content"
        title="Content not found"
        description="It may have been deleted, or it belongs to a different tenant."
        action={
          <Link href="/content" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
            Back to content
          </Link>
        }
      />
    </div>
  );
}

function EditContent({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const canEdit = hasPermission("content.edit");

  const [historyOpen, setHistoryOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const itemQuery = useQuery({
    queryKey: contentKeys.item(tenantId, id),
    queryFn: async ({ signal }) => (await api.get<ContentItem>(`/content/${id}`, { signal })).data,
    retry: (count, error) => getErrorStatus(error) !== 404 && count < 2,
  });
  const item = itemQuery.data;

  /**
   * What the form was loaded from. A background refetch must not swap the
   * form's values under unsaved edits, so it only follows the server while
   * the form is clean; saves, restores and "Load latest" set it explicitly.
   */
  const [baseline, setBaseline] = useState<ContentItem | null>(null);
  if (item && (!baseline || (!dirty && item.currentVersionId !== baseline.currentVersionId))) {
    setBaseline(item);
  }

  // "Live version: vX" — the published version may be any older version.
  const publishedId = item?.publishedVersionId ?? null;
  const liveIsCurrent = publishedId !== null && publishedId === item?.currentVersionId;
  const liveQuery = useQuery({
    queryKey: contentKeys.version(tenantId, id, publishedId ?? ""),
    queryFn: async ({ signal }) =>
      (await api.get<ContentVersion>(`/content/${id}/versions/${publishedId}`, { signal })).data,
    enabled: publishedId !== null && !liveIsCurrent,
    staleTime: Infinity, // versions are immutable
  });
  const liveVersionNumber = !publishedId
    ? null
    : liveIsCurrent
      ? (item?.currentVersionNumber ?? null)
      : (liveQuery.data?.versionNumber ?? null);

  const remove = useMutation({
    mutationFn: async () => api.delete(`/content/${id}`),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: contentKeys.item(tenantId, id) });
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });
      toast.success("Content deleted", `${item?.title} (${item?.locale}). Other languages are not affected.`);
      router.replace("/content");
    },
    // 409 when it is published or scheduled.
    onError: (error) => setDeleteError(getErrorMessage(error)),
  });

  async function save(values: ContentFormValues, { force }: { force: boolean }) {
    if (!baseline) return;
    if (!force) {
      // The API applies a PATCH to whatever is current, so check first that
      // nobody saved a newer version since this form was loaded.
      const { data: latest } = await api.get<ContentItem>(`/content/${id}`);
      if (latest.currentVersionNumber !== baseline.currentVersionNumber) {
        queryClient.setQueryData(contentKeys.item(tenantId, id), latest);
        throw new StaleVersionError(latest.currentVersionNumber);
      }
    }

    // Send only the fields that differ, so a concurrent change to another
    // field is not reverted.
    const next = { ...values, category: values.category || null };
    const body: Partial<Record<(typeof SNAPSHOT_FIELDS)[number], string | null>> = {};
    for (const field of SNAPSHOT_FIELDS) {
      if (next[field] !== (baseline[field] ?? (field === "category" ? null : ""))) body[field] = next[field];
    }
    if (Object.keys(body).length === 0) {
      toast.info("No changes to save");
      return;
    }

    const { data: updated } = await api.patch<ContentItem>(`/content/${id}`, body);
    queryClient.setQueryData(contentKeys.item(tenantId, id), updated);
    void queryClient.invalidateQueries({
      queryKey: contentKeys.all(tenantId),
      predicate: (q) => q.queryKey[2] !== "item", // the item itself is already fresh
    });
    setDirty(false);
    setBaseline(updated);

    if (updated.currentVersionNumber === baseline.currentVersionNumber) {
      toast.info("No changes to save");
    } else {
      toast.success(
        `Saved as v${updated.currentVersionNumber}`,
        baseline.publishedVersionId
          ? "A new draft. The live version stays live until this one is approved and published."
          : "A new draft version.",
      );
    }
  }

  async function reloadLatest() {
    const { data } = await itemQuery.refetch();
    if (data) {
      setDirty(false);
      setBaseline(data);
    }
  }

  if (itemQuery.isPending) return <Loading label="Loading content…" />;
  if (itemQuery.isError) {
    if (getErrorStatus(itemQuery.error) === 404) return <NotFound />;
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <ErrorState
          title="Couldn't load this content"
          error={itemQuery.error}
          onRetry={() => void itemQuery.refetch()}
          retrying={itemQuery.isFetching}
        />
      </div>
    );
  }
  if (!item || !baseline) return null;

  return (
    <>
      <nav className="mb-2 text-sm">
        <Link href="/content" className="text-slate-500 hover:text-slate-800">
          ← Content
        </Link>
      </nav>

      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <LocaleBadge locale={item.locale} />
            <StatusBadge status={item.status} />
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight break-words text-slate-900">{item.title}</h1>
          <VersionLine
            liveVersionNumber={liveVersionNumber}
            liveLoading={publishedId !== null && !liveIsCurrent && liveQuery.isPending}
            liveIsCurrent={liveIsCurrent}
            currentVersionNumber={item.currentVersionNumber}
          />
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {hasPermission("review.submit") && item.status === "draft" && (
            <SubmitForReviewButton
              contentId={item._id}
              version={{ _id: item.currentVersionId, versionNumber: item.currentVersionNumber }}
              // Only saved versions can be reviewed.
              disabledReason={dirty ? "Save your changes first: only saved versions can be submitted" : null}
            />
          )}
          <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
            <Icon name="audit" className="h-4 w-4" />
            History
          </Button>
          {hasPermission("content.delete") && (
            <Button
              variant="dangerGhost"
              onClick={() => {
                setDeleteError(null);
                setDeleting(true);
              }}
            >
              <Icon name="trash" className="h-4 w-4" />
              Delete
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <ReviewStatusBanner item={item} />
          {!canEdit && (
            <div className="mb-5 flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
              You can view this content but your role cannot edit it.
            </div>
          )}
          <ContentForm
            // A new baseline (save, restore, "Load latest") starts a fresh form.
            key={baseline.currentVersionId}
            mode="edit"
            itemId={item._id}
            readOnly={!canEdit}
            initial={{
              locale: baseline.locale,
              title: baseline.title,
              slug: baseline.slug,
              contentType: baseline.contentType,
              category: baseline.category ?? "",
              body: baseline.body ?? "",
            }}
            onSave={save}
            onReload={() => void reloadLatest()}
            onDirtyChange={setDirty}
            footer={({ dirty: formDirty, saving }) =>
              canEdit && (
                <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-col gap-3 border-t border-slate-100 bg-white/95 px-5 py-4 backdrop-blur sm:-mx-6 sm:-mb-6 sm:flex-row sm:items-center sm:px-6">
                  <p className="flex-1 text-sm text-slate-500" aria-live="polite">
                    {formDirty
                      ? `Unsaved changes. Saving creates v${baseline.currentVersionNumber + 1}${
                          baseline.publishedVersionId ? "; the live version is not affected" : ""
                        }.`
                      : "All changes saved."}
                  </p>
                  <Button type="submit" loading={saving} disabled={!formDirty}>
                    Save draft
                  </Button>
                </div>
              )
            }
          />
        </div>

        <aside className="space-y-6">
          <PublishingPanel item={item} liveVersionNumber={liveVersionNumber} />
          <TranslationsPanel item={item} confirmLeave={dirty} />
          <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <h2 className="font-semibold text-slate-900">Details</h2>
            <dl className="mt-3 space-y-2">
              <Detail label="Language">{localeName(item.locale)}</Detail>
              <Detail label="Versions">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="font-medium text-indigo-600 hover:text-indigo-700"
                >
                  {item.currentVersionNumber} — view history
                </button>
              </Detail>
              <Detail label="Created">
                <span title={formatDateTime(item.createdAt)}>{formatRelative(item.createdAt)}</span>
              </Detail>
              <Detail label="Updated">
                <span title={formatDateTime(item.updatedAt)}>{formatRelative(item.updatedAt)}</span>
              </Detail>
            </dl>
          </section>
        </aside>
      </div>

      <PublicationHistory item={item} />

      <VersionHistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        item={item}
        liveVersionNumber={liveVersionNumber}
        hasUnsavedEdits={dirty}
        onRestored={(restored) => {
          setDirty(false);
          setBaseline(restored);
        }}
      />

      <ConfirmDialog
        open={deleting}
        title="Delete this content?"
        message={
          <>
            <span className="font-medium text-slate-900">{item.title}</span> ({localeName(item.locale)}) will be
            removed and its slug freed. Its version history is kept, and other languages are not affected. Published
            or scheduled content must be unpublished or unscheduled first.
          </>
        }
        confirmLabel="Delete"
        busy={remove.isPending}
        error={deleteError}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleting(false)}
      />
    </>
  );
}

/** Where the current version is in review, and what saving does to it. */
function ReviewStatusBanner({ item }: { item: ContentItem }) {
  const { user, activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const needsDecision = item.status === "rejected" || item.status === "approved";
  // The decision's reason or comment lives on the version.
  const current = useQuery({
    queryKey: contentKeys.version(tenantId, item._id, item.currentVersionId),
    queryFn: async ({ signal }) =>
      (await api.get<ContentVersion>(`/content/${item._id}/versions/${item.currentVersionId}`, { signal })).data,
    enabled: needsDecision,
  });
  const v = item.currentVersionNumber;
  const link = (
    <Link
      href={`/content/${item._id}/versions/${item.currentVersionId}`}
      className="font-medium whitespace-nowrap underline"
    >
      View v{v}
    </Link>
  );
  const box = "mb-5 rounded-lg border p-3 text-sm";

  if (item.status === "in_review") {
    return (
      <div className={`${box} border-amber-200 bg-amber-50 text-amber-900`} role="status">
        <p>
          <span className="font-medium">v{v} is awaiting review.</span> Saving changes creates v{v + 1} as a new draft,
          which has to be submitted again. {link}
        </p>
      </div>
    );
  }
  if (item.status === "rejected") {
    const version = current.data;
    return (
      <div className={`${box} border-red-200 bg-red-50 text-red-900`} role="status">
        <p className="font-medium">
          v{v} was rejected
          {version && <> by {refName(version.reviewerId, user?.id, "a reviewer")}</>}
          {version?.decidedAt && <> {formatRelative(version.decidedAt)}</>}.
        </p>
        {version?.reason && <p className="mt-1 whitespace-pre-wrap">“{version.reason}”</p>}
        <p className="mt-1">Edit and save to create a new version, then submit that for review. {link}</p>
      </div>
    );
  }
  if (item.status === "approved") {
    return (
      <div className={`${box} border-emerald-200 bg-emerald-50 text-emerald-900`} role="status">
        <p>
          <span className="font-medium">v{v} is approved</span> and ready to publish
          {current.data?.reason && <> (“{current.data.reason}”)</>}. Saving changes creates a new draft that needs
          another review. {link}
        </p>
      </div>
    );
  }
  return null;
}

/** "Live version: vX" vs "Current draft: vY". */
function VersionLine({
  liveVersionNumber,
  liveLoading,
  liveIsCurrent,
  currentVersionNumber,
}: {
  liveVersionNumber: number | null;
  liveLoading: boolean;
  liveIsCurrent: boolean;
  currentVersionNumber: number;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      {liveVersionNumber !== null || liveLoading ? (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
          Live version: {liveLoading ? "…" : `v${liveVersionNumber}`}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-slate-600">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-slate-400" />
          Not published
        </span>
      )}
      {liveIsCurrent ? (
        <span className="text-slate-500">The live version is the latest; editing creates a new draft.</span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1 font-medium text-indigo-800">
          Current draft: v{currentVersionNumber}
        </span>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right text-slate-900">{children}</dd>
    </div>
  );
}
