"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ContentForm, type ContentFormValues } from "@/components/content/content-form";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { contentKeys, type ContentItem } from "@/lib/content";

export function NewContent() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;

  if (!hasPermission("content.create")) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <EmptyState
          icon="lock"
          title="You can't create content"
          description="Your role does not include the content.create permission."
          action={
            <Link href="/content" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
              Back to content
            </Link>
          }
        />
      </div>
    );
  }

  async function create(values: ContentFormValues) {
    const { data } = await api.post<ContentItem>("/content", {
      ...values,
      category: values.category || null,
    });
    queryClient.setQueryData(contentKeys.item(tenantId, data._id), data);
    await queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });
    toast.success("Content created", `Saved as draft v1 in ${activeTenant?.name ?? "this tenant"}.`);
    router.replace(`/content/${data._id}`);
  }

  return (
    <>
      <nav className="mb-2 text-sm">
        <Link href="/content" className="text-slate-500 hover:text-slate-800">
          ← Content
        </Link>
      </nav>
      <PageHeader title="New content" description="Saved as draft version 1. Nothing is published until it is approved." />
      <div className="max-w-3xl rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        {/* Remount per tenant, so a half-filled form never crosses tenants. */}
        <ContentForm
          key={tenantId}
          mode="create"
          initial={{ locale: "en", title: "", slug: "", contentType: "article", category: "", body: "" }}
          onSave={(values) => create(values)}
          footer={({ saving }) => (
            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
              <Link
                href="/content"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </Link>
              <Button type="submit" loading={saving}>
                Create draft
              </Button>
            </div>
          )}
        />
      </div>
    </>
  );
}
