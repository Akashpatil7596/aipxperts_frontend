"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, fieldAria, inputClass } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Spinner } from "@/components/ui/loading";
import { getErrorMessage, getErrorStatus } from "@/lib/api";
import {
  COMMON_CONTENT_TYPES,
  COMMON_LOCALES,
  CONFLICT,
  LOCALE_PATTERN,
  localeName,
} from "@/lib/content";
import { SLUG_PATTERN, slugify } from "@/lib/slug";
import { useSlugCheck } from "./use-slug-check";

const MAX_BODY = 200_000;

// Mirrors CreateContentDto / UpdateContentDto on the server.
const schema = z.object({
  locale: z.string().regex(LOCALE_PATTERN, "Choose a language, e.g. en or pt-BR"),
  title: z.string().trim().min(1, "Title is required").max(200, "At most 200 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Slug is required")
    .max(120, "At most 120 characters")
    .regex(SLUG_PATTERN, "Use lowercase letters, digits and single dashes, e.g. hello-world"),
  contentType: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Content type is required")
    .max(50, "At most 50 characters"),
  category: z.string().trim().max(80, "At most 80 characters"),
  body: z.string().max(MAX_BODY, `At most ${MAX_BODY.toLocaleString()} characters`),
});

export type ContentFormInput = z.input<typeof schema>;
export type ContentFormValues = z.output<typeof schema>;

/** Thrown by `onSave` when the item gained a version since the form was loaded. */
export class StaleVersionError extends Error {
  constructor(public readonly latestVersion: number) {
    super("stale");
  }
}

