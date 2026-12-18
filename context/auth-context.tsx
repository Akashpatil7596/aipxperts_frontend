"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { api, getErrorStatus } from "@/lib/api";
import {
  clearSession,
  getStoredTenant,
  getStoredTenantRaw,
  getToken,
  parseTenant,
  setStoredTenant,
  setTenantHeader,
  setToken,
  subscribeSession,
} from "@/lib/session";
import type { ActiveTenant, LoginResponse, Me, Permission } from "@/lib/types";

export const ME_QUERY_KEY = ["auth", "me"] as const;
/** Platform-level queries that do not depend on the active tenant. */
const TENANT_INDEPENDENT_ROOTS = new Set(["auth", "tenants"]);

type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

interface AuthContextValue {
  status: AuthStatus;
  user: Me | null;
  /** The /auth/me failure when status is "error" (not a 401: that signs out). */
  error: unknown;
  retry: () => void;
  permissions: readonly Permission[];
  isSuperAdmin: boolean;
  /**
   * The tenant requests act on. A tenant user's own tenant, or the tenant a
   * Super Admin picked (null until they pick one).
   */
  activeTenant: ActiveTenant | null;
  /** Super Admin only; a no-op for tenant users. */
  switchTenant: (tenant: ActiveTenant | null) => Promise<void>;
  hasPermission: (permission: Permission) => boolean;
  hasAnyPermission: (permissions: readonly Permission[]) => boolean;
  login: (email: string, password: string) => Promise<Me>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();

  // Read from the cookie / localStorage. The server snapshot is "unknown"
  // (null), so prerendered HTML and the first client render match.
  const hasToken = useSyncExternalStore(
    subscribeSession,
    () => Boolean(getToken()),
    () => null,
  );
  const storedTenantRaw = useSyncExternalStore(
    subscribeSession,
    getStoredTenantRaw,
    () => null,
  );
  const selectedTenant = useMemo(() => parseTenant(storedTenantRaw), [storedTenantRaw]);

  const meQuery = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async ({ signal }) => (await api.get<Me>("/auth/me", { signal })).data,
    enabled: hasToken === true,
    staleTime: 5 * 60_000,
    // A 401 is final (the interceptor already signed out); retry other failures.
    retry: (count, error) => count < 2 && (getErrorStatus(error) ?? 500) >= 500,
  });

  const user = hasToken ? (meQuery.data ?? null) : null;
  const isSuperAdmin = user?.isSuperAdmin ?? false;

  const activeTenant: ActiveTenant | null = useMemo(() => {
    if (!user) return null;
    if (!user.isSuperAdmin) {
      return user.tenant ? { id: user.tenant.id, name: user.tenant.name } : null;
    }
    return selectedTenant;
  }, [user, selectedTenant]);

  // Keep the X-Tenant-Id header in step. Tenant users never send it: their
  // tenant comes from the JWT, and a stale localStorage entry left by a Super
  // Admin on this browser is removed.
  useEffect(() => {
    if (!user) return;
    if (user.isSuperAdmin) {
      setTenantHeader(selectedTenant?.id ?? null);
    } else {
      setTenantHeader(null);
      if (getStoredTenant()) setStoredTenant(null);
    }
  }, [user, selectedTenant]);

  const switchTenant = useCallback(
    async (tenant: ActiveTenant | null) => {
      if (!isSuperAdmin) return;
      if ((tenant?.id ?? null) === (selectedTenant?.id ?? null)) {
        // Same tenant, e.g. renamed: update the label, keep the data.
        if (tenant && tenant.name !== selectedTenant?.name) setStoredTenant(tenant);
        return;
      }

      // Stop in-flight requests for the old tenant so a late response cannot
      // land in the cache after the switch.
      const tenantData = {
        predicate: (q: { queryKey: readonly unknown[] }) =>
          !TENANT_INDEPENDENT_ROOTS.has(String(q.queryKey[0])),
      };
      await queryClient.cancelQueries(tenantData);

      setTenantHeader(tenant?.id ?? null);
      setStoredTenant(tenant); // re-renders with the new selection

      // Reset rather than invalidate: drops the old tenant's data at once (no
      // flash of another tenant's records) and refetches every active query.
      await queryClient.resetQueries(tenantData);
    },
    [isSuperAdmin, selectedTenant, queryClient],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const { data } = await api.post<LoginResponse>("/auth/login", { email, password });
      // A Super Admin whose session expired resumes in the tenant they had
      // picked; anyone else starts with none.
      const stored = data.user.isSuperAdmin ? getStoredTenant() : null;
      clearSession();
      queryClient.clear();
      queryClient.setQueryData(ME_QUERY_KEY, data.user);
      setStoredTenant(stored);
      setTenantHeader(stored?.id ?? null);
      setToken(data.accessToken);
      return data.user;
    },
    [queryClient],
  );

  const logout = useCallback(() => {
    clearSession();
    queryClient.clear();
    router.replace("/login");
  }, [queryClient, router]);

  const permissions = useMemo(() => user?.permissions ?? [], [user]);
  const hasPermission = useCallback(
    (p: Permission) => isSuperAdmin || permissions.includes(p),
    [isSuperAdmin, permissions],
  );
  const hasAnyPermission = useCallback(
    (ps: readonly Permission[]) => isSuperAdmin || ps.some((p) => permissions.includes(p)),
    [isSuperAdmin, permissions],
  );

  let status: AuthStatus;
  if (hasToken === null) status = "loading";
  else if (!hasToken) status = "unauthenticated";
  else if (user) status = "authenticated";
  else if (meQuery.isError) status = "error";
  else status = "loading";

  const value: AuthContextValue = {
    status,
    user,
    error: meQuery.error,
    retry: () => void meQuery.refetch(),
    permissions,
    isSuperAdmin,
    activeTenant,
    switchTenant,
    hasPermission,
    hasAnyPermission,
    login,
    logout,
  };

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
