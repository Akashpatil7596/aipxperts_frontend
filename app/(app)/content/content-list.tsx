"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { LiveBadge, LocaleBadge, StatusBadge } from "@/components/content/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { DebouncedInput } from "@/components/ui/debounced-input";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { Pagination } from "@/components/ui/pagination";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import {
  COMMON_CONTENT_TYPES,
  COMMON_LOCALES,
  CONTENT_STATUSES,
  LOCALE_PATTERN,
  SORT_OPTIONS,
  STATUS_META,
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  type ContentItem,
  type ContentStatus,
} from "@/lib/content";
import type { Paginated } from "@/lib/types";

const LIMIT = 20;
const DEFAULT_SORT = "updatedAt:desc";

interface Filters {
  q: string;
  status: ContentStatus | "";
  locale: string;
  type: string;
  category: string;
  sort: string;
  page: number;
}

/** Filters live in the URL, so a filtered list can be shared, reloaded and navigated back to. */
function useFilters() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const filters = useMemo<Filters>(() => {
    const status = params.get("status") ?? "";
    const locale = params.get("locale") ?? "";
    const sort = params.get("sort") ?? DEFAULT_SORT;
    const page = Number(params.get("page"));
    return {
      q: params.get("q") ?? "",
      // Ignore values the API would reject with a 400.
      status: (CONTENT_STATUSES as readonly string[]).includes(status) ? (status as ContentStatus) : "",
      locale: LOCALE_PATTERN.test(locale) ? locale : "",
      type: params.get("type") ?? "",
      category: params.get("category") ?? "",
      sort: SORT_OPTIONS.some((o) => o.value === sort) ? sort : DEFAULT_SORT,
      page: Number.isInteger(page) && page > 1 ? page : 1,
    };
  }, [params]);

  /** Changing any filter returns to page 1 unless a page is given. */
  const update = useCallback(
    (patch: Partial<Filters>) => {
      const next = { ...filters, page: 1, ...patch };
      const qs = new URLSearchParams();
      if (next.q) qs.set("q", next.q);
      if (next.status) qs.set("status", next.status);
      if (next.locale) qs.set("locale", next.locale);
      if (next.type) qs.set("type", next.type);
      if (next.category) qs.set("category", next.category);
      if (next.sort !== DEFAULT_SORT) qs.set("sort", next.sort);
      if (next.page > 1) qs.set("page", String(next.page));
      const query = qs.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [filters, pathname, router],
  );

  return { filters, update };
}

