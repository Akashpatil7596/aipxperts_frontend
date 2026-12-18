"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { ConfirmDialog } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage } from "@/lib/api";
import { queryKeys, useRoles } from "@/lib/queries";
import type { Paginated, Role, TenantUser } from "@/lib/types";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { UserFormDialog } from "./user-form-dialog";

const LIMIT = 20;

export function UsersView() {
  const { activeTenant } = useAuth();
  // Remount per tenant: filters, paging and open dialogs start over on a switch.
  return <UsersScreen key={activeTenant?.id} tenantId={activeTenant?.id ?? null} tenantName={activeTenant?.name} />;
}

function UsersScreen({ tenantId, tenantName }: { tenantId: string | null; tenantName?: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user: me } = useAuth();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  // undefined: closed; null: creating; a user: editing.
  const [editing, setEditing] = useState<TenantUser | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<TenantUser | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const roles = useRoles();
  const roleList = roles.data?.items ?? [];

  const users = useQuery({
    queryKey: [...queryKeys.users(tenantId), { page, search: debouncedSearch, roleId: roleFilter }],
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<TenantUser>>("/users", {
          params: {
            page,
            limit: LIMIT,
            search: debouncedSearch || undefined,
            roleId: roleFilter || undefined,
          },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });

  const invalidateUsers = () => queryClient.invalidateQueries({ queryKey: queryKeys.users(tenantId) });

  const assignRole = useMutation({
    mutationFn: async ({ user, roleId }: { user: TenantUser; roleId: string }) =>
      (await api.patch<TenantUser>(`/users/${user.id}`, { roleId })).data,
    onSuccess: async (saved) => {
      await invalidateUsers();
      toast.success("Role assigned", `${saved.name} is now ${saved.role?.name ?? "without a role"}.`);
    },
    onError: (error) => toast.error("Couldn't change the role", getErrorMessage(error)),
  });

  const remove = useMutation({
    mutationFn: async (user: TenantUser) => api.delete(`/users/${user.id}`),
    onSuccess: async (_, user) => {
      await invalidateUsers();
      toast.success("User deleted", `${user.name} can no longer sign in.`);
      setDeleting(null);
    },
    onError: (error) => setDeleteError(getErrorMessage(error)),
  });

  const filtering = Boolean(debouncedSearch || roleFilter);
  const canCreate = roleList.length > 0;

  return (
    <>
      <PageHeader
        title="Users"
        description={tenantName ? `People who can sign in to ${tenantName}.` : undefined}
        actions={
          <Button
            onClick={() => setEditing(null)}
            disabled={!canCreate}
            title={canCreate ? undefined : "Create a role first"}
          >
            <Icon name="plus" className="h-4 w-4" />
            Add user
          </Button>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center">
          <SearchInput
            label="Search users"
            placeholder="Search by name or email"
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none sm:w-48"
          >
            <option value="">All roles</option>
            {roleList.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name}
              </option>
            ))}
          </select>
          {users.isFetching && !users.isPending && (
            <span className="text-xs text-slate-400 sm:ml-auto" aria-live="polite">
              Updating…
            </span>
          )}
        </div>

        {users.isPending ? (
          <SkeletonRows />
        ) : users.isError ? (
          <ErrorState
            title="Couldn't load users"
            error={users.error}
            onRetry={() => void users.refetch()}
            retrying={users.isFetching}
          />
        ) : users.data.items.length === 0 ? (
          <EmptyState
            icon="users"
            title={filtering ? "No matching users" : "No users yet"}
            description={
              filtering
                ? "Try a different search or role."
                : canCreate
                  ? "Add the first member of this tenant."
                  : "Create a role first, then add users to it."
            }
            action={
              !filtering &&
              (canCreate ? (
                <Button onClick={() => setEditing(null)}>Add user</Button>
              ) : (
                <Link href="/settings/roles" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
                  Go to roles
                </Link>
              ))
            }
          />
        ) : (
          <>
            {/* Cards on small screens, a table from md up. */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {users.data.items.map((u) => (
                <li key={u.id} className="space-y-3 p-4">
                  <UserIdentity user={u} isSelf={u.id === me?.id} />
                  <RoleSelect
                    user={u}
                    roles={roleList}
                    isSelf={u.id === me?.id}
                    pending={assignRole.isPending && assignRole.variables?.user.id === u.id}
                    onAssign={(roleId) => assignRole.mutate({ user: u, roleId })}
                  />
                  <RowActions
                    isSelf={u.id === me?.id}
                    onEdit={() => setEditing(u)}
                    onDelete={() => {
                      setDeleteError(null);
                      setDeleting(u);
                    }}
                  />
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3">User</th>
                    <th scope="col" className="w-56 px-4 py-3">Role</th>
                    <th scope="col" className="px-4 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.data.items.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <UserIdentity user={u} isSelf={u.id === me?.id} />
                      </td>
                      <td className="px-4 py-3">
                        <RoleSelect
                          user={u}
                          roles={roleList}
                          isSelf={u.id === me?.id}
                          pending={assignRole.isPending && assignRole.variables?.user.id === u.id}
                          onAssign={(roleId) => assignRole.mutate({ user: u, roleId })}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <RowActions
                          isSelf={u.id === me?.id}
                          onEdit={() => setEditing(u)}
                          onDelete={() => {
                            setDeleteError(null);
                            setDeleting(u);
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              page={page}
              limit={LIMIT}
              total={users.data.total}
              onPageChange={setPage}
              disabled={users.isFetching}
            />
          </>
        )}
      </div>

      {editing !== undefined && (
        <UserFormDialog
          key={editing?.id ?? "new"}
          user={editing}
          roles={roleList}
          onClose={() => setEditing(undefined)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete user?"
        message={
          <>
            <span className="font-medium text-slate-900">{deleting?.name}</span> ({deleting?.email}) will lose
            access immediately. This cannot be undone.
          </>
        }
        confirmLabel="Delete user"
        busy={remove.isPending}
        error={deleteError}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

function UserIdentity({ user, isSelf }: { user: TenantUser; isSelf: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        aria-hidden="true"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700"
      >
        {user.name.trim().charAt(0).toUpperCase() || "?"}
      </div>
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium text-slate-900">
          <span className="truncate">{user.name}</span>
          {isSelf && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">You</span>
          )}
        </p>
        <p className="truncate text-sm text-slate-500">{user.email}</p>
      </div>
    </div>
  );
}

/** Assigns a role on change. Your own role is locked (the API refuses it too). */
function RoleSelect({
  user,
  roles,
  isSelf,
  pending,
  onAssign,
}: {
  user: TenantUser;
  roles: Role[];
  isSelf: boolean;
  pending: boolean;
  onAssign: (roleId: string) => void;
}) {
  return (
    <select
      aria-label={`Role of ${user.name}`}
      value={user.role?.id ?? ""}
      disabled={isSelf || pending || roles.length === 0}
      title={isSelf ? "You cannot change your own role" : undefined}
      onChange={(e) => e.target.value && onAssign(e.target.value)}
      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 md:w-52"
    >
      {!user.role && (
        <option value="" disabled>
          No role
        </option>
      )}
      {roles.map((r) => (
        <option key={r._id} value={r._id}>
          {r.name}
        </option>
      ))}
    </select>
  );
}

function RowActions({
  isSelf,
  onEdit,
  onDelete,
}: {
  isSelf: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" className="px-2.5 py-1.5" onClick={onEdit}>
        <Icon name="edit" className="h-4 w-4" />
        Edit
      </Button>
      {/* You cannot delete your own account (the API refuses it too). */}
      {!isSelf && (
        <Button variant="dangerGhost" className="px-2.5 py-1.5" onClick={onDelete}>
          <Icon name="trash" className="h-4 w-4" />
          Delete
        </Button>
      )}
    </div>
  );
}
