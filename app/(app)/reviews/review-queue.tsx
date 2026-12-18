"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { ReviewActions } from "@/components/content/review-actions";
import { LiveBadge, LocaleBadge } from "@/components/content/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { DebouncedInput } from "@/components/ui/debounced-input";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SkeletonRows } from "@/components/ui/loading";
import { Pagination } from "@/components/ui/pagination";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import {
  COMMON_CONTENT_TYPES,
  COMMON_LOCALES,
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  refName,
  type QueueEntry,
} from "@/lib/content";
import { useTenantSettings } from "@/lib/queries";
import type { Paginated } from "@/lib/types";

const LIMIT = 20;

export function ReviewQueue() {
  const { activeTenant } = useAuth();
  // Remount per tenant: filters and paging start over.
  return <Queue key={activeTenant?.id} tenantId={activeTenant?.id ?? null} />;
}

function Queue({ tenantId }: { tenantId: string | null }) {
  const { user, activeTenant } = useAuth();
  const { settings } = useTenantSettings();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [locale, setLocale] = useState("");
  const [type, setType] = useState("");

  const params = { page, search, locale, type };
  const query = useQuery({
    queryKey: contentKeys.reviewQueue(tenantId, params),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<QueueEntry>>("/reviews/queue", {
          params: {
            page,
            limit: LIMIT,
            search: search || undefined,
            locale: locale || undefined,
            contentType: type || undefined,
          },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });

  const filtered = Boolean(search || locale || type);
  const inputClass =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none";

  return (
    <>
      <PageHeader
        title="Reviews"
        description={
          <>
            Versions awaiting a decision in {activeTenant?.name ?? "this tenant"}, oldest first.{" "}
            {settings && (
              <span className="text-slate-400">
                Self-approval is {settings.allowSelfApproval ? "allowed" : "not allowed"} here.
              </span>
            )}
          </>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-3">
          <DebouncedInput
            type="search"
            aria-label="Search title or slug"
            placeholder="Search title or slug…"
            maxLength={100}
            value={search}
            onCommit={(v) => {
              setSearch(v);
              setPage(1);
            }}
            className={inputClass}
          />
          <select
            aria-label="Locale"
            value={locale}
            onChange={(e) => {
              setLocale(e.target.value);
              setPage(1);
            }}
            className={inputClass}
          >
            <option value="">All languages</option>
            {COMMON_LOCALES.map((l) => (
              <option key={l} value={l}>
                {localeName(l)} ({l})
              </option>
            ))}
          </select>
          <DebouncedInput
            aria-label="Content type"
            placeholder="Type, e.g. article"
            list="queue-types"
            maxLength={50}
            value={type}
            onCommit={(v) => {
              setType(v.toLowerCase());
              setPage(1);
            }}
            className={inputClass}
          />
          <datalist id="queue-types">
            {COMMON_CONTENT_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        {query.isPending ? (
          <SkeletonRows rows={4} />
        ) : query.isError ? (
          <ErrorState
            title="Couldn't load the review queue"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon="approvals"
            title={filtered ? "Nothing matches" : "Nothing to review"}
            description={
              filtered ? "No submissions match these filters." : "Versions submitted for review will appear here."
            }
          />
        ) : (
          <div className={query.isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
            <ul className="divide-y divide-slate-100">
              {query.data.items.map(({ content, version, isOwnSubmission }) => {
                const submittedAt = version.submittedAt ?? content.updatedAt;
                return (
                  <li key={version._id} className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <LocaleBadge locale={content.locale} />
                        <span className="font-mono text-xs text-slate-500">v{version.versionNumber}</span>
                        {content.publishedVersionId && <LiveBadge title="An earlier version is live" />}
                        <span className="text-xs text-slate-400">{content.contentType}</span>
                      </div>
                      <Link
                        href={`/content/${content._id}/versions/${version._id}`}
                        className="mt-1 block font-medium text-slate-900 hover:text-indigo-700 hover:underline"
                      >
                        {content.title}
                      </Link>
                      <p className="mt-0.5 text-sm text-slate-500">
                        Submitted by {refName(version.submittedBy, user?.id, "unknown")}{" "}
                        <time dateTime={submittedAt} title={formatDateTime(submittedAt)}>
                          {formatRelative(submittedAt)}
                        </time>
                        {version.authorId && refName(version.authorId, user?.id) !== refName(version.submittedBy, user?.id) && (
                          <> · written by {refName(version.authorId, user?.id)}</>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2 lg:items-end">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/content/${content._id}/versions/${version._id}`}
                          className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                          View version
                        </Link>
                        <ReviewActions
                          target={{
                            contentId: content._id,
                            title: content.title,
                            version,
                            isOwnSubmission,
                          }}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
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
