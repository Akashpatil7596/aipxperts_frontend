"use client";

import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/auth-context";
import { api } from "./api";
import type { Paginated, Role, Tenant, TenantUser } from "./types";

/**
 * Query keys. Tenant data carries the tenant id in its key, so cached rows
 * can never be shown under another tenant. "tenants" is platform-level and
 * survives a tenant switch (see AuthContext).
 */
export const queryKeys = {
  tenants: ["tenants"] as const,
  users: (tenantId: string | null) => ["users", tenantId] as const,
  roles: (tenantId: string | null) => ["roles", tenantId] as const,
};

/** The API's largest page; a tenant's roles fit comfortably. */
const ROLES_LIMIT = 100;

/** Every role of the active tenant, sorted by name (server order). Needs users.manage. */
export function useRoles({ enabled = true }: { enabled?: boolean } = {}) {
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  return useQuery({
    queryKey: queryKeys.roles(tenantId),
    queryFn: async ({ signal }) =>
      (
        await api.get<Paginated<Role>>("/roles", {
          params: { limit: ROLES_LIMIT },
          signal,
        })
      ).data,
    enabled: enabled && tenantId !== null,
  });
}

/**
 * The tenant's first 100 users, by name, for pickers and for naming users in
 * the audit log. Needs users.manage; pass `enabled: false` without it.
 */
export function useUserDirectory({ enabled = true }: { enabled?: boolean } = {}) {
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  return useQuery({
    queryKey: [...queryKeys.users(tenantId), "directory"],
    queryFn: async ({ signal }) =>
      (await api.get<Paginated<TenantUser>>("/users", { params: { limit: 100 }, signal })).data,
    enabled: enabled && tenantId !== null,
    staleTime: 60_000,
  });
}

/**
 * The active tenant's settings (self-approval rule). Tenant users get them
 * with /auth/me; a Super Admin reads the selected tenant.
 */
export function useTenantSettings() {
  const { user, isSuperAdmin, activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;
  const query = useQuery({
    queryKey: [...queryKeys.tenants, "detail", tenantId],
    queryFn: async ({ signal }) => (await api.get<Tenant>(`/tenants/${tenantId}`, { signal })).data,
    enabled: isSuperAdmin && tenantId !== null,
    staleTime: 60_000,
  });
  const settings = isSuperAdmin ? query.data?.settings : user?.tenant?.settings;
  return { settings: settings ?? null, isLoading: isSuperAdmin && query.isPending };
}

/** 8–72 characters, letters, digits and symbols; avoids look-alike characters. */
export function generatePassword(length = 16): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*-_";
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
