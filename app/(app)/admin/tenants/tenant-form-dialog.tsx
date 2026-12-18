"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, fieldAria, inputClass } from "@/components/ui/field";
import { FormError, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import { queryKeys } from "@/lib/queries";
import { SLUG_PATTERN, slugify } from "@/lib/slug";
import type { Tenant } from "@/lib/types";

// Mirrors CreateTenantDto / UpdateTenantDto on the server.
const schema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100, "At most 100 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Slug is required")
    .max(60, "At most 60 characters")
    .regex(SLUG_PATTERN, "Lowercase letters, digits and single dashes, e.g. acme-news"),
  allowSelfApproval: z.boolean(),
});

type Values = z.input<typeof schema>;

/** Create (tenant = null) or edit a tenant. Mount it to open it. */
export function TenantFormDialog({
  tenant,
  onClose,
}: {
  tenant: Tenant | null;
  onClose: () => void;
}) {
  const isEdit = tenant !== null;
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant, switchTenant } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  // On create, the slug follows the name until the user edits the slug.
  const [slugTouched, setSlugTouched] = useState(isEdit);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    // Mounted fresh for each open (see TenantsView), so these are the starting values.
    defaultValues: {
      name: tenant?.name ?? "",
      slug: tenant?.slug ?? "",
      allowSelfApproval: tenant?.settings?.allowSelfApproval ?? false,
    },
  });

  const mutation = useMutation({
    mutationFn: async (values: z.output<typeof schema>) => {
      const body = {
        name: values.name,
        slug: values.slug,
        settings: { allowSelfApproval: values.allowSelfApproval },
      };
      return isEdit
        ? (await api.patch<Tenant>(`/tenants/${tenant._id}`, body)).data
        : (await api.post<Tenant>("/tenants", body)).data;
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenants });
      if (activeTenant?.id === saved._id) {
        await switchTenant({ id: saved._id, name: saved.name }); // keeps the header label current
      }
      toast.success(
        isEdit ? "Tenant updated" : "Tenant created",
        isEdit ? undefined : `${saved.name} starts with Admin, Editor, Reviewer and Publisher roles.`,
      );
      onClose();
    },
    onError: (error) => {
      if (getErrorStatus(error) === 409) {
        setError("slug", { message: "This slug is already used by another tenant" });
      } else {
        setFormError(getErrorMessage(error));
      }
    },
  });

  const nameField = register("name", {
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      if (!slugTouched) setValue("slug", slugify(e.target.value, 60), { shouldValidate: false });
    },
  });
  const slugField = register("slug", { onChange: () => setSlugTouched(true) });

  return (
    <Modal
      open
      onClose={onClose}
      busy={mutation.isPending}
      title={isEdit ? `Edit ${tenant.name}` : "New tenant"}
      description={isEdit ? undefined : "An organization with its own users, roles and content."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="tenant-form"
            loading={mutation.isPending}
            disabled={isEdit && !isDirty}
          >
            {isEdit ? "Save changes" : "Create tenant"}
          </Button>
        </>
      }
    >
      <form
        id="tenant-form"
        noValidate
        className="space-y-4"
        onSubmit={handleSubmit((values) => {
          setFormError(null);
          mutation.mutate(values);
        })}
      >
        {formError && <FormError message={formError} />}

        <Field id="tenant-name" label="Name" error={errors.name?.message}>
          <input
            {...fieldAria("tenant-name", errors.name?.message)}
            autoFocus
            maxLength={100}
            className={inputClass(Boolean(errors.name))}
            {...nameField}
          />
        </Field>

        <Field
          id="tenant-slug"
          label="Slug"
          error={errors.slug?.message}
          hint="Unique across the platform. Lowercase letters, digits and dashes."
        >
          <input
            {...fieldAria("tenant-slug", errors.slug?.message, true)}
            maxLength={60}
            autoCapitalize="off"
            spellCheck={false}
            className={`${inputClass(Boolean(errors.slug))} font-mono`}
            {...slugField}
          />
        </Field>

        <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
            {...register("allowSelfApproval")}
          />
          <span className="text-sm">
            <span className="font-medium text-slate-900">Allow self-approval</span>
            <span className="block text-slate-500">
              When off (the default), a reviewer cannot approve a version they submitted.
            </span>
          </span>
        </label>
      </form>
    </Modal>
  );
}
