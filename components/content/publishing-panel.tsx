"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { fieldAria, inputClass } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows, Spinner } from "@/components/ui/loading";
import { ConfirmDialog } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import {
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  refName,
  type ContentItem,
  type ContentVersion,
  type PublicationEntry,
  type PublishSchedule,
} from "@/lib/content";
import type { Paginated } from "@/lib/types";

/* ---------- Date helpers for <input type="datetime-local">, which works in local time ---------- */

const pad = (n: number) => String(n).padStart(2, "0");

/** A Date as the input's "YYYY-MM-DDTHH:mm", in the browser's time zone. */
export function toLocalInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

/** A sensible default: an hour from now, rounded up to the next quarter hour. */
function defaultRunAt(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15);
  return toLocalInputValue(d);
}

function timeZoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "your local time";
  }
}

/** The server requires runAt in the future; leave a margin for the request itself. */
const MIN_LEAD_MS = 60_000;

/* ---------- Data ---------- */

/** The item's schedules. While one is active it is polled, so the panel follows the worker. */
function useSchedules(item: ContentItem) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const key = contentKeys.schedules(tenantId, item._id);

  return useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const before = queryClient.getQueryData<Paginated<PublishSchedule>>(key)?.items.find((s) => s.active);
      const { data } = await api.get<Paginated<PublishSchedule>>(`/content/${item._id}/schedules`, {
        params: { limit: 5 },
        signal,
      });
      // The worker finished a schedule this page was watching: refresh the item, versions and history.
      const after = before && data.items.find((s) => s._id === before._id);
      if (after && !after.active && after.status !== "cancelled") {
        void queryClient.invalidateQueries({
          queryKey: contentKeys.all(tenantId),
          predicate: (q) => !(q.queryKey[2] === "schedules" && q.queryKey[3] === item._id),
        });
        if (after.status === "done") {
          toast.success(`Scheduled publish ran: v${after.versionNumber} is live`, after.outcome ?? undefined);
        } else {
          toast.error(`Scheduled publish of v${after.versionNumber} was skipped`, after.outcome ?? undefined);
        }
      }
      return data;
    },
    refetchInterval: (query) => {
      const active = query.state.data?.items.find((s) => s.active);
      if (!active) return false;
      // The worker runs every 30 seconds; look often once it is due.
      return new Date(active.runAt).getTime() - Date.now() < 60_000 ? 5_000 : 30_000;
    },
  });
}

/**
 * The version a publisher would put live: the newest approved version newer
 * than the live one (an older approved version would be a rollback, which
 * the version view does not offer from here).
 */
function usePublishCandidate(item: ContentItem, liveVersionNumber: number | null) {
  const { activeTenant } = useAuth();
  const versions = useQuery({
    queryKey: contentKeys.recentVersions(activeTenant?.id ?? null, item._id),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<ContentVersion>>(`/content/${item._id}/versions`, {
          params: { limit: 20 },
          signal,
        })
      ).data,
  });
  const liveKnown = item.publishedVersionId === null || liveVersionNumber !== null;
  const candidate =
    liveKnown && versions.data
      ? (versions.data.items.find(
          (v) =>
            v.reviewStatus === "approved" &&
            v._id !== item.publishedVersionId &&
            (liveVersionNumber === null || v.versionNumber > liveVersionNumber),
        ) ?? null)
      : null;
  return { candidate, loading: versions.isPending || !liveKnown, error: versions.error };
}

/* ---------- Panel ---------- */

