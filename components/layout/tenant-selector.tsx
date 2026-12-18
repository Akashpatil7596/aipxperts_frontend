"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { Spinner } from "@/components/ui/loading";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import type { Paginated, Tenant } from "@/lib/types";

/** The API's page-size limit; enough for a selector. */
const MAX_TENANTS = 100;

export const TENANT_OPTIONS_KEY = ["tenants", "options"] as const;

/**
 * Super Admin only. Renders nothing for anyone else, so tenant users never see
 * a way to switch (and the server ignores X-Tenant-Id for them anyway).
 */
export function TenantSelector() {
  const { isSuperAdmin } = useAuth();
  if (!isSuperAdmin) return null;
  return <SuperAdminTenantSelector />;
}

function SuperAdminTenantSelector() {
  const id = useId();
  const toast = useToast();
  const { activeTenant, switchTenant } = useAuth();
  const [switching, setSwitching] = useState(false);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: TENANT_OPTIONS_KEY,
    queryFn: async ({ signal }) =>
      (await api.get<Paginated<Tenant>>("/tenants", { params: { limit: MAX_TENANTS }, signal }))
        .data,
    staleTime: 60_000,
  });

  // The stored tenant may have been deleted since it was picked. Only decide
  // that when the whole list fits in one page.
  useEffect(() => {
    if (!data || !activeTenant) return;
    const exists = data.items.some((t) => t._id === activeTenant.id);
    if (!exists && data.total <= data.items.length) {
      void switchTenant(null);
      toast.info("Tenant unavailable", `"${activeTenant.name}" no longer exists. Select another tenant.`);
    }
  }, [data, activeTenant, switchTenant, toast]);

  async function handleChange(tenantId: string) {
    const tenant = data?.items.find((t) => t._id === tenantId);
    setSwitching(true);
    try {
      await switchTenant(tenant ? { id: tenant._id, name: tenant.name } : null);
      if (tenant) toast.info(`Switched to ${tenant.name}`);
    } finally {
      setSwitching(false);
    }
  }

  if (isError) {
    return (
      <button
        type="button"
        onClick={() => void refetch()}
        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-700 hover:bg-red-100"
      >
        Tenants failed to load · Retry
      </button>
    );
  }

  // Keep the current choice visible even if it is beyond the first page.
  const options = data?.items ?? [];
  const showCurrent = activeTenant && !options.some((t) => t._id === activeTenant.id);

  return (
    <div className="flex min-w-0 items-center gap-2">
      <label htmlFor={id} className="hidden text-sm text-slate-500 md:block">
        Tenant
      </label>
      <div className="relative min-w-0">
        <select
          id={id}
          value={activeTenant?.id ?? ""}
          disabled={isPending || switching}
          onChange={(e) => void handleChange(e.target.value)}
          aria-label="Active tenant"
          className={`w-40 max-w-full truncate rounded-lg border bg-white py-1.5 pr-8 pl-3 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 focus:outline-none disabled:bg-slate-50 sm:w-56 ${
            activeTenant ? "border-slate-300 text-slate-900" : "border-amber-300 text-amber-800"
          }`}
        >
          <option value="">{isPending ? "Loading tenants…" : "Select a tenant…"}</option>
          {showCurrent && <option value={activeTenant.id}>{activeTenant.name}</option>}
          {options.map((t) => (
            <option key={t._id} value={t._id}>
              {t.name}
            </option>
          ))}
        </select>
        {(isPending || switching) && (
          <Spinner className="pointer-events-none absolute top-1/2 right-7 h-4 w-4 -translate-y-1/2 text-slate-400" />
        )}
      </div>
    </div>
  );
}
