"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { AuditDescription, auditActorName, useContentInfo } from "@/components/audit/audit-entry";
import { LocaleBadge, StatusBadge } from "@/components/content/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { auditKeys, dashboardKeys, type AuditLogEntry } from "@/lib/audit";
import {
  COMMON_LOCALES,
  contentKeys,
  formatDateTime,
  formatRelative,
  localeName,
  type ContentItem,
  type ContentStatus,
} from "@/lib/content";
import type { Paginated } from "@/lib/types";

/** GET /dashboard/stats */
interface DashboardStats {
  /** Items (each locale counts once), deleted ones excluded. */
  total: number;
  /** Items by the state of their current version. */
  byStatus: Record<ContentStatus, number>;
  /** Active (pending or processing) publish schedules. */
  scheduled: number;
  /** Items with a live version, including those since edited into a new draft. */
  live: number;
}

const FEED_LIMIT = 8;

export function DashboardView() {
  const { user, activeTenant } = useAuth();
  // Remount per tenant: the locale filter starts over.
  if (!user) return null;
  return <Dashboard key={activeTenant?.id} />;
}

function Dashboard() {
  const { user, activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const [locale, setLocale] = useState("");

  const stats = useQuery({
    queryKey: dashboardKeys.stats(tenantId, locale),
    queryFn: async ({ signal }) =>
      (await api.get<DashboardStats>("/dashboard/stats", { params: { locale: locale || undefined }, signal })).data,
    staleTime: 0, // counts move with every action; refresh on each visit
  });

  return (
    <>
      <PageHeader
        title={`Welcome, ${user?.name.split(" ")[0] ?? ""}`}
        description={activeTenant ? `What's happening in ${activeTenant.name}` : undefined}
        actions={
          <select
            aria-label="Language"
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none"
          >
            <option value="">All languages</option>
            {COMMON_LOCALES.map((l) => (
              <option key={l} value={l}>
                {localeName(l)} ({l})
              </option>
            ))}
          </select>
        }
      />

      <StatCards query={stats} locale={locale} canReview={hasPermission("review.approve")} />

      <div className="mt-6">
        {hasPermission("audit.view") ? <ActivityFeed /> : <RecentlyUpdated />}
      </div>
    </>
  );
}

/* ---------- Stats ---------- */

function StatCards({
  query,
  locale,
  canReview,
}: {
  query: UseQueryResult<DashboardStats>;
  locale: string;
  canReview: boolean;
}) {
  const contentHref = (status: ContentStatus) => {
    const qs = new URLSearchParams({ status });
    if (locale) qs.set("locale", locale);
    return `/content?${qs}`;
  };

  if (query.isError) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <ErrorState
          title="Couldn't load the totals"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }

  const s = query.data;
  const liveWithDraft = s ? s.live - s.byStatus.published : 0;
  const cards: { label: string; value: number | undefined; href: string; hint?: string; accent: string }[] = [
    { label: "Drafts", value: s?.byStatus.draft, href: contentHref("draft"), accent: "bg-slate-400" },
    {
      label: "Pending approval",
      value: s?.byStatus.in_review,
      href: canReview && !locale ? "/reviews" : contentHref("in_review"),
      accent: "bg-amber-400",
    },
    {
      label: "Approved",
      value: s?.byStatus.approved,
      href: contentHref("approved"),
      hint: "Ready to publish",
      accent: "bg-sky-500",
    },
    {
      label: "Published",
      value: s?.live,
      href: contentHref("published"),
      hint: liveWithDraft > 0 ? `${liveWithDraft} with a newer draft` : "Live now",
      accent: "bg-emerald-500",
    },
    {
      label: "Scheduled",
      value: s?.scheduled,
      href: "/schedules",
      hint: "Waiting to publish",
      accent: "bg-violet-500",
    },
  ];

  return (
    <section aria-labelledby="stats-heading">
      <h2 id="stats-heading" className="sr-only">
        Content totals
      </h2>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            className="group rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-indigo-300 focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${c.accent}`} />
              {c.label}
            </p>
            {c.value === undefined ? (
              <p className="mt-2 h-8 w-12 animate-pulse rounded bg-slate-100" aria-label="Loading" />
            ) : (
              <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">{c.value}</p>
            )}
            {c.hint && <p className="mt-1 text-xs text-slate-400 group-hover:text-slate-500">{c.hint}</p>}
          </Link>
        ))}
      </div>
      {s && (
        <p className="mt-3 text-sm text-slate-500">
          {s.total} item{s.total === 1 ? "" : "s"} in total{locale && <> in {localeName(locale)}</>}
          {s.byStatus.rejected > 0 && (
            <>
              {" · "}
              <Link href={contentHref("rejected")} className="text-red-600 hover:underline">
                {s.byStatus.rejected} rejected
              </Link>
            </>
          )}
          . Each language variant counts once.
        </p>
      )}
    </section>
  );
}

