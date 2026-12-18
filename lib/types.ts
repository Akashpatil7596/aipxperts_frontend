/** Mirrors server/src/common/permissions.ts. */
export const PERMISSIONS = [
  "content.create",
  "content.edit",
  "content.delete",
  "content.restore",
  "review.submit",
  "review.approve",
  "publish.publish",
  "publish.schedule",
  "publish.unpublish",
  "users.manage",
  "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export interface TenantSettings {
  allowSelfApproval: boolean;
}

/** GET /auth/me */
export interface Me {
  id: string;
  email: string;
  name: string;
  isSuperAdmin: boolean;
  tenant: { id: string; name: string; slug: string; settings: TenantSettings } | null;
  role: { id: string; name: string } | null;
  permissions: Permission[];
}

/** POST /auth/login */
export interface LoginResponse {
  accessToken: string;
  user: Me;
}

/** The tenant a request acts on. */
export interface ActiveTenant {
  id: string;
  name: string;
}

/** A row from GET /tenants (lean Mongo document). */
export interface Tenant {
  _id: string;
  name: string;
  slug: string;
  settings: TenantSettings;
  createdAt?: string;
  updatedAt?: string;
}

/** A row from GET /users. */
export interface TenantUser {
  id: string;
  email: string;
  name: string;
  tenantId: string;
  role: { id: string; name: string } | null;
  createdAt?: string;
}

/** A row from GET /roles (lean Mongo document). */
export interface Role {
  _id: string;
  tenantId: string;
  name: string;
  permissions: Permission[];
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
