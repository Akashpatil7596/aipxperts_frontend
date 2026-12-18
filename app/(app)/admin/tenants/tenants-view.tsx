"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queries";
import type { Paginated, Tenant } from "@/lib/types";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { TenantFormDialog } from "./tenant-form-dialog";

const LIMIT = 20;

/** Super Admin only (RouteGuard here, @SuperAdminOnly on the API). */
export function TenantsView() {
  const toast = useToast();
  const { activeTenant, switchTenant } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  // undefined: closed; null: creating; a tenant: editing it.
  const [editing, setEditing] = useState<Tenant | null | undefined>(undefined);

  const query = useQuery({
    queryKey: [...queryKeys.tenants, "list", { page, search: debouncedSearch }],
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<Tenant>>("/tenants", {
          params: { page, limit: LIMIT, search: debouncedSearch || undefined },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });

  async function select(tenant: Tenant) {
    await switchTenant({ id: tenant._id, name: tenant.name });
    toast.info(`Switched to ${tenant.name}`);
  }

  return (
    <>
      <PageHeader
        title="Tenants"
        description="Every organization on the platform."
        actions={
          <Button onClick={() => setEditing(null)}>
            <Icon name="plus" className="h-4 w-4" />
            New tenant
          </Button>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-4">
          <SearchInput
            label="Search tenants"
            placeholder="Search by name or slug"
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
        </div>

        {query.isPending ? (
          <SkeletonRows />
        ) : query.isError ? (
          <ErrorState
            title="Couldn't load tenants"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon="tenants"
            title={debouncedSearch ? "No matching tenants" : "No tenants yet"}
            description={
              debouncedSearch
                ? `No tenant name or slug contains "${debouncedSearch}".`
                : "Create the first organization on the platform."
            }
            action={
              !debouncedSearch && <Button onClick={() => setEditing(null)}>New tenant</Button>
            }
          />
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {query.data.items.map((t) => {
                const current = t._id === activeTenant?.id;
                return (
                  <li key={t._id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 font-medium text-slate-900">
                        <span className="truncate">{t.name}</span>
                        {current && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                            Active
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-slate-500">
                        <span className="font-mono">{t.slug}</span> · Self-approval{" "}
                        {t.settings?.allowSelfApproval ? "allowed" : "blocked"}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" className="py-1.5" onClick={() => setEditing(t)}>
                        <Icon name="edit" className="h-4 w-4" />
                        Edit
                      </Button>
                      {!current && (
                        <Button variant="secondary" className="py-1.5" onClick={() => void select(t)}>
                          Switch to
                        </Button>
                      )}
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
          </>
        )}
      </div>

      {editing !== undefined && (
        <TenantFormDialog
          key={editing?._id ?? "new"}
          tenant={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}