/* ---------- Activity ---------- */

function ActivityFeed() {
  const { activeTenant, user } = useAuth();
  const query = useQuery({
    queryKey: auditKeys.list(activeTenant?.id ?? null, { page: 1, limit: FEED_LIMIT }),
    queryFn: async ({ signal }) =>
      (await api.get<Paginated<AuditLogEntry>>("/audit", { params: { limit: FEED_LIMIT }, signal })).data,
    staleTime: 0,
  });
  const content = useContentInfo(query.data?.items);

  return (
    <section className="rounded-xl border border-slate-200 bg-white" aria-labelledby="activity-heading">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <h2 id="activity-heading" className="font-semibold text-slate-900">
          Recent activity
        </h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            className="px-2 py-1"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
            aria-label="Refresh activity"
            title="Refresh"
          >
            <Icon name="refresh" className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} />
          </Button>
          <Link href="/audit" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
            View audit log
          </Link>
        </div>
      </div>
      {query.isPending ? (
        <SkeletonRows rows={5} />
      ) : query.isError ? (
        <ErrorState
          title="Couldn't load recent activity"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon="audit" title="No activity yet" description="Changes to content, reviews and publishing appear here." />
      ) : (
        <ol className="divide-y divide-slate-100">
          {query.data.items.map((entry) => (
            <li key={entry._id} className="flex gap-3 px-5 py-3 text-sm">
              <Avatar name={auditActorName(entry, user?.id)} system={entry.actorId === null} />
              <div className="min-w-0 flex-1 text-slate-700">
                <span className="font-medium text-slate-900">{auditActorName(entry, user?.id)}</span>{" "}
                <AuditDescription entry={entry} content={content} />
              </div>
              <time
                dateTime={entry.createdAt}
                title={formatDateTime(entry.createdAt)}
                className="shrink-0 text-xs whitespace-nowrap text-slate-400"
              >
                {formatRelative(entry.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Without audit.view, the content most recently changed stands in for activity. */
function RecentlyUpdated() {
  const { activeTenant } = useAuth();
  const params = { page: 1, limit: FEED_LIMIT, sortBy: "updatedAt", sortOrder: "desc" };
  const query = useQuery({
    queryKey: contentKeys.list(activeTenant?.id ?? null, { dashboard: true, ...params }),
    queryFn: async ({ signal }) => (await api.get<Paginated<ContentItem>>("/content", { params, signal })).data,
    staleTime: 0,
  });

  return (
    <section className="rounded-xl border border-slate-200 bg-white" aria-labelledby="recent-heading">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <h2 id="recent-heading" className="font-semibold text-slate-900">
          Recently updated
        </h2>
        <Link href="/content" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
          All content
        </Link>
      </div>
      {query.isPending ? (
        <SkeletonRows rows={5} />
      ) : query.isError ? (
        <ErrorState
          title="Couldn't load recent content"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon="content" title="No content yet" description="Content your team creates appears here." />
      ) : (
        <ul className="divide-y divide-slate-100">
          {query.data.items.map((item) => (
            <li key={item._id} className="flex items-center gap-3 px-5 py-3 text-sm">
              <LocaleBadge locale={item.locale} />
              <Link
                href={`/content/${item._id}`}
                className="min-w-0 flex-1 truncate font-medium text-slate-900 hover:text-indigo-700 hover:underline"
              >
                {item.title}
              </Link>
              <span className="hidden font-mono text-xs text-slate-400 sm:inline">v{item.currentVersionNumber}</span>
              <StatusBadge status={item.status} />
              <time
                dateTime={item.updatedAt}
                title={formatDateTime(item.updatedAt)}
                className="hidden shrink-0 text-xs text-slate-400 sm:inline"
              >
                {formatRelative(item.updatedAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Avatar({ name, system }: { name: string; system: boolean }) {
  const initials = system
    ? null
    : name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? "")
        .join("");
  return (
    <span
      aria-hidden="true"
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
        system ? "bg-slate-100 text-slate-500" : "bg-indigo-50 text-indigo-700"
      }`}
    >
      {initials || <Icon name="audit" className="h-3.5 w-3.5" />}
    </span>
  );
}
