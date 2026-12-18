"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, fieldAria, inputClass } from "@/components/ui/field";
import { FormError, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { ME_QUERY_KEY, useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import { PERMISSION_GROUPS, sortPermissions } from "@/lib/permissions";
import { queryKeys } from "@/lib/queries";
import type { Permission, Role } from "@/lib/types";

// Mirrors CreateRoleDto / UpdateRoleDto on the server.
const schema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60, "At most 60 characters"),
});
type Values = z.input<typeof schema>;

/**
 * Create a role (role = null), choosing its permissions, or rename one.
 * Permissions of existing roles are edited in the matrix.
 */
export function RoleFormDialog({
  role,
  roles,
  onClose,
}: {
  role: Role | null;
  roles: Role[];
  onClose: () => void;
}) {
  const isEdit = role !== null;
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Set<Permission>>(new Set());

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: role?.name ?? "" },
  });

  const mutation = useMutation({
    mutationFn: async ({ name }: Values) =>
      isEdit
        ? (await api.patch<Role>(`/roles/${role._id}`, { name: name.trim() })).data
        : (
            await api.post<Role>("/roles", {
              name: name.trim(),
              permissions: sortPermissions(permissions),
            })
          ).data,
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.roles(activeTenant?.id ?? null) }),
        // Role names are shown in the users list and in the signed-in user's profile.
        queryClient.invalidateQueries({ queryKey: queryKeys.users(activeTenant?.id ?? null) }),
        queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
      ]);
      toast.success(isEdit ? "Role renamed" : "Role created", saved.name);
      onClose();
    },
    onError: (error) => {
      if (getErrorStatus(error) === 409) setError("name", { message: "Another role already has this name" });
      else setFormError(getErrorMessage(error));
    },
  });

  function toggle(p: Permission) {
    setPermissions((current) => {
      const next = new Set(current);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      busy={mutation.isPending}
      size={isEdit ? "md" : "lg"}
      title={isEdit ? `Rename ${role.name}` : "New role"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="role-form" loading={mutation.isPending} disabled={isEdit && !isDirty}>
            {isEdit ? "Save" : "Create role"}
          </Button>
        </>
      }
    >
      <form
        id="role-form"
        noValidate
        className="space-y-5"
        onSubmit={handleSubmit((values) => {
          setFormError(null);
          mutation.mutate(values);
        })}
      >
        {formError && <FormError message={formError} />}

        <Field id="role-name" label="Role name" error={errors.name?.message}>
          <input
            {...fieldAria("role-name", errors.name?.message)}
            autoFocus
            maxLength={60}
            placeholder="e.g. Senior Editor"
            className={inputClass(Boolean(errors.name))}
            {...register("name")}
          />
        </Field>

        {!isEdit && (
          <fieldset>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <legend className="text-sm font-medium text-slate-700">Permissions</legend>
              {roles.length > 0 && (
                <select
                  aria-label="Copy permissions from an existing role"
                  defaultValue=""
                  onChange={(e) => {
                    const source = roles.find((r) => r._id === e.target.value);
                    if (source) setPermissions(new Set(source.permissions));
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600"
                >
                  <option value="">Copy from role…</option>
                  {roles.map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {PERMISSION_GROUPS.map((group) => (
                <div key={group.label} className="rounded-lg border border-slate-200 p-3">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{group.label}</p>
                  <div className="space-y-2">
                    {group.permissions.map((p) => (
                      <label key={p.key} className="flex items-start gap-2.5 text-sm">
                        <input
                          type="checkbox"
                          checked={permissions.has(p.key)}
                          onChange={() => toggle(p.key)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
                        />
                        <span>
                          <span className="font-medium text-slate-900">{p.label}</span>
                          <span className="block text-xs text-slate-500">{p.description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {permissions.size === 0
                ? "A role with no permissions can sign in and view content only."
                : `${permissions.size} permission${permissions.size === 1 ? "" : "s"} selected.`}
            </p>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