export function ContentList() {
  const { activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const { filters, update } = useFilters();
  const [sortBy, sortOrder] = filters.sort.split(":");

  const query = useQuery({
    queryKey: contentKeys.list(tenantId, filters),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<ContentItem>>("/content", {
          params: {
            page: filters.page,
            limit: LIMIT,
            search: filters.q || undefined,
            status: filters.status || undefined,
            locale: filters.locale || undefined,
            contentType: filters.type || undefined,
            category: filters.category || undefined,
            sortBy,
            sortOrder,
          },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });

  const filtered = Boolean(
    filters.q || filters.status || filters.locale || filters.type || filters.category,
  );
  const canCreate = hasPermission("content.create");
  const localeOptions = filters.locale && !(COMMON_LOCALES as readonly string[]).includes(filters.locale)
    ? [filters.locale, ...COMMON_LOCALES]
    : COMMON_LOCALES;

  const selectClass =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none";

  return (
    <>
      <PageHeader
        title="Content"
        description={activeTenant ? `Every language variant in ${activeTenant.name}.` : undefined}
        actions={
          canCreate && (
            <Link
              href="/content/new"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <Icon name="plus" className="h-4 w-4" />
              New content
            </Link>
          )
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        {/* Filters */}
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex flex-col gap-3 md:flex-row">
            <DebouncedInput
              type="search"
              aria-label="Search title or slug"
              placeholder="Search title or slug…"
              maxLength={100}
              value={filters.q}
              onCommit={(q) => update({ q })}
              className={`${selectClass} md:max-w-sm`}
            />
            <select
              aria-label="Sort by"
              value={filters.sort}
              onChange={(e) => update({ sort: e.target.value })}
              className={`${selectClass} md:ml-auto md:w-56`}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <select
              aria-label="Status"
              value={filters.status}
              onChange={(e) => update({ status: e.target.value as ContentStatus | "" })}
              className={selectClass}
            >
              <option value="">All statuses</option>
              {CONTENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </select>
            <select
              aria-label="Locale"
              value={filters.locale}
              onChange={(e) => update({ locale: e.target.value })}
              className={selectClass}
            >
              <option value="">All locales</option>
              {localeOptions.map((l) => (
                <option key={l} value={l}>
                  {localeName(l)} ({l})
                </option>
              ))}
            </select>
            <DebouncedInput
              aria-label="Content type"
              placeholder="Type, e.g. article"
              list="content-type-options"
              maxLength={50}
              value={filters.type}
              onCommit={(type) => update({ type: type.toLowerCase() })}
              className={selectClass}
            />
            <DebouncedInput
              aria-label="Category"
              placeholder="Category"
              maxLength={80}
              value={filters.category}
              onCommit={(category) => update({ category })}
              className={selectClass}
            />
            <datalist id="content-type-options">
              {COMMON_CONTENT_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          {filtered && (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-slate-500">
                {query.data ? `${query.data.total} match${query.data.total === 1 ? "" : "es"}` : "Filtering…"}
              </span>
              <button
                type="button"
                onClick={() => update({ q: "", status: "", locale: "", type: "", category: "" })}
                className="font-medium text-indigo-600 hover:text-indigo-700"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>

        {query.isPending ? (
          <SkeletonRows rows={6} />
        ) : query.isError ? (
          <ErrorState
            title="Couldn't load content"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon="content"
            title={filtered ? "No matching content" : "No content yet"}
            description={
              filtered
                ? "Try other filters, or clear them."
                : canCreate
                  ? "Create the first piece of content for this tenant."
                  : "Content created by editors will appear here."
            }
            action={
              !filtered &&
              canCreate && (
                <Link href="/content/new" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
                  Create content
                </Link>
              )
            }
          />
        ) : (
          <div className={query.isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
            {/* Cards below md, a table above. */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {query.data.items.map((item) => (
                <li key={item._id}>
                  <Link href={`/content/${item._id}`} className="block space-y-2 p-4 hover:bg-slate-50">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-slate-900">{item.title}</p>
                      <StatusBadge status={item.status} />
                    </div>
                    <p className="truncate font-mono text-xs text-slate-500">/{item.slug}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <LocaleBadge locale={item.locale} />
                      <span>{item.contentType}</span>
                      {item.category && <span>· {item.category}</span>}
                      <span>· v{item.currentVersionNumber}</span>
                      {item.publishedVersionId && item.status !== "published" && <LiveBadge />}
                      <span className="ml-auto">{formatRelative(item.updatedAt)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3">Title</th>
                    <th scope="col" className="px-4 py-3">Locale</th>
                    <th scope="col" className="px-4 py-3">Type · Category</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3 text-right">Version</th>
                    <th scope="col" className="px-4 py-3 text-right">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {query.data.items.map((item) => (
                    <tr key={item._id} className="group hover:bg-slate-50">
                      <td className="max-w-md px-4 py-3">
                        <Link
                          href={`/content/${item._id}`}
                          className="font-medium text-slate-900 group-hover:text-indigo-700 hover:underline"
                        >
                          {item.title}
                        </Link>
                        <p className="truncate font-mono text-xs text-slate-500">/{item.slug}</p>
                      </td>
                      <td className="px-4 py-3" title={localeName(item.locale)}>
                        <LocaleBadge locale={item.locale} />
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {item.contentType}
                        {item.category && <span className="text-slate-400"> · {item.category}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={item.status} />
                          {item.publishedVersionId && item.status !== "published" && <LiveBadge />}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-600">
                        v{item.currentVersionNumber}
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap text-slate-500"
                        title={formatDateTime(item.updatedAt)}
                      >
                        {formatRelative(item.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              page={filters.page}
              limit={LIMIT}
              total={query.data.total}
              onPageChange={(page) => update({ page })}
              disabled={query.isFetching}
            />
          </div>
        )}
      </div>
    </>
  );
}
