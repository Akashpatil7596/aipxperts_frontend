import type { Metadata } from "next";
import { Suspense } from "react";
import { SkeletonRows } from "@/components/ui/loading";
import { AuditLog } from "./audit-log";

export const metadata: Metadata = { title: "Audit Log" };

export default function AuditPage() {
  // AuditLog keeps its filters in the URL's search params, which are only
  // known in the browser for this prerendered route: it needs a Suspense boundary.
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white">
          <SkeletonRows rows={8} />
        </div>
      }
    >
      <AuditLog />
    </Suspense>
  );
}
