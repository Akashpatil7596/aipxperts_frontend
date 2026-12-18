import Cookies from "js-cookie";
import type { ActiveTenant } from "./types";

/**
 * Client-side session storage.
 *
 * - The JWT lives in a cookie (not httpOnly: axios has to read it to send the
 *   Bearer header). A cookie rather than localStorage so `proxy.ts` can send
 *   signed-out visitors to /login before any protected page renders. The
 *   cookie expires with the token, so an expired session also redirects.
 * - The Super Admin's selected tenant lives in localStorage, so it survives
 *   reloads and new tabs.
 *
 * The cookie name is shared with proxy.ts, which cannot import this module.
 */
export const TOKEN_COOKIE = "cms_token";
const TENANT_KEY = "cms.activeTenant";

// React reads the session through useSyncExternalStore; writes notify it.
const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((listener) => listener());
}
export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToken(): string | undefined {
  return Cookies.get(TOKEN_COOKIE);
}

export function setToken(token: string): void {
  Cookies.set(TOKEN_COOKIE, token, {
    expires: tokenExpiry(token),
    sameSite: "strict",
    secure: window.location.protocol === "https:",
    path: "/",
  });
  notify();
}

export function clearToken(): void {
  Cookies.remove(TOKEN_COOKIE, { path: "/" });
  notify();
}

/** The token's `exp` claim as a Date, or undefined (a session cookie) if it can't be read. */
function tokenExpiry(token: string): Date | undefined {
  try {
    const payload = token.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? new Date(exp * 1000) : undefined;
  } catch {
    return undefined;
  }
}

/** The raw stored value: a string, so it is a stable useSyncExternalStore snapshot. */
export function getStoredTenantRaw(): string | null {
  return typeof window === "undefined" ? null : window.localStorage.getItem(TENANT_KEY);
}

export function getStoredTenant(): ActiveTenant | null {
  return parseTenant(getStoredTenantRaw());
}

export function parseTenant(raw: string | null): ActiveTenant | null {
  try {
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ActiveTenant>;
    return typeof value.id === "string" && typeof value.name === "string"
      ? { id: value.id, name: value.name }
      : null;
  } catch {
    return null;
  }
}

export function setStoredTenant(tenant: ActiveTenant | null): void {
  if (tenant) {
    window.localStorage.setItem(TENANT_KEY, JSON.stringify(tenant));
  } else {
    window.localStorage.removeItem(TENANT_KEY);
  }
  notify();
}

/**
 * What the axios interceptor sends as X-Tenant-Id. Kept in memory and set by
 * AuthContext only once /auth/me has confirmed a Super Admin, so a tenant user
 * never sends the header, whatever is left in localStorage.
 */
let tenantHeader: string | null = null;

export function setTenantHeader(tenantId: string | null): void {
  tenantHeader = tenantId;
}

export function getTenantHeader(): string | null {
  return tenantHeader;
}

/** Removes every trace of the session from this browser. */
export function clearSession(): void {
  clearToken();
  setStoredTenant(null);
  setTenantHeader(null);
}
