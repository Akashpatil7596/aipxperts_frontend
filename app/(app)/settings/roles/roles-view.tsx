"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonRows } from "@/components/ui/loading";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { ME_QUERY_KEY, useAuth } from "@/context/auth-context";
import { api, getErrorMessage } from "@/lib/api";
import { PERMISSION_GROUPS, samePermissions, sortPermissions } from "@/lib/permissions";
import { queryKeys, useRoles } from "@/lib/queries";
import type { Permission, Role } from "@/lib/types";
import { RoleFormDialog } from "./role-form-dialog";

export function RolesView() {
  const { activeTenant } = useAuth();
  // Remount per tenant: unsaved edits never carry over to another tenant.
  return <RolesScreen key={activeTenant?.id} tenantId={activeTenant?.id ?? null} />;
}

/** Unsaved permission edits, by role id. */
type Drafts = Record<string, Permission[]>;

function RolesScreen({ tenantId }: { tenantId: string | null }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user: me, isSuperAdmin, activeTenant } = useAuth();
  const roles = useRoles();
  const roleList = roles.data?.items ?? [];

  const [drafts, setDrafts] = useState<Drafts>({});
  const [editing, setEditing] = useState<Role | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Role | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Drafts that still differ from the saved role (toggling back clears them).
  const changed = roleList.filter((r) => drafts[r._id] && !samePermissions(drafts[r._id], r.permissions));
  const dirty = changed.length > 0;

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const permissionsOf = (role: Role) => drafts[role._id] ?? role.permissions;

  /**
   * The API refuses to remove users.manage from the caller's own role (it
   * would lock them out of this screen); mirror that here.
   */
  const isLocked = (role: Role, p: Permission) =>
    p === "users.manage" && !isSuperAdmin && me?.role?.id === role._id && role.permissions.includes(p);

  function toggle(role: Role, p: Permission) {
    if (isLocked(role, p)) return;
    setDrafts((d) => {
      const current = new Set(d[role._id] ?? role.permissions);
      if (current.has(p)) current.delete(p);
      else current.add(p);
      return { ...d, [role._id]: sortPermissions(current) };
    });
  }

  const save = useMutation({
    mutationFn: async (toSave: Role[]) =>
      Promise.allSettled(
        toSave.map((r) =>
          api.patch<Role>(`/roles/${r._id}`, { permissions: sortPermissions(drafts[r._id]) }),
        ),
      ),
    onSuccess: async (results, toSave) => {
      const failed: { role: Role; reason: unknown }[] = [];
      const saved: string[] = [];
      results.forEach((result, i) => {
        if (result.status === "fulfilled") saved.push(toSave[i]._id);
        else failed.push({ role: toSave[i], reason: result.reason });
      });

      // Keep only the drafts that failed, so they can be fixed and retried.
      setDrafts((d) => {
        const next = { ...d };
        saved.forEach((id) => delete next[id]);
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.roles(tenantId) }),
        // The signed-in user's own role may have changed: refresh what they can see.
        queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
      ]);

      if (saved.length > 0) {
        toast.success(
          saved.length === 1 ? "Permissions saved" : `Permissions saved for ${saved.length} roles`,
        );
      }
      failed.forEach(({ role, reason }) =>
        toast.error(`Couldn't save ${role.name}`, getErrorMessage(reason)),
      );
    },
  });

  const remove = useMutation({
    mutationFn: async (role: Role) => api.delete(`/roles/${role._id}`),
    onSuccess: async (_, role) => {
      setDrafts((d) => {
        const next = { ...d };
        delete next[role._id];
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.roles(tenantId) });
      toast.success("Role deleted", role.name);
      setDeleting(null);
    },
    // e.g. 409 "Role is assigned to users; reassign them first"
    onError: (error) => setDeleteError(getErrorMessage(error)),
  });

  return (
    <>
      <PageHeader
        title="Roles & Permissions"
        description={
          activeTenant
            ? `What each role in ${activeTenant.name} is allowed to do. Changes apply to everyone with the role.`
            : undefined
        }
        actions={
          <Button onClick={() => setEditing(null)} disabled={roles.isPending || roles.isError}>
            <Icon name="plus" className="h-4 w-4" />
            New role
          </Button>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white">
        {roles.isPending ? (
          <SkeletonRows rows={4} />
        ) : roles.isError ? (
          <ErrorState
            title="Couldn't load roles"
            error={roles.error}
            onRetry={() => void roles.refetch()}
            retrying={roles.isFetching}
          />
        ) : roleList.length === 0 ? (
          <EmptyState
            icon="roles"
            title="No roles yet"
            description="Create a role, choose its permissions, then assign it to users."
            action={<Button onClick={() => setEditing(null)}>New role</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              <caption className="sr-only">
                Permission matrix: one row per role, one checkbox per permission.
              </caption>
              <thead>
                <tr className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <th
                    scope="col"
                    rowSpan={2}
                    className="sticky left-0 z-10 min-w-44 border-b border-slate-200 bg-slate-50 px-4 py-3 text-left align-bottom"
                  >
                    Role
                  </th>
                  {PERMISSION_GROUPS.map((g) => (
                    <th
                      key={g.label}
                      scope="colgroup"
                      colSpan={g.permissions.length}
                      className="border-b border-l border-slate-200 bg-slate-50 px-3 pt-3 pb-1 text-center"
                    >
                      {g.label}
                    </th>
                  ))}
                  <th rowSpan={2} className="border-b border-l border-slate-200 bg-slate-50 px-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
                <tr>
                  {PERMISSION_GROUPS.flatMap((g) =>
                    g.permissions.map((p, i) => (
                      <th
                        key={p.key}
                        scope="col"
                        title={p.description}
                        className={`border-b border-slate-200 bg-slate-50 px-3 pt-1 pb-3 text-center text-xs font-medium whitespace-nowrap text-slate-700 ${
                          i === 0 ? "border-l" : ""
                        }`}
                      >
                        {p.label}
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {roleList.map((role) => {
                  const current = permissionsOf(role);
                  const rowDirty = changed.includes(role);
                  const isOwnRole = me?.role?.id === role._id;
                  return (
                    <tr key={role._id} className={rowDirty ? "bg-amber-50/60" : "hover:bg-slate-50/60"}>
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 border-b border-slate-100 px-4 py-3 text-left font-medium text-slate-900 ${
                          rowDirty ? "bg-amber-50" : "bg-white"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {role.name}
                          {isOwnRole && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                              Your role
                            </span>
                          )}
                          {rowDirty && (
                            <span className="h-2 w-2 rounded-full bg-amber-500" title="Unsaved changes">
                              <span className="sr-only">(unsaved changes)</span>
                            </span>
                          )}
                        </span>
                      </th>
                      {PERMISSION_GROUPS.flatMap((g) =>
                        g.permissions.map((p, i) => {
                          const locked = isLocked(role, p.key);
                          return (
                            <td
                              key={p.key}
                              className={`border-b border-slate-100 px-3 py-3 text-center ${i === 0 ? "border-l" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={current.includes(p.key)}
                                disabled={locked || save.isPending}
                                onChange={() => toggle(role, p.key)}
                                aria-label={`${g.label}: ${p.label} for ${role.name}`}
                                title={
                                  locked
                                    ? "You can't remove this from your own role: you would lose access to this page"
                                    : p.description
                                }
                                className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
                              />
                            </td>
                          );
                        }),
                      )}
                      <td className="border-b border-l border-slate-100 px-2 py-2">
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            className="px-2 py-1.5"
                            aria-label={`Rename ${role.name}`}
                            onClick={() => setEditing(role)}
                          >
                            <Icon name="edit" className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="dangerGhost"
                            className="px-2 py-1.5"
                            aria-label={`Delete ${role.name}`}
                            disabled={isOwnRole}
                            title={isOwnRole ? "You can't delete your own role" : undefined}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleting(role);
                            }}
                          >
                            <Icon name="trash" className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {roleList.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Hover a column for what the permission allows. The server enforces these permissions on every request.
        </p>
      )}

      {/* Save bar, shown while there are unsaved edits. */}
      {dirty && (
        <div className="sticky bottom-4 z-20 mt-4">
          <div
            role="region"
            aria-label="Unsaved changes"
            className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-lg sm:flex-row sm:items-center"
          >
            <p className="flex-1 text-sm text-slate-700">
              Unsaved changes to{" "}
              <span className="font-medium text-slate-900">{changed.map((r) => r.name).join(", ")}</span>
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setDrafts({})} disabled={save.isPending}>
                Discard
              </Button>
              <Button onClick={() => save.mutate(changed)} loading={save.isPending}>
                Save changes
              </Button>
            </div>
          </div>
        </div>
      )}

      {editing !== undefined && (
        <RoleFormDialog
          key={editing?._id ?? "new"}
          role={editing}
          roles={roleList}
          onClose={() => setEditing(undefined)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete role?"
        message={
          <>
            The <span className="font-medium text-slate-900">{deleting?.name}</span> role will be removed. Roles
            still assigned to users can&apos;t be deleted: reassign those users first.
          </>
        }
        confirmLabel="Delete role"
        busy={remove.isPending}
        error={deleteError}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
