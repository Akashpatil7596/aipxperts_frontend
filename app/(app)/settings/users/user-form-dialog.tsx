"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, fieldAria, inputClass } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { FormError, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { ME_QUERY_KEY, useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import { generatePassword, queryKeys } from "@/lib/queries";
import type { Role, TenantUser } from "@/lib/types";

// Mirrors CreateUserDto / UpdateUserDto on the server.
const base = {
  name: z.string().trim().min(1, "Name is required").max(100, "At most 100 characters"),
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .max(254, "At most 254 characters")
    .pipe(z.email("Enter a valid email address")),
  roleId: z.string().min(1, "Choose a role"),
};
const createSchema = z.object({
  ...base,
  password: z.string().min(8, "At least 8 characters").max(72, "At most 72 characters"),
});
const editSchema = z.object({
  ...base,
  // Blank keeps the current password.
  password: z
    .string()
    .max(72, "At most 72 characters")
    .refine((v) => v === "" || v.length >= 8, "At least 8 characters, or leave blank"),
});

type Values = z.input<typeof createSchema>;

interface Created {
  name: string;
  email: string;
  password: string;
}

/** Create (user = null) or edit a member of the active tenant. Mount it to open it. */
export function UserFormDialog({
  user,
  roles,
  onClose,
}: {
  user: TenantUser | null;
  roles: Role[];
  onClose: () => void;
}) {
  const isEdit = user !== null;
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user: me, activeTenant } = useAuth();
  const isSelf = isEdit && user.id === me?.id;
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  // After creating, the dialog shows the sign-in details once.
  const [created, setCreated] = useState<Created | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, dirtyFields, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(isEdit ? editSchema : createSchema),
    // Mounted fresh for each open (see UsersView), so these are the starting values.
    defaultValues: {
      name: user?.name ?? "",
      email: user?.email ?? "",
      roleId: user?.role?.id ?? "",
      password: "",
    },
  });

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      if (!isEdit) {
        return (await api.post<TenantUser>("/users", values)).data;
      }
      // Send only what changed, so e.g. an untouched role never trips the
      // server's "cannot change your own role" rule.
      const body: Partial<Values> = {};
      if (dirtyFields.name) body.name = values.name.trim();
      if (dirtyFields.email) body.email = values.email.trim();
      if (dirtyFields.roleId && !isSelf) body.roleId = values.roleId;
      if (values.password) body.password = values.password;
      return (await api.patch<TenantUser>(`/users/${user.id}`, body)).data;
    },
    onSuccess: async (saved, values) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.users(activeTenant?.id ?? null) });
      if (isSelf) await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      if (isEdit) {
        toast.success("User updated", values.password ? "The new password works from now on." : undefined);
        onClose();
      } else {
        setCreated({ name: saved.name, email: saved.email, password: values.password });
      }
    },
    onError: (error) => {
      const status = getErrorStatus(error);
      if (status === 409) setError("email", { message: "This email is already in use" });
      else if (status === 404) setError("roleId", { message: "That role no longer exists. Pick another." });
      else setFormError(getErrorMessage(error));
    },
  });

  if (created) {
    return (
      <Modal
        open
        onClose={onClose}
        title="User created"
        description={`Share these sign-in details with ${created.name}.`}
        footer={<Button onClick={onClose}>Done</Button>}
      >
        <CredentialsCard email={created.email} password={created.password} />
        <p className="mt-3 text-xs text-slate-500">
          The password is shown only now. Ask them to keep it safe; you can set a new one later from Edit.
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      busy={mutation.isPending}
      title={isEdit ? `Edit ${user.name}` : "Add user"}
      description={
        isEdit ? undefined : `Create an account in ${activeTenant?.name ?? "this tenant"} with an initial password.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="user-form"
            loading={mutation.isPending}
            disabled={isEdit && !isDirty}
          >
            {isEdit ? "Save changes" : "Create user"}
          </Button>
        </>
      }
    >
      <form
        id="user-form"
        noValidate
        className="space-y-4"
        onSubmit={handleSubmit((values) => {
          setFormError(null);
          mutation.mutate(values);
        })}
      >
        {formError && <FormError message={formError} />}

        <Field id="user-name" label="Full name" error={errors.name?.message}>
          <input
            {...fieldAria("user-name", errors.name?.message)}
            autoFocus
            autoComplete="off"
            maxLength={100}
            className={inputClass(Boolean(errors.name))}
            {...register("name")}
          />
        </Field>

        <Field id="user-email" label="Email" error={errors.email?.message}>
          <input
            {...fieldAria("user-email", errors.email?.message)}
            type="email"
            inputMode="email"
            autoComplete="off"
            maxLength={254}
            className={inputClass(Boolean(errors.email))}
            {...register("email")}
          />
        </Field>

        <Field
          id="user-role"
          label="Role"
          error={errors.roleId?.message}
          hint={isSelf ? "You cannot change your own role." : undefined}
        >
          <select
            {...fieldAria("user-role", errors.roleId?.message, isSelf)}
            disabled={isSelf}
            className={inputClass(Boolean(errors.roleId))}
            {...register("roleId")}
          >
            <option value="" disabled>
              Choose a role…
            </option>
            {roles.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>

        <Field
          id="user-password"
          label={isEdit ? "New password" : "Initial password"}
          error={errors.password?.message}
          hint={isEdit ? "Leave blank to keep the current password." : "8–72 characters."}
        >
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                {...fieldAria("user-password", errors.password?.message, true)}
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                maxLength={72}
                className={`${inputClass(Boolean(errors.password))} pr-14 font-mono`}
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 mt-1.5 px-3 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            <Button
              variant="secondary"
              className="mt-1.5 shrink-0"
              onClick={() => {
                setValue("password", generatePassword(), { shouldDirty: true, shouldValidate: true });
                setShowPassword(true);
              }}
            >
              Generate
            </Button>
          </div>
        </Field>
      </form>
    </Modal>
  );
}

function CredentialsCard({ email, password }: { email: string; password: string }) {
  const toast = useToast();
  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error("Couldn't copy", "Select the text and copy it manually.");
    }
  }
  const row = (label: string, value: string) => (
    <div className="flex items-center gap-3 py-2">
      <dt className="w-20 shrink-0 text-sm text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 truncate font-mono text-sm text-slate-900 select-all">{value}</dd>
      <button
        type="button"
        onClick={() => void copy(value, label)}
        aria-label={`Copy ${label.toLowerCase()}`}
        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      >
        <Icon name="copy" className="h-4 w-4" />
      </button>
    </div>
  );
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-1">
      <dl className="divide-y divide-slate-200">
        {row("Email", email)}
        {row("Password", password)}
      </dl>
      <div className="border-t border-slate-200 py-2">
        <Button
          variant="ghost"
          className="w-full"
          onClick={() => void copy(`Email: ${email}\nPassword: ${password}`, "Sign-in details")}
        >
          <Icon name="copy" className="h-4 w-4" />
          Copy both
        </Button>
      </div>
    </div>
  );
}
