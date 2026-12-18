"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { ReviewActions, SubmitForReviewButton } from "@/components/content/review-actions";
import { LocaleBadge, StatusBadge } from "@/components/content/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Loading } from "@/components/ui/loading";
import { useAuth } from "@/context/auth-context";
import { api, getErrorStatus } from "@/lib/api";
import {
  SNAPSHOT_FIELDS,
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  refName,
  type ContentItem,
  type ContentVersion,
  type ReviewEvent,
} from "@/lib/content";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

const FIELD_LABELS: Record<(typeof SNAPSHOT_FIELDS)[number], string> = {
  title: "Title",
  slug: "Slug",
  body: "Body",
  contentType: "Type",
  category: "Category",
};

export function VersionViewRoute() {
  const { id, versionId } = useParams<{ id: string; versionId: string }>();
  const { activeTenant } = useAuth();
  if (!OBJECT_ID.test(id) || !OBJECT_ID.test(versionId)) return <NotFound />;
  return <VersionView key={`${activeTenant?.id}:${versionId}`} id={id} versionId={versionId} />;
}

function NotFound() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <EmptyState
        icon="content"
        title="Version not found"
        description="The content may have been deleted, or it belongs to a different tenant."
        action={
          <Link href="/content" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
            Back to content
          </Link>
        }
      />
    </div>
  );
}

function VersionView({ id, versionId }: { id: string; versionId: string }) {
  const { user, activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const notFoundRetry = (count: number, error: unknown) => getErrorStatus(error) !== 404 && count < 2;

  const itemQuery = useQuery({
    queryKey: contentKeys.item(tenantId, id),
    queryFn: async ({ signal }) => (await api.get<ContentItem>(`/content/${id}`, { signal })).data,
    retry: notFoundRetry,
  });
  const versionQuery = useQuery({
    queryKey: contentKeys.version(tenantId, id, versionId),
    queryFn: async ({ signal }) =>
      (await api.get<ContentVersion>(`/content/${id}/versions/${versionId}`, { signal })).data,
    retry: notFoundRetry,
  });

  const item = itemQuery.data;
  const version = versionQuery.data;
  // What a reviewer most wants: what changes compared with what is live now.
  const liveId = item?.publishedVersionId ?? null;
  const liveQuery = useQuery({
    queryKey: contentKeys.version(tenantId, id, liveId ?? ""),
    queryFn: async ({ signal }) =>
      (await api.get<ContentVersion>(`/content/${id}/versions/${liveId}`, { signal })).data,
    enabled: liveId !== null && liveId !== versionId,
  });

  if (itemQuery.isPending || versionQuery.isPending) return <Loading label="Loading version…" />;
  const error = itemQuery.error ?? versionQuery.error;
  if (error) {
    if (getErrorStatus(error) === 404) return <NotFound />;
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <ErrorState
          title="Couldn't load this version"
          error={error}
          onRetry={() => {
            void itemQuery.refetch();
            void versionQuery.refetch();
          }}
        />
      </div>
    );
  }
  if (!item || !version) return null;

  const isCurrent = version._id === item.currentVersionId;
  const isLive = version._id === item.publishedVersionId;
  const live = liveId === versionId ? version : liveQuery.data;
  const changedSinceLive = live && !isLive ? SNAPSHOT_FIELDS.filter((f) => (live.snapshot[f] ?? null) !== (version.snapshot[f] ?? null)) : [];
  const snap = version.snapshot;

  return (
    <>
      <nav className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {hasPermission("review.approve") && (
          <Link href="/reviews" className="text-slate-500 hover:text-slate-800">
            ← Reviews
          </Link>
        )}
        <Link href={`/content/${id}`} className="text-slate-500 hover:text-slate-800">
          Open “{item.title}” in the editor
        </Link>
      </nav>

      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-sm font-semibold text-white">
            v{version.versionNumber}
          </span>
          <StatusBadge status={version.reviewStatus} />
          <LocaleBadge locale={item.locale} />
          {isCurrent ? (
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700">Current</span>
          ) : (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
              Superseded by v{item.currentVersionNumber}
            </span>
          )}
          {isLive && (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Live</span>
          )}
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight break-words text-slate-900">{snap.title}</h1>
        <p className="mt-1 text-sm text-slate-500">
          Written by {refName(version.authorId, user?.id, "a deleted user")}{" "}
          <time dateTime={version.createdAt} title={formatDateTime(version.createdAt)}>
            {formatRelative(version.createdAt)}
          </time>
          {version.restoredFromVersionNumber !== null && <> · restored from v{version.restoredFromVersionNumber}</>}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Snapshot */}
        <article className="rounded-xl border border-slate-200 bg-white">
          {live && !isLive && (
            <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 text-sm text-slate-600">
              {changedSinceLive.length === 0 ? (
                <>Same content as the live version (v{live.versionNumber}).</>
              ) : (
                <>
                  Changed since live v{live.versionNumber}:{" "}
                  {changedSinceLive.map((f) => (
                    <span key={f} className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                      {FIELD_LABELS[f]}
                    </span>
                  ))}
                </>
              )}
            </div>
          )}
          {!liveId && (
            <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 text-sm text-slate-600">
              Nothing of this item is live yet; this would be its first publication.
            </div>
          )}
          <dl className="grid gap-4 p-5 text-sm sm:grid-cols-2">
            <SnapField label="Slug" changed={changedSinceLive.includes("slug")}>
              <span className="font-mono">/{snap.slug}</span>
            </SnapField>
            <SnapField label="Language">{localeName(item.locale)}</SnapField>
            <SnapField label="Type" changed={changedSinceLive.includes("contentType")}>
              {snap.contentType}
            </SnapField>
            <SnapField label="Category" changed={changedSinceLive.includes("category")}>
              {snap.category ?? <span className="text-slate-400">None</span>}
            </SnapField>
          </dl>
          <div className="border-t border-slate-100 p-5">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-500">
              Body
              {changedSinceLive.includes("body") && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">changed</span>
              )}
            </h2>
            {snap.body ? (
              <div className="text-[0.95rem] leading-relaxed break-words whitespace-pre-wrap text-slate-800">
                {snap.body}
              </div>
            ) : (
              <p className="text-sm text-slate-400">Empty</p>
            )}
          </div>
        </article>

        <aside className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="review-heading">
            <h2 id="review-heading" className="mb-3 font-semibold text-slate-900">
              Review
            </h2>
            <ReviewPanel item={item} version={version} isCurrent={isCurrent} />
          </section>

          {(version.reviewHistory?.length ?? 0) > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="history-heading">
              <h2 id="history-heading" className="mb-3 font-semibold text-slate-900">
                Review history
              </h2>
              <ol className="space-y-3 border-l border-slate-200 pl-4">
                {[...(version.reviewHistory ?? [])].reverse().map((e, i) => (
                  <HistoryEvent key={i} event={e} meId={user?.id} />
                ))}
              </ol>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

function ReviewPanel({ item, version, isCurrent }: { item: ContentItem; version: ContentVersion; isCurrent: boolean }) {
  const { user, hasPermission } = useAuth();
  const s = version.reviewStatus;

  if (s === "in_review") {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">
          Submitted by {refName(version.submittedBy, user?.id, "unknown")}
          {version.submittedAt && <> {formatRelative(version.submittedAt)}</>}.
        </p>
        {version.decision === "revoked" && version.reason && (
          <Note tone="amber" title="An earlier approval was revoked">
            {version.reason}
          </Note>
        )}
        {isCurrent ? (
          hasPermission("review.approve") ? (
            <ReviewActions
              layout="stacked"
              target={{ contentId: item._id, title: version.snapshot.title, version }}
            />
          ) : (
            <p className="text-slate-500">Waiting for a reviewer.</p>
          )
        ) : (
          <Note tone="slate" title="Superseded">
            A newer version exists, so this one can no longer be approved.{" "}
            <Link href={`/content/${item._id}/versions/${item.currentVersionId}`} className="font-medium underline">
              Review v{item.currentVersionNumber}
            </Link>
          </Note>
        )}
      </div>
    );
  }

  if (s === "rejected") {
    return (
      <div className="space-y-3 text-sm">
        <Note tone="red" title={`Rejected by ${refName(version.reviewerId, user?.id, "a reviewer")}${version.decidedAt ? ` ${formatRelative(version.decidedAt)}` : ""}`}>
          {version.reason}
        </Note>
        <p className="text-slate-500">
          A rejected version is closed. Edit the content to create a new version, then submit that.
        </p>
      </div>
    );
  }

  if (s === "approved") {
    return (
      <div className="space-y-3 text-sm">
        <Note tone="emerald" title={`Approved by ${refName(version.reviewerId, user?.id, "a reviewer")}${version.decidedAt ? ` ${formatRelative(version.decidedAt)}` : ""}`}>
          {version.reason || "Ready to be published or scheduled."}
        </Note>
      </div>
    );
  }

  // draft
  return (
    <div className="space-y-3 text-sm">
      <p className="text-slate-600">This version has not been submitted for review.</p>
      {isCurrent && hasPermission("review.submit") ? (
        <SubmitForReviewButton contentId={item._id} version={version} />
      ) : (
        !isCurrent && <p className="text-slate-500">Only the current version (v{item.currentVersionNumber}) can be submitted.</p>
      )}
    </div>
  );
}

