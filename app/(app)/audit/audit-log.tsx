"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import {
  AuditActionBadge,
  AuditDescription,
  auditActorName,
  useContentInfo,
} from "@/components/audit/audit-entry";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { Pagination } from "@/components/ui/pagination";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_GROUPS,
  AUDIT_ACTION_META,
  AUDIT_TARGET_LABELS,
  AUDIT_TARGET_TYPES,
  auditKeys,
  type AuditAction,
  type AuditLogEntry,
  type AuditTargetType,
} from "@/lib/audit";
import { formatDateTime, formatRelative } from "@/lib/content";
import { useRoles, useUserDirectory } from "@/lib/queries";
import type { Paginated } from "@/lib/types";

const LIMIT = 25;
const OBJECT_ID = /^[a-f0-9]{24}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

interface Filters {
  action: AuditAction | "";
  targetType: AuditTargetType | "";
  actorId: string;
  targetId: string;
  /** YYYY-MM-DD, in the viewer's time zone. */
  from: string;
  to: string;
  page: number;
}

const FILTER_KEYS = ["action", "targetType", "actorId", "targetId", "from", "to"] as const;

/** Filters live in the URL, so a filtered log can be shared, reloaded and navigated back to. */
function useFilters() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const filters = useMemo<Filters>(() => {
    const action = params.get("action") ?? "";
    const targetType = params.get("targetType") ?? "";
    const actorId = params.get("actorId") ?? "";
    const targetId = params.get("targetId") ?? "";
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    const page = Number(params.get("page"));
    return {
      // Ignore values the API would reject with a 400.
      action: (AUDIT_ACTIONS as readonly string[]).includes(action) ? (action as AuditAction) : "",
      targetType: (AUDIT_TARGET_TYPES as readonly string[]).includes(targetType)
        ? (targetType as AuditTargetType)
        : "",
      actorId: OBJECT_ID.test(actorId) ? actorId : "",
      targetId: OBJECT_ID.test(targetId) ? targetId : "",
      from: DATE.test(from) ? from : "",
      to: DATE.test(to) ? to : "",
      page: Number.isInteger(page) && page > 1 ? page : 1,
    };
  }, [params]);

  /** Changing any filter returns to page 1 unless a page is given. */
  const update = useCallback(
    (patch: Partial<Filters>) => {
      const next = { ...filters, page: 1, ...patch };
      const qs = new URLSearchParams();
      for (const key of FILTER_KEYS) if (next[key]) qs.set(key, next[key]);
      if (next.page > 1) qs.set("page", String(next.page));
      const query = qs.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [filters, pathname, router],
  );

  return { filters, update };
}

