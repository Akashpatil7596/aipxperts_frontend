"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { Loading } from "@/components/ui/loading";
import { useAuth } from "@/context/auth-context";
import { canAccess, findNavItem } from "@/lib/nav";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

// URL hooks (usePathname) are read in small leaves behind <Suspense>: with
// Cache Components, a dynamic route such as /content/[id] only knows its
// pathname at request time, and the shell itself must stay prerenderable.

export function AppShell({ children }: { children: ReactNode }) {
  const { status, error, retry, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the mobile drawer on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (status === "loading" || status === "unauthenticated") {
    return (
      <>
        <Loading fullScreen label="Loading your workspace…" />
        {status === "unauthenticated" && (
          <Suspense fallback={null}>
            <RedirectToLogin />
          </Suspense>
        )}
      </>
    );
  }
  if (status === "error") {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <div>
          <ErrorState title="We couldn't load your account" error={error} onRetry={retry} />
          <div className="-mt-10 text-center">
            <Button variant="ghost" onClick={logout}>
              Back to sign in
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-slate-900/50"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="drawer-enter absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">
            <Sidebar onNavigate={() => setMenuOpen(false)} />
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-3 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <Icon name="close" />
            </button>
          </aside>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-64">
        <Header onOpenMenu={() => setMenuOpen(true)} />
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            {/* The fallback must not include children (see Next's prerender docs). */}
            <Suspense fallback={<Loading />}>
              <RouteGuard>{children}</RouteGuard>
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}

/**
 * proxy.ts already redirects requests without a token; this covers a token
 * cleared in another tab or by logout while the page is open.
 */
function RedirectToLogin() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [router, pathname]);
  return null;
}

/**
 * Stops a page from rendering for someone who may not see it (e.g. a typed-in
 * URL), and asks a Super Admin to pick a tenant before tenant pages load data.
 * The API enforces the same rules; this keeps the UI honest about them.
 */
function RouteGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { isSuperAdmin, permissions, activeTenant } = useAuth();
  const item = findNavItem(pathname);
  if (!item) return children;

  if (!canAccess(item, { isSuperAdmin, permissions })) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <EmptyState
          icon="lock"
          title="You don't have access to this page"
          description={`Your role does not include access to ${item.label}. Ask an administrator if you need it.`}
          action={
            <Link href="/dashboard" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
              Go to dashboard
            </Link>
          }
        />
      </div>
    );
  }

  if (item.tenantScoped && isSuperAdmin && !activeTenant) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <EmptyState
          icon="tenants"
          title="Select a tenant"
          description={`${item.label} shows one tenant's data. Pick a tenant from the selector at the top of the page.`}
          action={
            <Link href="/admin/tenants" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
              Browse tenants
            </Link>
          }
        />
      </div>
    );
  }

  return children;
}
