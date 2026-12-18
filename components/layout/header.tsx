"use client";

import { Icon } from "@/components/ui/icon";
import { useAuth } from "@/context/auth-context";
import { TenantSelector } from "./tenant-selector";

export function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { user, isSuperAdmin, logout } = useAuth();

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open navigation"
        className="-ml-1 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
      >
        <Icon name="menu" />
      </button>

      <div className="flex min-w-0 flex-1 items-center">
        {isSuperAdmin ? (
          <TenantSelector />
        ) : (
          // Tenant users see which tenant they are in, but nothing to change it.
          user?.tenant && (
            <span className="truncate rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">
              {user.tenant.name}
            </span>
          )
        )}
      </div>

      <div className="flex items-center gap-3">
        {user && (
          <div className="hidden text-right text-sm leading-tight sm:block">
            <p className="font-medium text-slate-900">{user.name}</p>
            <p className="text-xs text-slate-500">{user.email}</p>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <Icon name="logout" className="h-4 w-4" />
          <span className="hidden sm:inline">Log out</span>
          <span className="sr-only sm:hidden">Log out</span>
        </button>
      </div>
    </header>
  );
}
