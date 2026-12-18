"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/ui/icon";
import { useAuth } from "@/context/auth-context";
import { NAV_SECTIONS, canAccess, type NavSection } from "@/lib/nav";

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, permissions, isSuperAdmin } = useAuth();
  // Hide items the user may not open, then sections left empty.
  const sections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => canAccess(item, { isSuperAdmin, permissions })),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="flex h-full flex-col bg-slate-900 text-slate-300">
      <div className="flex h-16 shrink-0 items-center gap-2 px-5">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-500 text-sm font-bold text-white">
          C
        </div>
        <span className="font-semibold text-white">Content Platform</span>
      </div>

      <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {/* The active highlight needs the pathname, which a dynamic route only
            knows at request time; the same links render without it meanwhile. */}
        <Suspense fallback={<NavLinks sections={sections} pathname={null} onNavigate={onNavigate} />}>
          <ActiveNavLinks sections={sections} onNavigate={onNavigate} />
        </Suspense>
      </nav>

      {user && (
        <div className="border-t border-slate-800 px-5 py-4 text-xs">
          <p className="truncate font-medium text-slate-200">{user.name}</p>
          <p className="truncate text-slate-400">
            {user.isSuperAdmin ? "Super Admin" : (user.role?.name ?? "No role")}
          </p>
        </div>
      )}
    </div>
  );
}

function ActiveNavLinks(props: { sections: NavSection[]; onNavigate?: () => void }) {
  return <NavLinks {...props} pathname={usePathname()} />;
}

function NavLinks({
  sections,
  pathname,
  onNavigate,
}: {
  sections: NavSection[];
  pathname: string | null;
  onNavigate?: () => void;
}) {
  return sections.map((section, i) => (
    <div key={section.title ?? i}>
      {section.title && (
        <p className="mb-2 px-3 text-xs font-semibold tracking-wider text-slate-500 uppercase">{section.title}</p>
      )}
      <ul className="space-y-1">
        {section.items.map((item) => {
          const active =
            pathname !== null && (pathname === item.href || pathname.startsWith(`${item.href}/`));
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-400 ${
                  active ? "bg-slate-800 text-white" : "hover:bg-slate-800/60 hover:text-white"
                }`}
              >
                <Icon name={item.icon} className="h-5 w-5 shrink-0" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}
