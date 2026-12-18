import axios, { AxiosError, AxiosHeaders } from "axios";
import { clearToken, getTenantHeader, getToken, setTenantHeader } from "./session";

const baseURL = process.env.NEXT_PUBLIC_API_URL;
if (!baseURL && process.env.NODE_ENV !== "production") {
  console.warn("NEXT_PUBLIC_API_URL is not set; API calls will fail.");
}

export const api = axios.create({
  baseURL,
  timeout: 20_000,
  headers: { "Content-Type": "application/json" },
});

/** Requests whose 401 means "wrong credentials", not "session ended". */
const AUTH_ENDPOINTS = ["/auth/login"];

api.interceptors.request.use((config) => {
  const headers = AxiosHeaders.from(config.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  // Only ever set for a confirmed Super Admin (see session.setTenantHeader).
  // An explicit X-Tenant-Id on a request wins, e.g. to probe a tenant.
  const tenantId = getTenantHeader();
  if (tenantId && !headers.has("X-Tenant-Id")) {
    headers.set("X-Tenant-Id", tenantId);
  }

  config.headers = headers;
  return config;
});

let redirecting = false;

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      !AUTH_ENDPOINTS.some((path) => error.config?.url?.startsWith(path)) &&
      typeof window !== "undefined"
    ) {
      // Drop the token but keep a Super Admin's tenant choice, so signing back
      // in after an expired session returns to the same tenant. (Logout clears
      // everything; a tenant user signing in clears the stored tenant.)
      clearToken();
      setTenantHeader(null);
      // Several queries can fail at once; redirect only once. A full page load
      // also drops the React Query cache, so no data outlives the session.
      if (!redirecting && window.location.pathname !== "/login") {
        redirecting = true;
        const next = window.location.pathname + window.location.search;
        // Deliberately a full page load (this runs outside React, and the
        // reload discards all in-memory state of the ended session).
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(
          `/login?reason=expired&next=${encodeURIComponent(next)}`,
        );
      }
    }
    return Promise.reject(error);
  },
);

/** A human-readable message for any error thrown by an API call. */
export function getErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (axios.isAxiosError(error)) {
    const err = error as AxiosError<{ message?: string | string[] }>;
    if (!err.response) {
      return err.code === "ECONNABORTED"
        ? "The server took too long to respond."
        : "Cannot reach the server. Check your connection and try again.";
    }
    const message = err.response.data?.message;
    if (Array.isArray(message)) return message.join(". ");
    if (typeof message === "string" && message) return message;
    if (err.response.status === 403) return "You do not have permission to do that.";
    if (err.response.status === 404) return "Not found.";
    if (err.response.status >= 500) return "The server ran into a problem. Please try again.";
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function getErrorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}
