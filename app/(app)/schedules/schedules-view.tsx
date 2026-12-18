"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { LocaleBadge, ScheduleStatusBadge } from "@/components/content/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SkeletonRows } from "@/components/ui/loading";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage } from "@/lib/api";
import {
  COMMON_LOCALES,
  SCHEDULE_STATUS_META,
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  refName,
  type ScheduleStatus,
  type TenantSchedule,
} from "@/lib/content";
import type { Paginated } from "@/lib/types";

const LIMIT = 20;

type Tab = "upcoming" | "past";

const TABS: { value: Tab; label: string; statuses: ScheduleStatus[]; description: string }[] = [
  {
    value: "upcoming",
    label: "Upcoming",
    statuses: ["pending", "processing"],
    description: "Waiting to run, soonest first.",
  },
  {
    value: "past",
    label: "Past",
    statuses: ["done", "skipped", "cancelled"],
    description: "Finished, most recent first: published, skipped (with the reason), or cancelled.",
  },
];

export function SchedulesView() {
  const { activeTenant } = useAuth();
  // Remount per tenant: tab, filters and paging start over.
  return <Schedules key={activeTenant?.id} tenantId={activeTenant?.id ?? null} />;
}

function Schedules({ tenantId }: { tenantId: string | null }) {
  const { activeTenant, user, hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canCancel = hasPermission("publish.schedule");

  const [tab, setTab] = useState<Tab>("upcoming");
  const [status, setStatus] = useState<ScheduleStatus | "">("");
  const [locale, setLocale] = useState("");
  const [page, setPage] = useState(1);
  const current = TABS.find((t) => t.value === tab)!;

  const params = { when: tab, status, locale, page };
  const query = useQuery({
    queryKey: contentKeys.tenantSchedules(tenantId, params),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<TenantSchedule>>("/schedules", {
          params: {
            when: tab,
            status: status || undefined,
            locale: locale || undefined,
            page,
            limit: LIMIT,
          },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
    // Upcoming schedules move to Past when the worker (every 30s) runs them.
    refetchInterval: (q) => {
      if (tab !== "upcoming") return false;
      const soonest = q.state.data?.items[0];
      if (!soonest) return false;
      return new Date(soonest.runAt).getTime() - Date.now() < 60_000 ? 10_000 : 60_000;
    },
  });

  const cancel = useMutation({
    mutationFn: async (s: TenantSchedule) =>
      (await api.post(`/content/${s.contentId?._id}/schedules/${s._id}/cancel`)).data,
    onSuccess: async (_data, s) => {
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });
      toast.success("Schedule cancelled", `v${s.versionNumber} of “${s.contentId?.title}” will not be published.`);
    },
    onError: async (error) => {
      // 409: the worker claimed it meanwhile.
      toast.error("Couldn't cancel the schedule", getErrorMessage(error));
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });
    },
  });

  const filtered = Boolean(status || locale);
  const selectClass =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none";

  return (
    <>
      <PageHeader
        title="Schedules"
        description={<>Scheduled publications in {activeTenant?.name ?? "this tenant"}. Times are shown in your time zone.</>}
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center">
          <div role="tablist" aria-label="Schedules" className="inline-flex shrink-0 rounded-lg bg-slate-100 p-1">
            {TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={tab === t.value}
                onClick={() => {
                  setTab(t.value);
                  setStatus("");
                  setPage(1);
                }}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
                  tab === t.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="flex-1 text-sm text-slate-500">{current.description}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:w-96">
            <select
              aria-label="Status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as ScheduleStatus | "");
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="">All statuses</option>
              {current.statuses.map((s) => (
                <option key={s} value={s}>
                  {SCHEDULE_STATUS_META[s].label}
                </option>
              ))}
            </select>
            <select
              aria-label="Language"
              value={locale}
              onChange={(e) => {
                setLocale(e.target.value);
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="">All languages</option>
              {COMMON_LOCALES.map((l) => (
                <option key={l} value={l}>
                  {localeName(l)} ({l})
                </option>
              ))}
            </select>
          </div>
        </div>

        {query.isPending ? (
          <SkeletonRows rows={4} />
        ) : query.isError ? (
          <ErrorState
            title="Couldn't load schedules"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon="publishing"
            title={filtered ? "Nothing matches" : tab === "upcoming" ? "Nothing scheduled" : "No past schedules"}
            description={
              filtered
                ? "No schedules match these filters."
                : tab === "upcoming"
                  ? "Schedule an approved version from the content editor and it appears here."
                  : "Schedules that ran, were skipped or were cancelled appear here."
            }
          />
        ) : (
          <div className={query.isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
            <ul className="divide-y divide-slate-100">
              {query.data.items.map((s) => (
                <ScheduleRow
                  key={s._id}
                  schedule={s}
                  meId={user?.id}
                  canCancel={canCancel}
                  cancelling={cancel.isPending && cancel.variables?._id === s._id}
                  onCancel={() => cancel.mutate(s)}
                />
              ))}
            </ul>
            <Pagination
              page={page}
              limit={LIMIT}
              total={query.data.total}
              onPageChange={setPage}
              disabled={query.isFetching}
            />
          </div>
        )}
      </div>
    </>
  );
}

function ScheduleRow({
  schedule: s,
  meId,
  canCancel,
  cancelling,
  onCancel,
}: {
  schedule: TenantSchedule;
  meId: string | undefined;
  canCancel: boolean;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const content = s.contentId;
  const deleted = !content || content.deletedAt !== null;
  const title = content?.title ?? "Deleted content";

  return (
    <li className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <ScheduleStatusBadge status={s.status} />
          <LocaleBadge locale={s.locale} />
          <span className="font-mono text-xs text-slate-500">v{s.versionNumber}</span>
          {content && <span className="text-xs text-slate-400">{content.contentType}</span>}
        </div>
        {deleted ? (
          <p className="mt-1 font-medium text-slate-500">
            {title} <span className="text-xs font-normal">(deleted)</span>
          </p>
        ) : (
          <Link
            href={`/content/${content._id}`}
            className="mt-1 block font-medium break-words text-slate-900 hover:text-indigo-700 hover:underline"
          >
            {title}
          </Link>
        )}
        <p className="mt-0.5 text-sm text-slate-500">
          Scheduled by {refName(s.createdBy, meId, "a deleted user")}{" "}
          <time dateTime={s.createdAt} title={formatDateTime(s.createdAt)}>
            {formatRelative(s.createdAt)}
          </time>
        </p>
        <Outcome schedule={s} meId={meId} />
      </div>

      <div className="flex shrink-0 flex-row items-center justify-between gap-3 lg:flex-col lg:items-end">
        <div className="text-sm lg:text-right">
          <p className="text-xs tracking-wide text-slate-400 uppercase">
            {s.status === "pending" || s.status === "processing" ? "Runs" : "Was due"}
          </p>
          <time dateTime={s.runAt} className="font-medium text-slate-900">
            {formatDateTime(s.runAt)}
          </time>
          <p className="text-xs text-slate-500">{formatRelative(s.runAt)}</p>
        </div>
        {canCancel && s.status === "pending" && !deleted && (
          <Button variant="secondary" className="px-3 py-1.5" loading={cancelling} onClick={onCancel}>
            Cancel schedule
          </Button>
        )}
      </div>
    </li>
  );
}

/** How the schedule ended, or why it has not run yet. */
function Outcome({ schedule: s, meId }: { schedule: TenantSchedule; meId: string | undefined }) {
  const box = "mt-2 rounded-lg border px-3 py-2 text-sm";
  switch (s.status) {
    case "done":
      return (
        <p className={`${box} border-emerald-200 bg-emerald-50 text-emerald-900`}>
          {s.outcome ?? "Published"}
          {s.processedAt && <> · {formatDateTime(s.processedAt)}</>}
        </p>
      );
    case "skipped":
      return (
        <p className={`${box} border-orange-200 bg-orange-50 text-orange-900`}>
          <span className="font-medium">Skipped:</span> {s.outcome ?? "no reason recorded"}
          {s.processedAt && <> · {formatDateTime(s.processedAt)}</>}
        </p>
      );
    case "cancelled":
      return (
        <p className={`${box} border-slate-200 bg-slate-50 text-slate-700`}>
          Cancelled by {refName(s.cancelledBy, meId, "a deleted user")}
          {s.cancelledAt && <> · {formatDateTime(s.cancelledAt)}</>}
        </p>
      );
    case "processing":
      return <p className={`${box} border-amber-200 bg-amber-50 text-amber-900`}>Being published now…</p>;
    case "pending":
      return s.lastError ? (
        <p className={`${box} border-amber-200 bg-amber-50 text-amber-900`}>
          Last attempt failed ({s.attempts}); it will be retried: {s.lastError}
        </p>
      ) : null;
  }
}
