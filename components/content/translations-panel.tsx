"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Field, fieldAria, inputClass } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { FormError, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage, getErrorStatus } from "@/lib/api";
import {
  COMMON_LOCALES,
  CONFLICT,
  LOCALE_PATTERN,
  contentKeys,
  localeName,
  type ContentItem,
} from "@/lib/content";
import { SLUG_PATTERN, slugify } from "@/lib/slug";
import { LiveBadge, LocaleBadge, StatusBadge } from "./status-badge";
import { useSlugCheck } from "./use-slug-check";

/** Every language variant of the item (the API includes the item itself). */
export function TranslationsPanel({
  item,
  confirmLeave = false,
}: {
  item: ContentItem;
  /** The editor has unsaved edits: ask before following a link away. */
  confirmLeave?: boolean;
}) {
  const { activeTenant, hasPermission } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const [adding, setAdding] = useState(false);

  const query = useQuery({
    queryKey: contentKeys.translations(tenantId, item._id),
    queryFn: async ({ signal }) =>
      (await api.get<ContentItem[]>(`/content/${item._id}/translations`, { signal })).data,
  });

  const variants = query.data ?? [];
  const usedLocales = variants.map((v) => v.locale);

  return (
    <section aria-labelledby="translations-heading" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 id="translations-heading" className="font-semibold text-slate-900">
          Translations
        </h2>
        {hasPermission("content.create") && (
          <Button variant="secondary" className="px-3 py-1.5" onClick={() => setAdding(true)} disabled={!query.data}>
            <Icon name="plus" className="h-4 w-4" />
            Add translation
          </Button>
        )}
      </div>

      {query.isPending ? (
        <div className="space-y-2 p-4" role="status" aria-label="Loading translations">
          {[0, 1].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          title="Couldn't load translations"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          <ul className="divide-y divide-slate-100">
            {variants.map((v) => {
              const current = v._id === item._id;
              return (
                <li key={v._id}>
                  <Link
                    href={`/content/${v._id}`}
                    aria-current={current ? "page" : undefined}
                    onClick={(e) => {
                      if (current) e.preventDefault();
                      else if (confirmLeave && !window.confirm("Discard your unsaved changes?")) e.preventDefault();
                    }}
                    className={`flex items-center gap-3 px-4 py-3 text-sm ${
                      current ? "bg-indigo-50/60" : "hover:bg-slate-50"
                    }`}
                  >
                    <LocaleBadge locale={v.locale} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-900">{v.title}</span>
                      <span className="block text-xs text-slate-500">
                        {localeName(v.locale)} · v{v.currentVersionNumber}
                        {current && " · Editing"}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <StatusBadge status={v.status} />
                      {v.publishedVersionId && v.status !== "published" && <LiveBadge />}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {variants.length <= 1 && (
            <p className="px-4 py-3 text-xs text-slate-500">
              No other languages yet. Each translation has its own versions, review and publishing.
            </p>
          )}
        </>
      )}

      {adding && (
        <AddTranslationDialog source={item} usedLocales={usedLocales} onClose={() => setAdding(false)} />
      )}
    </section>
  );
}

const schema = z.object({
  locale: z.string().regex(LOCALE_PATTERN, "Enter a language tag such as fr or pt-BR"),
  title: z.string().trim().min(1, "Title is required").max(200, "At most 200 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Slug is required")
    .max(120, "At most 120 characters")
    .regex(SLUG_PATTERN, "Use lowercase letters, digits and single dashes"),
});
type Input = z.input<typeof schema>;
type Output = z.output<typeof schema>;

const OTHER = "__other";

function AddTranslationDialog({
  source,
  usedLocales,
  onClose,
}: {
  source: ContentItem;
  usedLocales: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const available = COMMON_LOCALES.filter((l) => !usedLocales.includes(l));
  const [choice, setChoice] = useState<string>(available[0] ?? OTHER);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<Input, unknown, Output>({
    resolver: zodResolver(schema),
    // A slug only has to be unique within its language, so the source's works as a start.
    defaultValues: { locale: available[0] ?? "", title: source.title, slug: source.slug },
  });
  const [locale, slug] = useWatch({ control, name: ["locale", "slug"] });
  const slugCheck = useSlugCheck({ slug, locale, enabled: true });

  const create = useMutation({
    mutationFn: async (values: Output) =>
      (await api.post<ContentItem>(`/content/${source._id}/translations`, values)).data,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: contentKeys.all(tenantId) });
      toast.success(
        `${localeName(created.locale)} translation created`,
        "It starts as a draft copy of the source; translate the body next.",
      );
      onClose();
      router.push(`/content/${created._id}`);
    },
    onError: (error) => {
      const message = getErrorMessage(error);
      if (getErrorStatus(error) === 409 && message === CONFLICT.slug) {
        setError("slug", { message: `Already used by another ${localeName(locale)} item` }, { shouldFocus: true });
      } else if (getErrorStatus(error) === 409 && message === CONFLICT.locale) {
        setError("locale", { message: `There is already a ${localeName(locale)} version of this content` });
      } else {
        setFormError(message);
      }
    },
  });

  const localeTaken = usedLocales.includes(locale);

  return (
    <Modal
      open
      onClose={onClose}
      busy={isSubmitting}
      title="Add translation"
      description={`A new language variant of “${source.title}”, starting from its body, type and category.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="translation-form" loading={isSubmitting} disabled={localeTaken}>
            Create translation
          </Button>
        </>
      }
    >
      <form
        id="translation-form"
        noValidate
        className="space-y-4"
        onSubmit={handleSubmit(async (values) => {
          setFormError(null);
          await create.mutateAsync(values).catch(() => {});
        })}
      >
        {formError && <FormError message={formError} />}

        <Field id="tr-locale" label="Language" error={errors.locale?.message ?? (localeTaken ? "This language already exists for this content" : undefined)}>
          <select
            id="tr-locale"
            value={choice}
            onChange={(e) => {
              setChoice(e.target.value);
              setValue("locale", e.target.value === OTHER ? "" : e.target.value, { shouldValidate: e.target.value !== OTHER });
            }}
            className={inputClass(Boolean(errors.locale))}
          >
            {available.map((l) => (
              <option key={l} value={l}>
                {localeName(l)} ({l})
              </option>
            ))}
            <option value={OTHER}>Other language…</option>
          </select>
        </Field>
        {choice === OTHER && (
          <Field id="tr-locale-tag" label="Language tag" hint="Two or three lowercase letters, optionally a region: fr, pt-BR, es-MX.">
            <input
              {...fieldAria("tr-locale-tag", undefined, true)}
              autoFocus
              placeholder="es-MX"
              maxLength={6}
              autoCapitalize="off"
              spellCheck={false}
              className={`${inputClass()} font-mono`}
              {...register("locale")}
            />
          </Field>
        )}

        <Field id="tr-title" label="Title" error={errors.title?.message}>
          <input
            {...fieldAria("tr-title", errors.title?.message)}
            maxLength={200}
            className={inputClass(Boolean(errors.title))}
            {...register("title")}
          />
        </Field>

        <Field id="tr-slug" label="Slug" error={errors.slug?.message}>
          <div className="flex gap-2">
            <input
              {...fieldAria("tr-slug", errors.slug?.message)}
              maxLength={120}
              autoCapitalize="off"
              spellCheck={false}
              className={`${inputClass(Boolean(errors.slug) || slugCheck.state === "taken")} font-mono`}
              {...register("slug")}
            />
            <Button
              variant="secondary"
              className="mt-1.5 shrink-0"
              onClick={() => setValue("slug", slugify(getValues("title")), { shouldValidate: true })}
            >
              From title
            </Button>
          </div>
        </Field>
        {!errors.slug && slugCheck.state === "taken" && (
          <p className="-mt-2 text-xs text-red-600">
            Already used in {localeName(locale)} by “{slugCheck.by.title}”.
          </p>
        )}
        {!errors.slug && slugCheck.state === "available" && (
          <p className="-mt-2 text-xs text-emerald-700">Available in {localeName(locale)}</p>
        )}
      </form>
    </Modal>
  );
}