export function ContentForm({
  mode,
  initial,
  itemId,
  readOnly = false,
  onSave,
  onReload,
  onDirtyChange,
  footer,
}: {
  mode: "create" | "edit";
  initial: ContentFormInput;
  /** The item being edited (excluded from the duplicate-slug check). */
  itemId?: string;
  readOnly?: boolean;
  /** Persists the values. `force` skips the stale-version check. Throws API errors. */
  onSave: (values: ContentFormValues, opts: { force: boolean }) => Promise<void>;
  /** Discards edits and loads the latest version (edit mode). */
  onReload?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  footer?: (state: { dirty: boolean; saving: boolean }) => ReactNode;
}) {
  const isCreate = mode === "create";
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState<number | null>(null);
  // On create, the slug follows the title until the slug is edited by hand.
  const [slugTouched, setSlugTouched] = useState(!isCreate);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<ContentFormInput, unknown, ContentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
    mode: "onTouched",
  });

  const [slug, locale, body] = useWatch({ control, name: ["slug", "locale", "body"] });
  const slugChanged = slug.trim().toLowerCase() !== initial.slug;
  const slugCheck = useSlugCheck({
    slug,
    locale,
    excludeId: itemId,
    enabled: !readOnly && (isCreate || slugChanged),
  });

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Warn before closing or reloading the tab with unsaved edits.
  useEffect(() => {
    if (!isDirty || readOnly) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty, readOnly]);

  async function save(values: ContentFormValues, force: boolean) {
    setFormError(null);
    try {
      await onSave(values, { force });
      setStale(null);
    } catch (error) {
      if (error instanceof StaleVersionError) {
        setStale(error.latestVersion);
        return;
      }
      const message = getErrorMessage(error);
      if (getErrorStatus(error) === 409 && message === CONFLICT.slug) {
        setError(
          "slug",
          { message: `“${values.slug}” is already used by another ${localeName(values.locale)} item. Choose another slug.` },
          { shouldFocus: true },
        );
      } else if (getErrorStatus(error) === 409 && message === CONFLICT.locale) {
        setError("locale", { message: "This content already has a variant in that language." }, { shouldFocus: true });
      } else if (getErrorStatus(error) === 409 && message === CONFLICT.concurrent) {
        setStale(-1);
      } else {
        setFormError(message);
      }
    }
  }

  const titleField = register("title", {
    onChange: (e: { target: { value: string } }) => {
      if (!slugTouched) setValue("slug", slugify(e.target.value), { shouldDirty: true });
    },
  });
  const slugField = register("slug", { onChange: () => setSlugTouched(true) });

  const localeOptions = (COMMON_LOCALES as readonly string[]).includes(initial.locale)
    ? COMMON_LOCALES
    : [initial.locale, ...COMMON_LOCALES].filter(Boolean);

  return (
    <form
      id="content-form"
      noValidate
      onSubmit={handleSubmit((values) => save(values, false))}
      className="space-y-5"
    >
      {stale !== null && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">
            {stale > 0
              ? `Someone else saved version v${stale} while you were editing.`
              : "Someone else changed this content at the same moment."}
          </p>
          <p className="mt-1">
            Load the latest version (your edits here are discarded), or save yours on top of it as a new version.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {onReload && (
              <Button variant="secondary" onClick={onReload} disabled={isSubmitting}>
                Load latest
              </Button>
            )}
            <Button
              onClick={handleSubmit((values) => save(values, true))}
              loading={isSubmitting}
            >
              Save mine anyway
            </Button>
          </div>
        </div>
      )}

      {formError && (
        <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
          {formError}
        </div>
      )}

      <fieldset disabled={readOnly} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            id="content-locale"
            label="Language"
            error={errors.locale?.message}
            hint={isCreate ? "A slug is unique within its language." : "Fixed for this item. Use “Add translation” for another language."}
          >
            {isCreate ? (
              <select
                {...fieldAria("content-locale", errors.locale?.message, true)}
                className={inputClass(Boolean(errors.locale))}
                {...register("locale")}
              >
                {localeOptions.map((l) => (
                  <option key={l} value={l}>
                    {localeName(l)} ({l})
                  </option>
                ))}
              </select>
            ) : (
              // Not a form control: the locale of an existing item never changes.
              <p
                id="content-locale"
                aria-describedby="content-locale-hint"
                className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
              >
                {localeName(initial.locale)} <span className="font-mono text-slate-500">({initial.locale})</span>
              </p>
            )}
          </Field>

          <Field id="content-type" label="Content type" error={errors.contentType?.message}>
            <input
              {...fieldAria("content-type", errors.contentType?.message)}
              list="content-form-types"
              maxLength={50}
              autoCapitalize="off"
              placeholder="article"
              className={inputClass(Boolean(errors.contentType))}
              {...register("contentType")}
            />
            <datalist id="content-form-types">
              {COMMON_CONTENT_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
        </div>

        <Field id="content-title" label="Title" error={errors.title?.message}>
          <input
            {...fieldAria("content-title", errors.title?.message)}
            autoFocus={isCreate}
            maxLength={200}
            className={`${inputClass(Boolean(errors.title))} text-base`}
            {...titleField}
          />
        </Field>

        <div>
          <Field id="content-slug" label="Slug" error={errors.slug?.message}>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-0 mt-1.5 flex items-center pl-3 font-mono text-sm text-slate-400">
                /
              </span>
              <input
                {...fieldAria("content-slug", errors.slug?.message)}
                aria-describedby={errors.slug ? "content-slug-error" : "content-slug-status"}
                maxLength={120}
                autoCapitalize="off"
                spellCheck={false}
                className={`${inputClass(Boolean(errors.slug) || slugCheck.state === "taken")} pl-6 font-mono`}
                {...slugField}
              />
            </div>
          </Field>
          {!errors.slug && (
            <SlugStatus check={slugCheck} locale={locale} slugChanged={slugChanged || isCreate} />
          )}
        </div>

        <Field id="content-category" label="Category (optional)" error={errors.category?.message}>
          <input
            {...fieldAria("content-category", errors.category?.message)}
            maxLength={80}
            placeholder="e.g. news"
            className={inputClass(Boolean(errors.category))}
            {...register("category")}
          />
        </Field>

        <Field id="content-body" label="Body" error={errors.body?.message}>
          <textarea
            {...fieldAria("content-body", errors.body?.message)}
            rows={16}
            maxLength={MAX_BODY}
            className={`${inputClass(Boolean(errors.body))} min-h-64 resize-y leading-relaxed`}
            {...register("body")}
          />
        </Field>
        <p className="-mt-3 text-right text-xs text-slate-400 tabular-nums">
          {body.length.toLocaleString()} / {MAX_BODY.toLocaleString()}
        </p>
      </fieldset>

      {footer?.({ dirty: isDirty, saving: isSubmitting })}
    </form>
  );
}

function SlugStatus({
  check,
  locale,
  slugChanged,
}: {
  check: ReturnType<typeof useSlugCheck>;
  locale: string;
  slugChanged: boolean;
}) {
  let content: ReactNode = (
    <span className="text-slate-500">Lowercase letters, digits and dashes. Unique per language.</span>
  );
  if (check.state === "checking") {
    content = (
      <span className="flex items-center gap-1.5 text-slate-500">
        <Spinner className="h-3 w-3" /> Checking availability…
      </span>
    );
  } else if (check.state === "available" && slugChanged) {
    content = (
      <span className="flex items-center gap-1 text-emerald-700">
        <Icon name="check" className="h-3.5 w-3.5" /> Available in {localeName(locale)}
      </span>
    );
  } else if (check.state === "taken") {
    content = (
      <span className="text-red-600">
        Already used in {localeName(locale)} by{" "}
        <Link href={`/content/${check.by._id}`} className="font-medium underline" target="_blank">
          {check.by.title}
        </Link>
        . Saving will fail until you change it.
      </span>
    );
  }
  return (
    <p id="content-slug-status" aria-live="polite" className="mt-1.5 text-xs">
      {content}
    </p>
  );
}