const ACTION_TEXT: Record<ReviewEvent["action"], string> = {
  submitted: "submitted for review",
  approved: "approved",
  rejected: "rejected",
  revoked: "revoked the approval",
};

function HistoryEvent({ event, meId }: { event: ReviewEvent; meId?: string }) {
  const name = refName(event.actorId, meId, "A reviewer");
  return (
    <li className="relative text-sm">
      <span aria-hidden="true" className="absolute top-1.5 -left-[1.3rem] h-2 w-2 rounded-full bg-slate-300" />
      <p className="text-slate-800">
        <span className="font-medium">{name.charAt(0).toUpperCase() + name.slice(1)}</span> {ACTION_TEXT[event.action]}
      </p>
      <p className="text-xs text-slate-500">
        <time dateTime={event.at} title={formatDateTime(event.at)}>
          {formatRelative(event.at)}
        </time>
      </p>
      {event.reason && (
        <p className="mt-1 rounded-lg bg-slate-50 p-2 text-sm whitespace-pre-wrap text-slate-700">{event.reason}</p>
      )}
    </li>
  );
}

function Note({
  tone,
  title,
  children,
}: {
  tone: "red" | "amber" | "emerald" | "slate";
  title: string;
  children?: ReactNode;
}) {
  const styles = {
    red: "border-red-200 bg-red-50 text-red-900",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-900",
    slate: "border-slate-200 bg-slate-50 text-slate-700",
  }[tone];
  return (
    <div className={`rounded-lg border p-3 ${styles}`}>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 whitespace-pre-wrap">{children}</div>}
    </div>
  );
}

function SnapField({ label, changed = false, children }: { label: string; changed?: boolean; children: ReactNode }) {
  return (
    <div className={`rounded-lg p-2 ${changed ? "bg-amber-50 ring-1 ring-amber-200 ring-inset" : ""}`}>
      <dt className="text-xs text-slate-500">
        {label}
        {changed && <span className="ml-1 text-amber-800">· changed</span>}
      </dt>
      <dd className="mt-0.5 break-words text-slate-900">{children}</dd>
    </div>
  );
}
