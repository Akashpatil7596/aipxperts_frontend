"use client";

import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { LOCALE_PATTERN, contentKeys, type ContentItem } from "@/lib/content";
import { SLUG_PATTERN } from "@/lib/slug";
import type { Paginated } from "@/lib/types";
import { useDebouncedValue } from "@/lib/use-debounced-value";

export type SlugCheck =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "available" }
  | { state: "taken"; by: ContentItem }
  | { state: "unknown" };

/**
 * Looks up, as the user types, whether another item in the same locale already
 * uses the slug. Advisory only: the API's unique index is what decides, and its
 * 409 is shown on save.
 */
export function useSlugCheck({
  slug,
  locale,
  excludeId,
  enabled,
}: {
  slug: string;
  locale: string;
  /** The item being edited, which may keep its own slug. */
  excludeId?: string;
  enabled: boolean;
}): SlugCheck {
  const { activeTenant } = useAuth();
  const normalized = slug.trim().toLowerCase();
  const debouncedSlug = useDebouncedValue(normalized, 400);
  const debouncedLocale = useDebouncedValue(locale, 400);
  const valid =
    enabled && SLUG_PATTERN.test(debouncedSlug) && LOCALE_PATTERN.test(debouncedLocale);

  const query = useQuery({
    queryKey: [...contentKeys.all(activeTenant?.id ?? null), "slug-check", debouncedLocale, debouncedSlug],
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<ContentItem>>("/content", {
          // search is a "contains" match on title or slug; keep exact slug hits.
          params: { search: debouncedSlug, locale: debouncedLocale, limit: 100 },
          signal,
        })
      ).data,
    enabled: valid,
    staleTime: 10_000,
    retry: false,
  });

  if (!enabled || !SLUG_PATTERN.test(normalized)) return { state: "idle" };
  if (normalized !== debouncedSlug || locale !== debouncedLocale || query.isFetching) {
    return { state: "checking" };
  }
  if (query.isError || !query.data) return { state: "unknown" };
  const clash = query.data.items.find((i) => i.slug === debouncedSlug && i._id !== excludeId);
  return clash ? { state: "taken", by: clash } : { state: "available" };
}