/** "YYYY-MM-DD" for a date in the viewer's time zone. */
function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A local calendar day as the instant it starts or ends. */
function dayBoundary(day: string, end: boolean): string | undefined {
  if (!day) return undefined;
  const d = new Date(`${day}T${end ? "23:59:59.999" : "00:00:00"}`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function AuditLog() {
  const { activeTenant, user, isSuperAdmin, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const { filters, update } = useFilters();
  // Naming users and roles needs their lists, which need users.manage.
  const canListPeople = isSuperAdmin || hasPermission("users.manage");
  const users = useUserDirectory({ enabled: canListPeople });
  const roles = useRoles({ enabled: canListPeople });

  const query = useQuery({
    queryKey: auditKeys.list(tenantId, filters),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<AuditLogEntry>>("/audit", {
          params: {
            page: filters.page,
            limit: LIMIT,
            action: filters.action || undefined,
            targetType: filters.targetType || undefined,
            actorId: filters.actorId || undefined,
            targetId: filters.targetId || undefined,
            from: dayBoundary(filters.from, false),
            to: dayBoundary(filters.to, true),
          },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
    staleTime: 0, // the log grows constantly; show the latest on every visit
  });
  const content = useContentInfo(query.data?.items);

  const roleName = (id: string | null) => (id && roles.data?.items.find((r) => r._id === id)?.name) || null;
  const userName = (id: string) => users.data?.items.find((u) => u.id === id)?.name ?? null;

  const filtered = FILTER_KEYS.some((k) => filters[k]);
  const badRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const today = localDay(new Date());
  const control =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none";

  return (
    <>
      <PageHeader
        title="Audit Log"
        description={<>Every recorded action in {activeTenant?.name ?? "this tenant"}, newest first. Records cannot be changed or deleted.</>}
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <select
            aria-label="Action"
            value={filters.action}
            onChange={(e) => update({ action: e.target.value as AuditAction | "" })}
            className={control}
          >
            <option value="">All actions</option>
            {AUDIT_ACTION_GROUPS.map((g) => (
              <optgroup key={g.category} label={g.label}>
                {g.actions.map((a) => (
                  <option key={a} value={a}>
                    {AUDIT_ACTION_META[a].label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            aria-label="Record type"
            value={filters.targetType}
            onChange={(e) => update({ targetType: e.target.value as AuditTargetType | "" })}
            className={control}
          >
            <option value="">All record types</option>
            {AUDIT_TARGET_TYPES.map((t) => (
              <option key={t} value={t}>
                {AUDIT_TARGET_LABELS[t]}
              </option>
            ))}
          </select>
          {canListPeople ? (
            <select
              aria-label="Who"
              value={filters.actorId}
              onChange={(e) => update({ actorId: e.target.value })}
              className={control}
            >
              <option value="">Anyone</option>
              {user && <option value={user.id}>Me ({user.name})</option>}
              {users.data?.items
                .filter((u) => u.id !== user?.id)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              {/* Keep a filter from the URL selectable even if the user is not in the list. */}
              {filters.actorId &&
                filters.actorId !== user?.id &&
                users.data &&
                !users.data.items.some((u) => u.id === filters.actorId) && (
                  <option value={filters.actorId}>Another user</option>
                )}
            </select>
          ) : (
            <label className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={filters.actorId === user?.id}
                onChange={(e) => update({ actorId: e.target.checked ? (user?.id ?? "") : "" })}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Only my actions
            </label>
          )}
          <input
            type="date"
            aria-label="From date"
            title="From"
            value={filters.from}
            max={filters.to || today}
            onChange={(e) => update({ from: e.target.value })}
            className={control}
          />
          <input
            type="date"
            aria-label="To date"
            title="To"
            value={filters.to}
            min={filters.from || undefined}
            max={today}
            onChange={(e) => update({ to: e.target.value })}
            className={control}
          />
        </div>

        {(filtered || badRange) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5 text-sm">
            {filters.targetId && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">
                One record only
                <button
                  type="button"
                  onClick={() => update({ targetId: "" })}
                  aria-label="Show all records"
                  className="rounded-full p-0.5 hover:bg-indigo-100"
                >
                  <Icon name="close" className="h-3 w-3" />
                </button>
              </span>
            )}
            {badRange && <span className="text-amber-700">The start date is after the end date.</span>}
            <span className="flex-1" />
            {filtered && (
              <Button
                variant="ghost"
                className="px-2 py-1"
                onClick={() => update({ action: "", targetType: "", actorId: "", targetId: "", from: "", to: "" })}
              >
                Clear filters
              </Button>
            )}
          </div>
        )}

        {query.isPending ? (
          <SkeletonRows rows={8} />
        ) : query.isError ? (
          <ErrorState
            title="Couldn't load the audit log"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon="audit"
            title={filtered ? "Nothing matches" : "No activity yet"}
            description={
              filtered
                ? "No records match these filters."
                : "Content changes, reviews, publishing and role changes are recorded here."
            }
          />
        ) : (
          <div className={query.isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead className="bg-slate-50 text-xs tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th scope="col" className="w-44 px-4 py-2.5 font-medium">When</th>
                    <th scope="col" className="w-40 px-4 py-2.5 font-medium">Who</th>
                    <th scope="col" className="w-48 px-4 py-2.5 font-medium">Action</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Details</th>
                    <th scope="col" className="w-10 px-2 py-2.5">
                      <span className="sr-only">Filter</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 align-top">
                  {query.data.items.map((entry) => (
                    <tr key={entry._id} className="group">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
                          {formatRelative(entry.createdAt)}
                        </time>
                        <span className="block text-xs text-slate-400">{formatDateTime(entry.createdAt)}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={entry.actorId === null ? "text-slate-500 italic" : "text-slate-900"}>
                          {auditActorName(entry, user?.id)}
                        </span>
                        {entry.actorId && typeof entry.actorId !== "string" && (
                          <span className="block truncate text-xs text-slate-400">{entry.actorId.email}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <AuditActionBadge action={entry.action} />
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <AuditDescription entry={entry} content={content} roleName={roleName} userName={userName} />
                      </td>
                      <td className="px-2 py-3">
                        {filters.targetId !== entry.targetId && (
                          <button
                            type="button"
                            onClick={() => update({ targetId: entry.targetId })}
                            title={`Only show records about this ${AUDIT_TARGET_LABELS[entry.targetType].toLowerCase()}`}
                            aria-label={`Only show records about this ${AUDIT_TARGET_LABELS[entry.targetType].toLowerCase()}`}
                            className="rounded-md p-1 text-slate-400 opacity-0 group-hover:opacity-100 hover:bg-slate-100 hover:text-slate-700 focus:opacity-100"
                          >
                            <Icon name="filter" className="h-4 w-4" />
                          </button>
                        )}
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