/** Publish now, schedule, cancel a schedule, unpublish: each shown only with its permission. */
export function PublishingPanel({
  item,
  liveVersionNumber,
}: {
  item: ContentItem;
  liveVersionNumber: number | null;
}) {
  const { hasPermission, user, activeTenant } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const tenantId = activeTenant?.id ?? null;

  const canPublish = hasPermission("publish.publish");
  const canSchedule = hasPermission("publish.schedule");
  const canUnpublish = hasPermission("publish.unpublish");

  const schedules = useSchedules(item);
  const { candidate, loading: candidateLoading, error: candidateError } = usePublishCandidate(
    item,
    liveVersionNumber,
  );
  const active = schedules.data?.items.find((s) => s.active) ?? null;
  const latest = schedules.data?.items[0] ?? null;
  const lastSkipped = !active && latest?.status === "skipped" ? latest : null;

  const [confirm, setConfirm] = useState<"publish" | "unpublish" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });

  const publish = useMutation({
    mutationFn: async (version: { _id: string; versionNumber: number }) =>
      (
        await api.post<{ content: ContentItem; alreadyPublished: boolean }>(
          `/content/${item._id}/versions/${version._id}/publish`,
        )
      ).data,
    onSuccess: async ({ content, alreadyPublished }, version) => {
      queryClient.setQueryData(contentKeys.item(tenantId, item._id), content);
      await refresh();
      setConfirm(null);
      if (alreadyPublished) toast.info(`v${version.versionNumber} was already live`);
      else toast.success(`Published v${version.versionNumber}`, `“${item.title}” (${item.locale}) is live.`);
    },
    onError: async (error) => {
      setActionError(getErrorMessage(error));
      if (getErrorStatus(error) === 409) await refresh(); // approval revoked meanwhile
    },
  });

  const unpublish = useMutation({
    mutationFn: async () =>
      (await api.post<{ content: ContentItem; alreadyUnpublished: boolean }>(`/content/${item._id}/unpublish`))
        .data,
    onSuccess: async ({ content, alreadyUnpublished }) => {
      queryClient.setQueryData(contentKeys.item(tenantId, item._id), content);
      await refresh();
      setConfirm(null);
      if (alreadyUnpublished) toast.info("It was already offline");
      else toast.success("Unpublished", `“${item.title}” (${item.locale}) is offline. Other languages are unchanged.`);
    },
    onError: (error) => setActionError(getErrorMessage(error)),
  });

  const cancel = useMutation({
    mutationFn: async (schedule: PublishSchedule) =>
      (await api.post<PublishSchedule>(`/content/${item._id}/schedules/${schedule._id}/cancel`)).data,
    onSuccess: async (schedule) => {
      await refresh();
      toast.success("Schedule cancelled", `v${schedule.versionNumber} will not be published automatically.`);
    },
    onError: async (error) => {
      // 409: the worker claimed it meanwhile.
      toast.error("Couldn't cancel the schedule", getErrorMessage(error));
      await refresh();
    },
  });

  const isLive = item.publishedVersionId !== null;
  const noActions = !canPublish && !canSchedule && !canUnpublish;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm" aria-labelledby="publishing-heading">
      <div className="flex items-center justify-between gap-2">
        <h2 id="publishing-heading" className="font-semibold text-slate-900">
          Publishing
        </h2>
        <Link href="/schedules" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
          All schedules
        </Link>
      </div>

      {/* What is live */}
      <p className="mt-3 flex items-center gap-2 text-slate-700">
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${isLive ? "bg-emerald-500" : "bg-slate-300"}`}
        />
        {isLive ? (
          <span>
            <span className="font-medium text-slate-900">
              v{liveVersionNumber ?? "…"} is live
            </span>{" "}
            in {localeName(item.locale)}
          </span>
        ) : (
          <span>Not live in {localeName(item.locale)}</span>
        )}
      </p>

      {/* Active schedule */}
      {schedules.isPending ? (
        <div className="mt-3 flex items-center gap-2 text-slate-500">
          <Spinner className="h-4 w-4" /> Checking schedules…
        </div>
      ) : schedules.isError ? (
        <p className="mt-3 text-red-600">Couldn&apos;t load schedules: {getErrorMessage(schedules.error)}</p>
      ) : (
        active && (
          <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-violet-900">
            <div className="flex items-start gap-2">
              <Icon name="calendar" className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p>
                  <span className="font-medium">v{active.versionNumber}</span>{" "}
                  {active.status === "processing" ? "is being published now" : "publishes"}{" "}
                  <time dateTime={active.runAt} className="font-medium">
                    {formatDateTime(active.runAt)}
                  </time>
                </p>
                <p className="mt-0.5 text-xs text-violet-700">
                  {formatRelative(active.runAt)} · scheduled by {refName(active.createdBy, user?.id)}
                </p>
                {active.lastError && (
                  <p className="mt-1 text-xs text-amber-800">
                    Last attempt failed and will be retried: {active.lastError}
                  </p>
                )}
              </div>
            </div>
            {canSchedule && active.status === "pending" && (
              <Button
                variant="secondary"
                className="mt-3 w-full"
                loading={cancel.isPending}
                onClick={() => cancel.mutate(active)}
              >
                Cancel schedule
              </Button>
            )}
          </div>
        )
      )}

      {lastSkipped && (
        <div className="mt-3 flex gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-orange-900">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            The schedule for v{lastSkipped.versionNumber} was skipped
            {lastSkipped.processedAt && <> {formatRelative(lastSkipped.processedAt)}</>}
            {lastSkipped.outcome && <>: {lastSkipped.outcome}</>}.
          </p>
        </div>
      )}

      {/* What can be published */}
      {(canPublish || canSchedule) && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          {candidateLoading ? (
            <div className="flex items-center gap-2 text-slate-500">
              <Spinner className="h-4 w-4" /> Finding approved versions…
            </div>
          ) : candidateError ? (
            <p className="text-red-600">{getErrorMessage(candidateError)}</p>
          ) : candidate ? (
            <div className="space-y-3">
              <p className="text-slate-700">
                <Link
                  href={`/content/${item._id}/versions/${candidate._id}`}
                  className="font-medium text-indigo-600 hover:text-indigo-700"
                >
                  v{candidate.versionNumber}
                </Link>{" "}
                is approved and ready to publish
                {candidate._id !== item.currentVersionId && (
                  <span className="text-slate-500"> (the current draft, v{item.currentVersionNumber}, is newer)</span>
                )}
                .
              </p>
              {canPublish && (
                <Button
                  className="w-full"
                  onClick={() => {
                    setActionError(null);
                    setConfirm("publish");
                  }}
                >
                  <Icon name="publishing" className="h-4 w-4" />
                  Publish v{candidate.versionNumber} now
                </Button>
              )}
              {canSchedule &&
                (active ? (
                  <p className="text-xs text-slate-500">
                    To schedule a different time, cancel the current schedule first.
                  </p>
                ) : (
                  <ScheduleForm item={item} version={candidate} />
                ))}
            </div>
          ) : (
            <p className="text-slate-500">{noCandidateReason(item, isLive)}</p>
          )}
        </div>
      )}

      {canUnpublish && isLive && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          <Button
            variant="dangerGhost"
            className="w-full"
            onClick={() => {
              setActionError(null);
              setConfirm("unpublish");
            }}
          >
            <Icon name="offline" className="h-4 w-4" />
            Unpublish
          </Button>
        </div>
      )}

      {noActions && (
        <p className="mt-4 flex gap-2 border-t border-slate-100 pt-4 text-slate-500">
          <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
          Your role can&apos;t publish, schedule or unpublish content.
        </p>
      )}

      {candidate && (
        <ConfirmDialog
          open={confirm === "publish"}
          title={`Publish v${candidate.versionNumber}?`}
          confirmLabel={`Publish v${candidate.versionNumber}`}
          confirmVariant="primary"
          busy={publish.isPending}
          error={actionError}
          onConfirm={() => publish.mutate(candidate)}
          onClose={() => setConfirm(null)}
          message={
            <>
              <p>
                <span className="font-medium text-slate-900">{item.title}</span> ({localeName(item.locale)}) goes live
                {isLive && liveVersionNumber !== null ? <>, replacing v{liveVersionNumber}</> : null}. Other languages
                are not affected.
              </p>
              {active && (
                <p className="mt-2">
                  The schedule for v{active.versionNumber} on {formatDateTime(active.runAt)} stays in place; cancel it
                  if it is no longer wanted.
                </p>
              )}
            </>
          }
        />
      )}
      <ConfirmDialog
        open={confirm === "unpublish"}
        title="Unpublish this content?"
        confirmLabel="Unpublish"
        busy={unpublish.isPending}
        error={actionError}
        onConfirm={() => unpublish.mutate()}
        onClose={() => setConfirm(null)}
        message={
          <>
            v{liveVersionNumber ?? "?"} of <span className="font-medium text-slate-900">{item.title}</span> is taken
            offline in {localeName(item.locale)}. Other languages stay published, and nothing is deleted: an approved
            version can be published again later.
          </>
        }
      />
    </section>
  );
}

function noCandidateReason(item: ContentItem, isLive: boolean): string {
  const v = item.currentVersionNumber;
  switch (item.status) {
    case "in_review":
      return `v${v} is in review. It can be published once it is approved.`;
    case "rejected":
      return `v${v} was rejected. Edit and resubmit it; only approved versions can be published.`;
    case "draft":
      return `v${v} is a draft. Submit it for review; only approved versions can be published.`;
    default:
      return isLive
        ? "The live version is the newest approved version. Nothing new to publish."
        : "No approved version to publish yet.";
  }
}

/* ---------- Schedule ---------- */

function ScheduleForm({ item, version }: { item: ContentItem; version: ContentVersion }) {
  const id = useId();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant } = useAuth();
  const [value, setValue] = useState(defaultRunAt);
  const [error, setError] = useState<string | null>(null);

  const schedule = useMutation({
    mutationFn: async (runAt: Date) =>
      (
        await api.post<PublishSchedule>(`/content/${item._id}/versions/${version._id}/schedule`, {
          runAt: runAt.toISOString(),
        })
      ).data,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(activeTenant?.id ?? null) });
      toast.success(
        `v${created.versionNumber} scheduled`,
        `Publishes ${formatDateTime(created.runAt)} (${formatRelative(created.runAt)}).`,
      );
    },
    onError: async (e) => {
      setError(getErrorMessage(e));
      // 409: approval revoked, published meanwhile, or someone else scheduled it.
      if (getErrorStatus(e) === 409) {
        await queryClient.invalidateQueries({ queryKey: contentKeys.all(activeTenant?.id ?? null) });
      }
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const runAt = new Date(value);
    if (!value || Number.isNaN(runAt.getTime())) {
      setError("Pick a date and time.");
      return;
    }
    if (runAt.getTime() - Date.now() < MIN_LEAD_MS) {
      setError("Pick a time at least a minute from now.");
      return;
    }
    setError(null);
    schedule.mutate(runAt);
  }

  const hintId = `${id}-hint`;
  return (
    <form noValidate onSubmit={submit} className="space-y-2 rounded-lg border border-slate-200 p-3">
      <label htmlFor={id} className="block font-medium text-slate-700">
        Or schedule v{version.versionNumber}
      </label>
      <input
        {...fieldAria(id, error ?? undefined, true)}
        aria-describedby={error ? `${id}-error` : hintId}
        type="datetime-local"
        value={value}
        min={toLocalInputValue(new Date())}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        className={inputClass(Boolean(error))}
      />
      {error ? (
        <p id={`${id}-error`} className="text-sm text-red-600">
          {error}
        </p>
      ) : (
        <p id={hintId} className="text-xs text-slate-500">
          In your time zone ({timeZoneName()}). Approval is checked again when it runs.
        </p>
      )}
      <Button type="submit" variant="secondary" className="w-full" loading={schedule.isPending}>
        <Icon name="calendar" className="h-4 w-4" />
        Schedule
      </Button>
    </form>
  );
}

/* ---------- Publication history ---------- */

const HISTORY_LIMIT = 10;

export function PublicationHistory({ item }: { item: ContentItem }) {
  const { user, activeTenant } = useAuth();
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: contentKeys.publications(activeTenant?.id ?? null, item._id, { page }),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<PublicationEntry>>(`/content/${item._id}/publications`, {
          params: { page, limit: HISTORY_LIMIT },
          signal,
        })
      ).data,
    placeholderData: (previous) => previous,
  });

  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white" aria-labelledby="pub-history">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 id="pub-history" className="font-semibold text-slate-900">
          Publication history
        </h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Every change to what is live in {localeName(item.locale)}, newest first.
        </p>
      </div>

      {history.isPending ? (
        <div className="p-5">
          <SkeletonRows rows={3} />
        </div>
      ) : history.isError ? (
        <ErrorState
          title="Couldn't load publication history"
          error={history.error}
          onRetry={() => void history.refetch()}
          retrying={history.isFetching}
        />
      ) : history.data.items.length === 0 ? (
        <EmptyState
          icon="publishing"
          title="Never published"
          description="Publishing or unpublishing this content is recorded here."
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs tracking-wide text-slate-500 uppercase">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">When</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Action</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Version</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">By</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Via</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 ${history.isPlaceholderData ? "opacity-60" : ""}`}>
                {history.data.items.map((entry) => (
                  <tr key={entry._id}>
                    <td className="px-5 py-3 whitespace-nowrap text-slate-700">
                      <time dateTime={entry.createdAt} title={formatRelative(entry.createdAt)}>
                        {formatDateTime(entry.createdAt)}
                      </time>
                    </td>
                    <td className="px-5 py-3">
                      {entry.action === "published" ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
                          Published
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-slate-400" />
                          Unpublished
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <Link
                        href={`/content/${item._id}/versions/${entry.versionId}`}
                        className="font-medium text-indigo-600 hover:text-indigo-700"
                      >
                        v{entry.versionNumber}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{refName(entry.actorId, user?.id, "a deleted user")}</td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      {entry.source === "schedule" ? (
                        <span className="inline-flex items-center gap-1 text-violet-700" title="Run by the scheduler; By is who scheduled it">
                          <Icon name="calendar" className="h-3.5 w-3.5" />
                          Schedule
                        </span>
                      ) : (
                        <span className="text-slate-600">Manual</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {history.data.total > HISTORY_LIMIT && (
            <Pagination
              page={page}
              limit={HISTORY_LIMIT}
              total={history.data.total}
              onPageChange={setPage}
              disabled={history.isFetching}
            />
          )}
        </>
      )}
    </section>
  );
}
