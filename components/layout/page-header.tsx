import type { ReactNode } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import type { IconKey } from "@/components/ui/icon";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </div>
  );
}

/** A page whose screen depends on an API the server does not offer yet. */
export function PendingScreen({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon: IconKey;
}) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="rounded-xl border border-slate-200 bg-white">
        <EmptyState
          icon={icon}
          title="Not available yet"
          description="This screen will be wired up once the matching API endpoints are added to the server."
        />
      </div>
    </>
  );
}
