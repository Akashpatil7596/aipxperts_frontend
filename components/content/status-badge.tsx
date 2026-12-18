import { SCHEDULE_STATUS_META, STATUS_META, type ContentStatus, type ScheduleStatus } from "@/lib/content";

export function ScheduleStatusBadge({ status }: { status: ScheduleStatus }) {
  const meta = SCHEDULE_STATUS_META[status] ?? SCHEDULE_STATUS_META.pending;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: ContentStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.draft;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

/** For an item whose current version is not the live one (e.g. a draft over a published item). */
export function LiveBadge({ title = "A published version is live" }: { title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-emerald-700"
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      Live
    </span>
  );
}

export function LocaleBadge({ locale }: { locale: string }) {
  return (
    <span className="inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
      {locale}
    </span>
  );
}
